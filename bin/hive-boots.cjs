#!/usr/bin/env node
'use strict';

const readline = require('node:readline/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { stdin, stdout, stderr } = require('node:process');

const { createLegacyMigrationPlan, createManifest } = require('../installer/manifest.cjs');
const { install } = require('../installer/install.cjs');

const VALID_AGENTS = new Set(['copilot', 'claude', 'cursor', 'kiro', 'opencode']);
const VALID_POLICIES = new Set(['error', 'skip', 'overwrite']);
const HELP = `Usage:
  hive-boots init [options]
  hive-boots validate-checkpoint <checkpoint> --scope <scope> --run-id <id> --kind <artifact|context> [--workspace <path>]

Options:
  --agents <list>       Comma-separated agents: copilot,claude,cursor,kiro,opencode
  --non-interactive     Disable prompts
  --on-conflict <mode>  error, skip, or overwrite
                        Non-interactive default: error
  --remove-legacy       Remove only selected-agent legacy files matching the prior installer format
  --help                Show this help

Supports Linux, macOS, and Windows. Planned write paths reject symlinks; unsupported
legacy files are retained. Paths are rechecked, but concurrent replacement races
before writes or legacy deletions cannot be fully prevented.
Native skill discovery by each agent platform has not been verified.
`;

function parseAgentList(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('--agents requires a non-empty comma-separated list.');
  }
  const agentIds = value.split(',').map((agentId) => agentId.trim());
  if (agentIds.some((agentId) => agentId === '')) {
    throw new Error('--agents contains an empty agent identifier.');
  }
  const seen = new Set();
  for (const agentId of agentIds) {
    if (!VALID_AGENTS.has(agentId)) throw new Error(`Unsupported agent: ${agentId}`);
    if (seen.has(agentId)) throw new Error(`Duplicate agent: ${agentId}`);
    seen.add(agentId);
  }
  return agentIds;
}

function parseArguments(argv) {
  let command = null;
  let index = 0;
  if (argv[0] === 'init') {
    command = 'init';
    index = 1;
  } else if (argv[0] && !argv[0].startsWith('-')) {
    throw new Error(`Unknown command: ${argv[0]}`);
  }

  const options = { command, help: false, nonInteractive: false };
  const seen = new Set();
  for (; index < argv.length; index += 1) {
    const option = argv[index];
    if (seen.has(option)) throw new Error(`Duplicate option: ${option}`);
    seen.add(option);
    if (option === '--help' || option === '-h') {
      options.help = true;
      continue;
    }
    if (option === '--non-interactive') {
      options.nonInteractive = true;
      continue;
    }
    if (option === '--remove-legacy') {
      options.removeLegacy = true;
      continue;
    }
    if (option === '--agents' || option === '--on-conflict') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${option} requires a value.`);
      index += 1;
      if (option === '--agents') options.agentIds = parseAgentList(value);
      else {
        if (!VALID_POLICIES.has(value)) {
          throw new Error(`Invalid --on-conflict value: ${value}. Use error, skip, or overwrite.`);
        }
        options.conflictPolicy = value;
      }
      continue;
    }
    throw new Error(`Unknown option: ${option}`);
  }
  if (!command && !options.help) throw new Error('A command is required. Try --help.');
  return options;
}

async function terminalPrompt(question) {
  const terminal = readline.createInterface({ input: stdin, output: stdout });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}

function printResult(output, result) {
  const labels = {
    created: 'Created',
    overwritten: 'Overwritten',
    unchanged: 'Unchanged',
    skipped: 'Skipped',
    removedLegacy: 'Removed legacy',
  };
  for (const category of Object.keys(labels)) {
    if (result[category].length > 0) {
      output.write(`${labels[category]}:\n`);
      for (const relativePath of result[category]) output.write(`  ${relativePath}\n`);
    }
  }
  for (const warning of result.warnings || []) output.write(`Warning: ${warning}\n`);
}

function formatError(error) {
  return error && error.message ? error.message : String(error);
}

async function run(argv, dependencies = {}) {
  const output = dependencies.stdout || stdout;
  const errorOutput = dependencies.stderr || stderr;
  const cwd = dependencies.cwd || process.cwd();
  const isTTY = dependencies.isTTY ?? Boolean(stdin.isTTY && stdout.isTTY);
  const prompt = dependencies.prompt || terminalPrompt;
  const packageRoot = dependencies.packageRoot || path.resolve(__dirname, '..');

  try {
    if (argv[0] === 'validate-checkpoint') {
      const validator = path.join(packageRoot, 'scripts', 'validate-checkpoint.ts');
      const runner = require.resolve('tsx/cli', { paths: [packageRoot] });
      const result = spawnSync(
        process.execPath,
        [runner, validator, ...argv.slice(1)],
        { cwd, encoding: 'utf8' },
      );
      if (result.error) {
        throw new Error(`Could not start checkpoint validator: ${formatError(result.error)}`);
      }
      if (result.stdout) output.write(result.stdout);
      if (result.stderr) errorOutput.write(result.stderr);
      if (result.status === null) {
        throw new Error(`Checkpoint validator did not exit normally${result.signal ? ` (${result.signal})` : ''}.`);
      }
      return result.status;
    }

    const options = parseArguments(argv);
    if (options.help) {
      output.write(HELP);
      return 0;
    }

    let agentIds = options.agentIds;
    if (!agentIds) {
      if (options.nonInteractive) throw new Error('--agents is required with --non-interactive.');
      if (!isTTY) throw new Error('Interactive input requires a TTY; pass --agents and --non-interactive.');
      agentIds = parseAgentList(await prompt('Select agents (comma-separated: copilot, claude, cursor, kiro, opencode): '));
    }

    if (!options.nonInteractive && !isTTY) {
      throw new Error('Interactive installation and legacy migration prompts require a TTY; pass --non-interactive.');
    }

    const policy = options.conflictPolicy || (options.nonInteractive ? 'error' : 'ask');
    const manifest = createManifest(packageRoot, agentIds);
    const result = await install({
      projectRoot: cwd,
      manifest,
      conflictPolicy: policy,
      legacyFiles: createLegacyMigrationPlan(agentIds),
      removeLegacy: options.removeLegacy,
      askLegacy: !options.nonInteractive,
      chooseConflict: async (relativePath) => {
        if (!isTTY) {
          throw new Error('Conflict prompts require a TTY; pass --on-conflict error, skip, or overwrite.');
        }
        const answer = (await prompt(`Overwrite ${relativePath}? (y/N): `)).trim().toLowerCase();
        return answer === 'y' || answer === 'yes' ? 'overwrite' : 'skip';
      },
      chooseLegacyRemoval: async (relativePath) => {
        const answer = (await prompt(
          `Remove matching legacy integration ${relativePath}? (y/N): `,
        )).trim().toLowerCase();
        return answer === 'y' || answer === 'yes' ? 'remove' : 'keep';
      },
    });

    printResult(output, result);
    if (result.skipped.length > 0) {
      output.write('Warning: skipped conflicts mean installation may be incomplete.\n');
    }
    output.write(
      'Manual setup required: only the two knowledge defaults were copied into .hive-config. Complete the rest of the project configuration manually, including project settings, phases, and registries, before onboarding. Installation does not run onboarding or grant agent capabilities.\n',
    );
    return 0;
  } catch (error) {
    errorOutput.write(`Error: ${formatError(error)}\n`);
    if (error && error.result) printResult(errorOutput, error.result);
    return 1;
  }
}

async function main(argv) {
  return run(argv);
}

if (require.main === module) {
  main(process.argv.slice(2)).then((status) => {
    process.exitCode = status;
  });
}

module.exports = { main, parseAgentList, parseArguments, run };
