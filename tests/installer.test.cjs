'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');

const projectRoot = path.resolve(__dirname, '..');
const cliPath = path.join(projectRoot, 'bin', 'hive-boots.cjs');
const execFile = promisify(require('node:child_process').execFile);
const agentDestinations = {
  copilot: '.github/skills/hive-artifact/SKILL.md',
  claude: '.claude/skills/hive-artifact/SKILL.md',
  cursor: '.cursor/skills/hive-artifact/SKILL.md',
  kiro: '.kiro/skills/hive-artifact/SKILL.md',
  opencode: '.opencode/skills/hive-artifact/SKILL.md',
};
const nativeDestinations = {
  copilot: ['.github/skills/hive-artifact/SKILL.md', '.github/skills/hive-getting-started/SKILL.md'],
  claude: ['.claude/skills/hive-artifact/SKILL.md', '.claude/skills/hive-getting-started/SKILL.md'],
  cursor: ['.cursor/skills/hive-artifact/SKILL.md', '.cursor/skills/hive-getting-started/SKILL.md'],
  kiro: ['.kiro/skills/hive-artifact/SKILL.md', '.kiro/skills/hive-getting-started/SKILL.md'],
  opencode: ['.opencode/skills/hive-artifact/SKILL.md', '.opencode/skills/hive-getting-started/SKILL.md'],
};
const legacyDestinations = {
  copilot: '.github/instructions/hive.instructions.md',
  claude: '.claude/rules/hive.md',
  cursor: '.cursor/rules/hive.mdc',
  kiro: '.kiro/steering/hive.md',
};
const priorInstructionBody = 'For Hive artifact work, read and follow `.hive/skills/artifact/SKILL.md` and every contract it references. For onboarding, read and follow `.hive/skills/getting-started/SKILL.md` and its referenced contracts.\n\nBefore any operation, verify the actual permissions, tools, and capabilities required for that operation. Instructions do not grant permissions or establish safety guarantees. If a required permission or capability cannot be verified, stop and ask a human.\n';
const priorLegacyContents = {
  copilot: `---\napplyTo: "**"\n---\n\n${priorInstructionBody}`,
  claude: priorInstructionBody,
  cursor: `---\nalwaysApply: true\ndescription: Hive project guidance\n---\n\n${priorInstructionBody}`,
  kiro: `---\ninclusion: always\n---\n\n${priorInstructionBody}`,
};

function createLegacyIntegration(project, agentId, contents = priorLegacyContents[agentId]) {
  const fullPath = path.join(project, legacyDestinations[agentId]);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, contents);
  return fullPath;
}

function writeProjectFile(project, relativePath, content) {
  const fullPath = path.join(project, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
  return fullPath;
}

function legacyPhasedKnowledgePhase() {
  return `phase:
  id: project_knowledge
  name: Project Knowledge
  artifact_name: knowledge
  master:
    format: json
    schema: phases/knowledge/schema.json
    output_path: master/knowledge/project.json
    fields:
      - config: phases/knowledge/fields.yaml
  changes:
    delta_policy: phases/knowledge/delta-policy.yaml
    cr_output_path: changes/{cr_id}/request.yaml
    delta_output_path: changes/{cr_id}/deltas/{delta_id}.yaml
  render:
    template: phases/knowledge/template.md
    output_path: generated/knowledge/project.md
    format: markdown
  validation:
    max_attempts: 2
`;
}

function legacyFlatKnowledgePhase() {
  return `phase:
  id: project_knowledge
  name: Project Knowledge
  artifact_name: knowledge
  master:
    format: json
    schema: schema/knowledge.schema.json
    output_path: master/knowledge/project.json
    fields:
      - config: fields/knowledge.yaml
  changes:
    delta_policy: changes/knowledge.yaml
    cr_output_path: changes/{cr_id}/request.yaml
    delta_output_path: changes/{cr_id}/deltas/{delta_id}.yaml
  render:
    template: templates/knowledge.md
    output_path: generated/knowledge/project.md
    format: markdown
  validation:
    max_attempts: 2
`;
}

function createLegacyPhasedKnowledge(project) {
  writeProjectFile(project, '.hive-config/phases/knowledge/phase.yaml', legacyPhasedKnowledgePhase());
  writeProjectFile(project, '.hive-config/phases/knowledge/schema.json', '{"title":"Custom Knowledge"}\n');
  writeProjectFile(project, '.hive-config/phases/knowledge/fields.yaml', 'fields: []\n');
  writeProjectFile(project, '.hive-config/phases/knowledge/delta-policy.yaml', 'delta_policy:\n  target_artifact: knowledge\n');
  writeProjectFile(project, '.hive-config/phases/knowledge/template.md', '# Knowledge\n');
}

function createLegacyFlatKnowledge(project) {
  writeProjectFile(project, '.hive-config/phases/knowledge.yaml', legacyFlatKnowledgePhase());
  writeProjectFile(project, '.hive-config/schema/knowledge.schema.json', '{"title":"Flat Knowledge"}\n');
  writeProjectFile(project, '.hive-config/fields/knowledge.yaml', 'fields: []\n');
  writeProjectFile(project, '.hive-config/changes/knowledge.yaml', 'delta_policy:\n  target_artifact: knowledge\n');
  writeProjectFile(project, '.hive-config/templates/knowledge.md', '# Flat Knowledge\n');
}

function withProject(callback) {
  const project = fs.mkdtempSync(path.join(projectRoot, '.installer-test-'));
  const cleanup = () => fs.rmSync(project, { recursive: true, force: true });
  try {
    const result = callback(project);
    if (result && typeof result.then === 'function') return result.finally(cleanup);
    cleanup();
    return result;
  } catch (error) {
    cleanup();
    throw error;
  }
}

function runCli(cwd, args) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8' });
}

function resolveNpmCliPath() {
  const candidates = [];
  if (process.env.npm_execpath) candidates.push(process.env.npm_execpath);

  for (const directory of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    candidates.push(
      path.join(directory, 'npm-cli.js'),
      path.join(directory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
      path.resolve(directory, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
      path.resolve(directory, '..', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    );

    for (const command of ['npm', 'npm.exe']) {
      try {
        const realCommand = fs.realpathSync(path.join(directory, command));
        if (realCommand.endsWith('.js')) candidates.push(realCommand);
      } catch {
        // Continue searching other standard npm locations.
      }
    }
  }

  return candidates.find((candidate) => {
    try {
      return fs.statSync(candidate).isFile() && path.basename(candidate).toLowerCase() === 'npm-cli.js';
    } catch {
      return false;
    }
  });
}

test('CLI help documents init, options, and portable filesystem safety limits', () => {
  withProject((cwd) => {
    const result = runCli(cwd, ['--help']);

    assert.equal(result.status, 0, result.stderr);
    for (const option of ['init', 'validate-checkpoint', '--agents', '--non-interactive', '--on-conflict', '--remove-legacy']) {
      assert.match(result.stdout, new RegExp(option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.match(result.stdout, /concurrent replacement|directory replacement/i);
    assert.match(result.stdout, /skill discovery.*not been verified/i);
    assert.match(result.stdout, /copilot,claude,cursor,kiro,opencode/);
  });
});

test('CLI validates all arguments even when help is requested', () => {
  for (const args of [
    ['unknown', '--help'],
    ['init', '--help', '--unknown'],
    ['init', '--help', '--agents', 'copilot,copilot'],
    ['init', '--help', '--on-conflict', 'ask'],
  ]) {
    withProject((cwd) => {
      const result = runCli(cwd, args);
      assert.notEqual(result.status, 0, args.join(' '));
      assert.match(result.stderr, /error|unknown|duplicate|invalid/i);
      assert.equal(result.stdout, '');
    });
  }
});

test('CLI rejects unknown commands', () => {
  withProject((cwd) => {
    const result = spawnSync(process.execPath, [cliPath, 'unknown'], {
      cwd,
      encoding: 'utf8',
    });

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unknown|unsupported/i);
  });
});

test('CLI validates checkpoints through the packaged subcommand', () => {
  withProject((workspace) => {
    const checkpointPath = path.join(
      workspace, '~temp', 'alice', 'run-1', 'checkpoint.json',
    );
    fs.mkdirSync(path.dirname(checkpointPath), { recursive: true });
    fs.writeFileSync(checkpointPath, JSON.stringify({
      run_id: 'run-1', user_scope: 'alice', phase_id: 'requirements',
      artifact_id: 'requirement', run_state: 'running',
      field_states: { '/summary': 'resolved' }, omitted_field_paths: [],
      field_path: '/summary', current_action: 'validate_field',
      action_state: 'completed', action_result_references: [], retry_count: 0,
      evidence_references: [], clarification: null, original_prompt: 'Update',
      shared_context: {}, config_fingerprint: 'config-1',
      schema_contribution_fingerprints: {}, policy_fingerprints: {},
      base_revision: 'revision-1', resolved_values: {}, dependencies: {},
      validator_results: {}, output_target: 'master/requirements.json',
      integrity: { algorithm: 'sha256', digest: 'a'.repeat(64) },
    }));
    const args = [
      'validate-checkpoint', checkpointPath,
      '--workspace', workspace,
      '--scope', 'alice',
      '--run-id', 'run-1',
      '--kind', 'artifact',
    ];

    const valid = runCli(workspace, args);
    assert.equal(valid.status, 0, valid.stderr);
    assert.match(valid.stdout, /valid/i);
    const initialized = runCli(workspace, ['init', '--non-interactive', '--agents', 'copilot']);
    assert.equal(initialized.status, 0, initialized.stderr);
    const installedValidator = path.join(workspace, '.hive/scripts/validate-checkpoint.cjs');
    assert.equal(fs.existsSync(installedValidator), true);
    const localValid = spawnSync(process.execPath, [installedValidator, ...args.slice(1)], {
      cwd: workspace,
      encoding: 'utf8',
    });
    assert.equal(localValid.status, 0, localValid.stderr);
    assert.match(localValid.stdout, /valid/i);

    const contextCheckpointPath = path.join(
      workspace, '~temp', 'alice', 'context-run', 'checkpoint.json',
    );
    fs.mkdirSync(path.dirname(contextCheckpointPath), { recursive: true });
    fs.writeFileSync(contextCheckpointPath, JSON.stringify({
      run_id: 'context-run', user_scope: 'alice', config_root: 'config',
      workflow_context: 'setup', run_state: 'running',
      field_states: { '/project': 'in_progress' }, omitted_field_paths: [],
      field_path: '/project', current_action: 'resolve_project',
      action_state: 'not_started', action_result_references: [], retry_count: 0,
      evidence_references: [], clarification: null, original_prompt: 'Set up the project',
      shared_context: {}, config_fingerprint: 'config-1',
      schema_contribution_fingerprints: {}, policy_fingerprints: {},
      target_bases: [{ path: 'workflow.yaml', base: { kind: 'absent' } }],
      resolved_values: {}, dependencies: {}, validator_results: {}, proposal_id: null,
      integrity: { algorithm: 'sha256', digest: 'a'.repeat(64) },
    }));
    const localContextValid = spawnSync(process.execPath, [
      installedValidator,
      contextCheckpointPath,
      '--workspace', workspace,
      '--scope', 'alice',
      '--run-id', 'context-run',
      '--kind', 'context',
    ], { cwd: workspace, encoding: 'utf8' });
    assert.equal(localContextValid.status, 0, localContextValid.stderr);
    assert.match(localContextValid.stdout, /valid/i);

    const runIdIndex = args.indexOf('--run-id') + 1;
    const invalid = runCli(workspace, args.map((value, index) => (
      index === runIdIndex ? 'run-2' : value
    )));
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /run|identity/i);
  });
});

test('installed local validator bundle is generated from the TypeScript source', () => {
  const { buildSync } = require('esbuild');
  const outputPath = '.hive/scripts/validate-checkpoint.cjs';
  const build = buildSync({
    entryPoints: ['scripts/validate-checkpoint.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: outputPath,
    write: false,
  });

  assert.equal(build.outputFiles.length, 1);
  assert.equal(
    Buffer.from(build.outputFiles[0].contents).toString('utf8').replace(/\r\n/g, '\n'),
    fs.readFileSync(path.join(projectRoot, outputPath), 'utf8').replace(/\r\n/g, '\n'),
    `${outputPath} is stale; run npm run build:checkpoint-validator`,
  );
});

test('Hive framework manifest identifies version and inventories every framework resource', () => {
  const manifestPath = path.join(projectRoot, '.hive', 'manifest.json');
  const hiveManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(hiveManifest.manifestVersion, 1);
  assert.equal(hiveManifest.frameworkVersion, require('../package.json').version);
  assert.equal(hiveManifest.projectConfiguration.defaultRoot, '.hive-config/');
  assert.ok(hiveManifest.projectConfiguration.ownership.includes('not included'));
  assert.ok(hiveManifest.entryPoints.includes('.hive/config-definitions/catalog.yaml'));
  assert.ok(hiveManifest.entryPoints.includes('.hive/config-definitions/invariants.yaml'));
  assert.ok(Array.isArray(hiveManifest.components));
  assert.ok(hiveManifest.components.length > 0);

  const listedFiles = hiveManifest.components.flatMap((component) => {
    assert.ok(component.name);
    assert.ok(component.purpose);
    assert.ok(Array.isArray(component.files));
    return component.files.map((file) => {
      assert.ok(file.path);
      assert.ok(file.kind);
      assert.ok(file.purpose);
      return file.path;
    });
  });

  function walk(directory, relative = '') {
    return fs.readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))
      .flatMap((entry) => {
        const entryRelative = path.posix.join(relative, entry.name);
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return walk(fullPath, entryRelative);
        assert.ok(entry.isFile(), `unexpected file type: ${entryRelative}`);
        return [`.hive/${entryRelative}`];
      });
  }

  const actualFiles = walk(path.join(projectRoot, '.hive'))
    .filter((file) => file !== '.hive/manifest.json');
  assert.equal(new Set(listedFiles).size, listedFiles.length);
  assert.deepEqual(listedFiles.slice().sort(), actualFiles.sort());
});

test('manifest copies all packaged Hive files and independent knowledge defaults', () => {
  const { createManifest } = require('../installer/manifest.cjs');
  const manifest = createManifest(projectRoot, []);
  const destinations = manifest.map((entry) => entry.path);

  function walk(directory, relative = '') {
    return fs.readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))
      .flatMap((entry) => {
        const entryRelative = path.posix.join(relative, entry.name);
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return walk(fullPath, entryRelative);
        assert.ok(entry.isFile(), `unexpected file type: ${entryRelative}`);
        return [entryRelative];
      });
  }

  const hiveFiles = walk(path.join(projectRoot, '.hive')).map((relativePath) => `.hive/${relativePath}`);
  for (const relativePath of hiveFiles) {
    assert.ok(destinations.includes(relativePath), `missing packaged file ${relativePath}`);
  }
  assert.equal(new Set(destinations).size, destinations.length);
  assert.ok(destinations.every((destination) => !path.isAbsolute(destination)));

  const defaultCopies = [
    ['.hive/defaults/knowledge.schema.json', '.hive-config/knowledge/schema.json'],
    ['.hive/defaults/knowledge-fields.yaml', '.hive-config/knowledge/fields.yaml'],
  ];
  withProject((project) => {
    for (const [source, destination] of defaultCopies) {
      const sourceBytes = fs.readFileSync(path.join(projectRoot, source));
      const planned = manifest.find((entry) => entry.path === destination);
      assert.ok(planned, `missing independent copy ${destination}`);
      assert.deepEqual(planned.content, sourceBytes);
      fs.mkdirSync(path.dirname(path.join(project, destination)), { recursive: true });
      fs.writeFileSync(path.join(project, destination), planned.content);
      fs.appendFileSync(path.join(project, destination), '\nlocal edit');
      assert.deepEqual(fs.readFileSync(path.join(projectRoot, source)), sourceBytes);
    }
  });
});

test('manifest emits two thin native skill wrappers only for selected agents', () => {
  const { createManifest } = require('../installer/manifest.cjs');

  for (const [agentId, destinations] of Object.entries(nativeDestinations)) {
    const manifest = createManifest(projectRoot, [agentId]);
    assert.deepEqual(
      manifest.filter((entry) => Object.values(nativeDestinations).flat().includes(entry.path)).map((entry) => entry.path),
      destinations,
    );
    for (const [index, destination] of destinations.entries()) {
      const wrapper = manifest.find((entry) => entry.path === destination).content.toString('utf8');
      const skill = index === 0 ? 'artifact' : 'getting-started';
      assert.match(wrapper, new RegExp(`name: hive-${skill}`));
      assert.match(wrapper, new RegExp(`\\.hive/skills/${skill}/SKILL\\.md`));
      assert.match(wrapper, /referenced contract/i);
      assert.match(wrapper, /config(?:uration)? root|\.hive-config/i);
      assert.match(wrapper, /permission|capabilit/i);
      assert.doesNotMatch(wrapper, /Before each action checkpoint|resolution\.sources|master_boundary/i);
    }
    if (legacyDestinations[agentId]) {
      assert.equal(manifest.some((entry) => entry.path === legacyDestinations[agentId]), false);
    }
  }

  const allAgents = createManifest(projectRoot, Object.keys(agentDestinations));
  assert.deepEqual(
    allAgents.filter((entry) => Object.values(nativeDestinations).flat().includes(entry.path)).map((entry) => entry.path),
    Object.values(nativeDestinations).flat(),
  );
});

test('manifest plans no legacy migration for OpenCode', () => {
  const { createLegacyMigrationPlan } = require('../installer/manifest.cjs');
  assert.deepEqual(createLegacyMigrationPlan(['opencode']), []);
});

test('manifest rejects a symlinked packaged resource directory', {
  skip: process.platform === 'win32' && 'Windows symlink creation may require elevated privileges',
}, () => {
  const { createManifest } = require('../installer/manifest.cjs');
  withProject((testRoot) => {
    const packageRoot = path.join(testRoot, 'package');
    const actualHive = path.join(packageRoot, 'actual-hive');
    fs.mkdirSync(path.join(actualHive, 'defaults'), { recursive: true });
    fs.writeFileSync(path.join(actualHive, 'defaults/knowledge.schema.json'), '{}');
    fs.writeFileSync(path.join(actualHive, 'defaults/knowledge-fields.yaml'), 'fields: []\n');
    fs.symlinkSync(actualHive, path.join(packageRoot, '.hive'), 'dir');

    assert.throws(() => createManifest(packageRoot, []), /symlink/i);
  });
});

test('installed bilingual guides reference only packaged setup guidance', () => {
  for (const guide of ['.hive/README.md', '.hive/readme.vi.md']) {
    const contents = fs.readFileSync(path.join(projectRoot, guide), 'utf8');
    assert.doesNotMatch(contents, /\]\(\.\.\/\.hive-config\//, guide);
    assert.doesNotMatch(contents, /example configuration|cấu hình ví dụ/i, guide);
    assert.match(contents, /config-definitions\/catalog\.yaml/, guide);
    assert.match(contents, /phases|phase/i, guide);
    assert.match(contents, /concurrent filesystem changes|directory replacement|thay thế thư mục/i, guide);
    assert.match(contents, /--remove-legacy/, guide);
    assert.match(contents, /not been verified|chưa xác minh/i, guide);
    assert.match(contents, /native-format wrapper|wrapper skill native/i, guide);
  }
});

test('installer creates planned files and classifies identical files as unchanged', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    const manifest = [
      { path: '.hive/first.txt', content: Buffer.from('first') },
      { path: '.hive/nested/second.txt', content: Buffer.from('second') },
    ];
    const fresh = await install({ projectRoot: project, manifest, conflictPolicy: 'error' });
    assert.deepEqual(fresh, {
      created: ['.hive/first.txt', '.hive/nested/second.txt'],
      overwritten: [],
      skipped: [],
      unchanged: [],
      removedLegacy: [],
      warnings: [],
    });

    const rerun = await install({ projectRoot: project, manifest, conflictPolicy: 'error' });
    assert.deepEqual(rerun, {
      created: [],
      overwritten: [],
      skipped: [],
      unchanged: ['.hive/first.txt', '.hive/nested/second.txt'],
      removedLegacy: [],
      warnings: [],
    });
  });
});

test('installer filesystem behavior under mocked macOS and Windows platform labels (simulation only)', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
    try {
      for (const platform of ['darwin', 'win32']) {
        Object.defineProperty(process, 'platform', { ...platformDescriptor, value: platform });
        const result = await install({
          projectRoot: project,
          manifest: [{ path: `.hive/${platform}.txt`, content: Buffer.from(platform) }],
          conflictPolicy: 'error',
        });
        assert.deepEqual(result.created, [`.hive/${platform}.txt`]);
      }
    } finally {
      Object.defineProperty(process, 'platform', platformDescriptor);
    }

    assert.equal(fs.readFileSync(path.join(project, '.hive/darwin.txt'), 'utf8'), 'darwin');
    assert.equal(fs.readFileSync(path.join(project, '.hive/win32.txt'), 'utf8'), 'win32');
  });
});

test('installer rejects Windows overwrites when ACL preservation is unavailable but still creates new files', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    const existingFile = path.join(project, '.hive/windows-conflict.txt');
    fs.writeFileSync(existingFile, 'existing ACL-protected content');
    const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { ...platformDescriptor, value: 'win32' });
    try {
      await assert.rejects(
        install({
          projectRoot: project,
          manifest: [{ path: '.hive/windows-conflict.txt', content: Buffer.from('replacement') }],
          conflictPolicy: 'overwrite',
        }),
        /Windows.*ACL|ACL.*preserv/i,
      );
      const created = await install({
        projectRoot: project,
        manifest: [{ path: '.hive/windows-new-file.txt', content: Buffer.from('new file') }],
        conflictPolicy: 'error',
      });
      assert.deepEqual(created.created, ['.hive/windows-new-file.txt']);
    } finally {
      Object.defineProperty(process, 'platform', platformDescriptor);
    }

    assert.equal(fs.readFileSync(existingFile, 'utf8'), 'existing ACL-protected content');
    assert.equal(
      fs.readFileSync(path.join(project, '.hive/windows-new-file.txt'), 'utf8'),
      'new file',
    );
  });
});

test('installer preserves existing POSIX permission bits when overwriting', {
  skip: process.platform === 'win32',
}, async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });

    for (const mode of [0o600, 0o755]) {
      const file = path.join(project, `.hive/mode-${mode.toString(8)}.txt`);
      fs.writeFileSync(file, 'original');
      fs.chmodSync(file, mode);

      await install({
        projectRoot: project,
        manifest: [{
          path: `.hive/mode-${mode.toString(8)}.txt`,
          content: Buffer.from('replacement'),
        }],
        conflictPolicy: 'overwrite',
      });

      assert.equal(fs.statSync(file).mode & 0o777, mode);
      assert.equal(fs.readFileSync(file, 'utf8'), 'replacement');
    }
  });
});

test('installer creates replacement temporaries privately before restoring destination permissions', {
  skip: process.platform === 'win32',
}, async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    const destination = path.join(project, '.hive/private-until-ready.txt');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, 'original');
    fs.chmodSync(destination, 0o664);

    const originalOpenSync = fs.openSync;
    const originalRenameSync = fs.renameSync;
    const originalUmask = process.umask(0o002);
    let temporaryMode;
    let modeAtRename;
    fs.openSync = function (target, ...args) {
      const descriptor = originalOpenSync.call(this, target, ...args);
      if (path.basename(String(target)).startsWith('.hive-install-')) {
        temporaryMode = fs.fstatSync(descriptor).mode & 0o777;
      }
      return descriptor;
    };
    fs.renameSync = function (source, target) {
      if (path.basename(String(source)).startsWith('.hive-install-')) {
        modeAtRename = fs.statSync(source).mode & 0o777;
      }
      return originalRenameSync.call(this, source, target);
    };
    try {
      await install({
        projectRoot: project,
        manifest: [{
          path: '.hive/private-until-ready.txt',
          content: Buffer.from('replacement content'),
        }],
        conflictPolicy: 'overwrite',
      });
    } finally {
      fs.openSync = originalOpenSync;
      fs.renameSync = originalRenameSync;
      process.umask(originalUmask);
    }

    assert.equal(temporaryMode, 0o600);
    assert.equal(modeAtRename, 0o664);
    assert.equal(fs.statSync(destination).mode & 0o777, 0o664);
    assert.equal(fs.readFileSync(destination, 'utf8'), 'replacement content');
  });
});

test('installer does not remove a pre-existing colliding temporary file', {
  skip: process.platform === 'win32' && 'Windows rejects overwrites before creating a replacement temporary',
}, async () => {
  const crypto = require('node:crypto');
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    const destination = path.join(project, '.hive/conflict.txt');
    fs.writeFileSync(destination, 'original');

    const collision = path.join(
      project,
      '.hive',
      `.hive-install-${process.pid}-${Buffer.alloc(12, 0xab).toString('hex')}`,
    );
    fs.writeFileSync(collision, 'unrelated pre-existing content');
    const originalRandomBytes = crypto.randomBytes;
    crypto.randomBytes = () => Buffer.alloc(12, 0xab);
    try {
      await assert.rejects(
        install({
          projectRoot: project,
          manifest: [{ path: '.hive/conflict.txt', content: Buffer.from('replacement') }],
          conflictPolicy: 'overwrite',
        }),
        /EEXIST|already exists/i,
      );
    } finally {
      crypto.randomBytes = originalRandomBytes;
    }

    assert.equal(fs.readFileSync(collision, 'utf8'), 'unrelated pre-existing content');
    assert.equal(fs.readFileSync(destination, 'utf8'), 'original');
  });
});

test('installer atomically replaces hardlinked destinations without mutating their other links', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (testRoot) => {
    const project = path.join(testRoot, 'project');
    const outsideLink = path.join(testRoot, 'outside-hardlink.txt');
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    const destination = path.join(project, '.hive/shared.txt');
    fs.writeFileSync(destination, 'shared original');
    fs.linkSync(destination, outsideLink);

    if (process.platform === 'win32') {
      await assert.rejects(
        install({
          projectRoot: project,
          manifest: [{ path: '.hive/shared.txt', content: Buffer.from('new project content') }],
          conflictPolicy: 'overwrite',
        }),
        /Windows.*ACL|ACL.*preserv/i,
      );
      assert.equal(fs.readFileSync(destination, 'utf8'), 'shared original');
      assert.equal(fs.readFileSync(outsideLink, 'utf8'), 'shared original');
      return;
    }

    await install({
      projectRoot: project,
      manifest: [{ path: '.hive/shared.txt', content: Buffer.from('new project content') }],
      conflictPolicy: 'overwrite',
    });

    assert.equal(fs.readFileSync(destination, 'utf8'), 'new project content');
    assert.equal(fs.readFileSync(outsideLink, 'utf8'), 'shared original');
    assert.notEqual(fs.statSync(destination).ino, fs.statSync(outsideLink).ino);
  });
});

test('installer rechecks parent components and rejects a symlink swap during prompting', {
  skip: process.platform === 'win32' && 'Windows symlink creation may require elevated privileges',
}, async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (testRoot) => {
    const project = path.join(testRoot, 'project');
    const outside = path.join(testRoot, 'outside');
    fs.mkdirSync(path.join(project, '.hive/swap'), { recursive: true });
    fs.mkdirSync(outside);
    const outsideTarget = path.join(outside, 'redirected.txt');
    fs.writeFileSync(path.join(project, '.hive/conflict.txt'), 'existing');
    await assert.rejects(
      install({
        projectRoot: project,
        manifest: [
          { path: '.hive/swap/redirected.txt', content: Buffer.from('must stay inside') },
          { path: '.hive/conflict.txt', content: Buffer.from('replacement') },
        ],
        conflictPolicy: 'ask',
        chooseConflict: async () => {
          fs.renameSync(path.join(project, '.hive/swap'), path.join(project, '.hive/original-swap'));
          fs.symlinkSync(outside, path.join(project, '.hive/swap'), 'dir');
          return 'skip';
        },
      }),
      /symlink|changed since preflight/i,
    );
    assert.equal(fs.existsSync(outsideTarget), false);
    assert.equal(fs.existsSync(path.join(project, '.hive/original-swap/redirected.txt')), false);
  });
});

test('installer revalidates initially unchanged files after asynchronous conflict prompts', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    fs.writeFileSync(path.join(project, '.hive/unchanged.txt'), 'same');
    fs.writeFileSync(path.join(project, '.hive/conflict.txt'), 'existing');

    await assert.rejects(
      install({
        projectRoot: project,
        manifest: [
          { path: '.hive/unchanged.txt', content: Buffer.from('same') },
          { path: '.hive/new.txt', content: Buffer.from('new') },
          { path: '.hive/conflict.txt', content: Buffer.from('planned') },
        ],
        conflictPolicy: 'ask',
        chooseConflict: async () => {
          await Promise.resolve();
          fs.writeFileSync(path.join(project, '.hive/unchanged.txt'), 'changed during prompt');
          return 'skip';
        },
      }),
      /changed since preflight/i,
    );

    assert.equal(fs.existsSync(path.join(project, '.hive/new.txt')), false);
    assert.equal(fs.readFileSync(path.join(project, '.hive/unchanged.txt'), 'utf8'), 'changed during prompt');
  });
});

test('installer revalidates unchanged files again before reporting success', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    const unchangedPath = path.join(project, '.hive/unchanged.txt');
    fs.writeFileSync(unchangedPath, 'same');
    const originalWriteFileSync = fs.writeFileSync;
    let mutated = false;
    fs.writeFileSync = function (target, ...args) {
      const written = originalWriteFileSync.call(this, target, ...args);
      if (typeof target === 'number' && !mutated) {
        mutated = true;
        originalWriteFileSync(unchangedPath, 'changed before report');
      }
      return written;
    };
    try {
      await assert.rejects(
        install({
          projectRoot: project,
          manifest: [
            { path: '.hive/unchanged.txt', content: Buffer.from('same') },
            { path: '.hive/new.txt', content: Buffer.from('new') },
          ],
          conflictPolicy: 'error',
        }),
        /before reporting/i,
      );
    } finally {
      fs.writeFileSync = originalWriteFileSync;
    }

    assert.equal(mutated, true);
    assert.equal(fs.readFileSync(unchangedPath, 'utf8'), 'changed before report');
  });
});

test('installer preflights error conflicts before writing any planned file', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    fs.writeFileSync(path.join(project, '.hive/conflict.txt'), 'user data');
    await assert.rejects(
      install({
        projectRoot: project,
        manifest: [
          { path: '.hive/new.txt', content: Buffer.from('new') },
          { path: '.hive/conflict.txt', content: Buffer.from('replacement') },
        ],
        conflictPolicy: 'error',
      }),
      /conflict/i,
    );
    assert.equal(fs.existsSync(path.join(project, '.hive/new.txt')), false);
    assert.equal(fs.readFileSync(path.join(project, '.hive/conflict.txt'), 'utf8'), 'user data');
  });
});

test('installer skip, overwrite, and ask policies respect platform overwrite limits', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    fs.writeFileSync(path.join(project, '.hive/skip.txt'), 'keep');
    fs.writeFileSync(path.join(project, '.hive/overwrite.txt'), 'old');
    const manifest = [
      { path: '.hive/skip.txt', content: Buffer.from('new') },
      { path: '.hive/overwrite.txt', content: Buffer.from('replacement') },
      { path: '.hive/add.txt', content: Buffer.from('add') },
    ];

    const skipped = await install({ projectRoot: project, manifest, conflictPolicy: 'skip' });
    assert.deepEqual(skipped, {
      created: ['.hive/add.txt'],
      overwritten: [],
      skipped: ['.hive/skip.txt', '.hive/overwrite.txt'],
      unchanged: [],
      removedLegacy: [],
      warnings: [],
    });
    assert.equal(fs.readFileSync(path.join(project, '.hive/skip.txt'), 'utf8'), 'keep');

    if (process.platform === 'win32') {
      await assert.rejects(
        install({ projectRoot: project, manifest, conflictPolicy: 'overwrite' }),
        /Windows.*ACL|ACL.*preserv/i,
      );
      assert.equal(fs.readFileSync(path.join(project, '.hive/skip.txt'), 'utf8'), 'keep');
      assert.equal(fs.readFileSync(path.join(project, '.hive/overwrite.txt'), 'utf8'), 'old');
      assert.equal(fs.readFileSync(path.join(project, '.hive/add.txt'), 'utf8'), 'add');
    } else {
      const overwritten = await install({ projectRoot: project, manifest, conflictPolicy: 'overwrite' });
      assert.deepEqual(overwritten, {
        created: [],
        overwritten: ['.hive/skip.txt', '.hive/overwrite.txt'],
        skipped: [],
        unchanged: ['.hive/add.txt'],
        removedLegacy: [],
        warnings: [],
      });
      assert.equal(fs.readFileSync(path.join(project, '.hive/overwrite.txt'), 'utf8'), 'replacement');
    }
  });

  await withProject(async (project) => {
    fs.mkdirSync(path.join(project, '.hive'), { recursive: true });
    fs.writeFileSync(path.join(project, '.hive/first.txt'), 'old one');
    fs.writeFileSync(path.join(project, '.hive/second.txt'), 'old two');
    const decisions = [];
    const options = {
      projectRoot: project,
      manifest: [
        { path: '.hive/first.txt', content: Buffer.from('new one') },
        { path: '.hive/second.txt', content: Buffer.from('new two') },
      ],
      conflictPolicy: 'ask',
      chooseConflict: async (relativePath) => {
        decisions.push(relativePath);
        return relativePath.endsWith('first.txt') ? 'overwrite' : 'skip';
      },
    };
    if (process.platform === 'win32') {
      await assert.rejects(install(options), /Windows.*ACL|ACL.*preserv/i);
      assert.equal(fs.readFileSync(path.join(project, '.hive/first.txt'), 'utf8'), 'old one');
      assert.equal(fs.readFileSync(path.join(project, '.hive/second.txt'), 'utf8'), 'old two');
    } else {
      const result = await install(options);
      assert.deepEqual(result, {
        created: [],
        overwritten: ['.hive/first.txt'],
        skipped: ['.hive/second.txt'],
        unchanged: [],
        removedLegacy: [],
        warnings: [],
      });
    }
    assert.deepEqual(decisions, ['.hive/first.txt', '.hive/second.txt']);
  });
});

test('installer rejects unsafe paths, duplicates, and directories without writing', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    const content = Buffer.from('planned');
    const invalidManifests = [
      [{ path: '/absolute.txt', content }],
      [{ path: '../escape.txt', content }],
      [{ path: '.hive\\windows.txt', content }],
      [{ path: '.hive/alternate:stream.txt', content }],
      [{ path: '.hive/CON.txt', content }],
      [{ path: '.hive/duplicate.txt', content }, { path: '.hive/duplicate.txt', content }],
    ];
    for (const manifest of invalidManifests) {
      await assert.rejects(
        install({ projectRoot: project, manifest, conflictPolicy: 'overwrite' }),
        /path|duplicate|unsafe/i,
      );
    }

    fs.mkdirSync(path.join(project, '.hive/directory.txt'), { recursive: true });
    await assert.rejects(
      install({
        projectRoot: project,
        manifest: [{ path: '.hive/directory.txt', content }],
        conflictPolicy: 'overwrite',
      }),
      /regular file|directory/i,
    );

  });
});

test('installer rejects symlink path components and destinations', {
  skip: process.platform === 'win32' && 'Windows symlink creation may require elevated privileges',
}, async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    const content = Buffer.from('planned');
    fs.mkdirSync(path.join(project, '.hive/real'), { recursive: true });
    fs.symlinkSync(path.join(project, '.hive/real'), path.join(project, '.hive/linked'));
    await assert.rejects(
      install({
        projectRoot: project,
        manifest: [{ path: '.hive/linked/file.txt', content }],
        conflictPolicy: 'overwrite',
      }),
      /symlink/i,
    );
    fs.symlinkSync(path.join(project, '.hive/real'), path.join(project, '.hive/symlink.txt'));
    await assert.rejects(
      install({
        projectRoot: project,
        manifest: [{ path: '.hive/symlink.txt', content }],
        conflictPolicy: 'overwrite',
      }),
      /symlink/i,
    );
    assert.equal(fs.existsSync(path.join(project, '.hive/real/file.txt')), false);
  });
});

test('installer reports files already created when a later filesystem write fails', async () => {
  const { install } = require('../installer/install.cjs');
  await withProject(async (project) => {
    const originalWriteFileSync = fs.writeFileSync;
    let writes = 0;
    fs.writeFileSync = function (...args) {
      writes += 1;
      if (writes === 2) throw new Error('injected write failure');
      return originalWriteFileSync.apply(this, args);
    };
    try {
      await assert.rejects(
        install({
          projectRoot: project,
          manifest: [
            { path: '.hive/first.txt', content: Buffer.from('first') },
            { path: '.hive/second.txt', content: Buffer.from('second') },
          ],
          conflictPolicy: 'error',
        }),
        (error) => {
          assert.match(error.message, /injected write failure/);
          assert.deepEqual(error.result.created, ['.hive/first.txt', '.hive/second.txt']);
          assert.deepEqual(error.result.overwritten, []);
          return true;
        },
      );
      assert.equal(fs.existsSync(path.join(project, '.hive/second.txt')), true);
    } finally {
      fs.writeFileSync = originalWriteFileSync;
    }
  });
});

test('CLI installs selected agents and prints the manual configuration warning', () => {
  withProject((project) => {
    const result = runCli(project, ['init', '--non-interactive', '--agents', 'copilot,cursor']);

    assert.equal(result.status, 0, result.stderr);
    for (const agentId of ['copilot', 'cursor']) {
      assert.equal(fs.existsSync(path.join(project, agentDestinations[agentId])), true);
    }
    assert.equal(fs.existsSync(path.join(project, agentDestinations.claude)), false);
    assert.equal(fs.existsSync(path.join(project, '.hive-config/knowledge/schema.json')), true);
    assert.equal(fs.existsSync(path.join(project, '.hive-config/knowledge/fields.yaml')), true);
    assert.match(result.stdout, /project configuration.*manually|manual.*project configuration/i);
    assert.match(result.stdout, /\.hive\/config-definitions|registry|phase/i);
  });
});

test('CLI can install all five integrations', () => {
  withProject((project) => {
    const result = runCli(project, [
      'init',
      '--non-interactive',
      '--agents',
      'copilot,claude,cursor,kiro,opencode',
    ]);

    assert.equal(result.status, 0, result.stderr);
    for (const destinations of Object.values(nativeDestinations)) {
      for (const destination of destinations) {
        assert.equal(fs.existsSync(path.join(project, destination)), true, destination);
      }
    }
  });
});

test('noninteractive migration preserves matching legacy files unless explicitly enabled', () => {
  withProject((project) => {
    const copilotLegacy = createLegacyIntegration(project, 'copilot');
    const claudeLegacy = createLegacyIntegration(project, 'claude');

    const preserve = runCli(project, ['init', '--non-interactive', '--agents', 'copilot']);
    assert.equal(preserve.status, 0, preserve.stderr);
    assert.equal(fs.readFileSync(copilotLegacy, 'utf8'), priorLegacyContents.copilot);
    assert.match(preserve.stdout, /legacy.*preserv|preserv.*legacy/i);
    assert.equal(fs.existsSync(claudeLegacy), true, 'unselected legacy integration must remain');

    const remove = runCli(project, [
      'init',
      '--non-interactive',
      '--agents',
      'copilot',
      '--remove-legacy',
    ]);
    assert.equal(remove.status, 0, remove.stderr);
    assert.equal(fs.existsSync(copilotLegacy), false);
    assert.equal(fs.existsSync(claudeLegacy), true, 'unselected legacy integration must not be deleted');
    assert.match(remove.stdout, /removed legacy/i);
  });
});

test('legacy migration retains modified, symlinked and unsupported selected files with warnings', {
  skip: process.platform === 'win32' && 'Windows symlink creation may require elevated privileges',
}, () => {
  withProject((project) => {
    const modified = createLegacyIntegration(project, 'copilot', 'user-edited content\n');
    const target = path.join(project, 'outside.txt');
    fs.writeFileSync(target, 'outside content');
    const symlinked = path.join(project, legacyDestinations.claude);
    fs.mkdirSync(path.dirname(symlinked), { recursive: true });
    fs.symlinkSync(target, symlinked);
    const unsupported = path.join(project, legacyDestinations.cursor);
    fs.mkdirSync(unsupported, { recursive: true });

    const result = runCli(project, [
      'init',
      '--non-interactive',
      '--agents',
      'copilot,claude,cursor',
      '--remove-legacy',
    ]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(modified, 'utf8'), 'user-edited content\n');
    assert.equal(fs.lstatSync(symlinked).isSymbolicLink(), true);
    assert.equal(fs.statSync(target).isFile(), true);
    assert.equal(fs.statSync(unsupported).isDirectory(), true);
    assert.match(result.stdout, /modified|changed/i);
    assert.match(result.stdout, /symlink/i);
    assert.match(result.stdout, /unsupported|regular file/i);
  });
});

test('interactive migration asks separately for each matching selected legacy file before writes', async () => {
  const { run } = require('../bin/hive-boots.cjs');
  await withProject(async (project) => {
    const copilotLegacy = createLegacyIntegration(project, 'copilot');
    const claudeLegacy = createLegacyIntegration(project, 'claude');
    const prompts = [];
    const responses = ['yes', 'no'];
    let stdout = '';
    let stderr = '';
    const status = await run(['init', '--agents', 'copilot,claude', '--on-conflict', 'overwrite'], {
      cwd: project,
      isTTY: true,
      prompt: async (message) => {
        prompts.push(message);
        assert.equal(fs.existsSync(path.join(project, nativeDestinations.copilot[0])), false);
        return responses.shift();
      },
      stdout: { write: (text) => { stdout += text; } },
      stderr: { write: (text) => { stderr += text; } },
    });

    assert.equal(status, 0, stderr);
    assert.equal(prompts.length, 2);
    assert.ok(prompts[0].includes(legacyDestinations.copilot));
    assert.ok(prompts[1].includes(legacyDestinations.claude));
    assert.equal(fs.existsSync(copilotLegacy), false);
    assert.equal(fs.readFileSync(claudeLegacy, 'utf8'), priorLegacyContents.claude);
    assert.match(stdout, /removed legacy/i);
  });
});

test('legacy content is rechecked before deletion and partial writes are reported', async () => {
  const { run } = require('../bin/hive-boots.cjs');
  await withProject(async (project) => {
    const legacy = createLegacyIntegration(project, 'copilot');
    const originalWriteFileSync = fs.writeFileSync;
    let changed = false;
    fs.writeFileSync = function (target, ...args) {
      const written = originalWriteFileSync.call(this, target, ...args);
      if (typeof target === 'number' && !changed) {
        changed = true;
        fs.appendFileSync(legacy, 'changed while installing\n');
      }
      return written;
    };
    let stderr = '';
    try {
      const status = await run([
        'init',
        '--non-interactive',
        '--agents',
        'copilot',
        '--remove-legacy',
      ], {
        cwd: project,
        isTTY: false,
        stderr: { write: (text) => { stderr += text; } },
      });
      assert.equal(status, 1);
    } finally {
      fs.writeFileSync = originalWriteFileSync;
    }

    assert.match(stderr, /changed since preflight|changed before deletion/i);
    assert.match(stderr, /Created:|created/i);
    assert.equal(fs.readFileSync(legacy, 'utf8'), `${priorLegacyContents.copilot}changed while installing\n`);
    assert.equal(fs.existsSync(path.join(project, nativeDestinations.copilot[0])), true);
  });
});

test('legacy path is rechecked before deletion and a symlink is never followed', {
  skip: process.platform === 'win32' && 'Windows symlink creation may require elevated privileges',
}, async () => {
  const { run } = require('../bin/hive-boots.cjs');
  await withProject(async (project) => {
    const legacy = createLegacyIntegration(project, 'copilot');
    const outside = path.join(project, 'outside.txt');
    fs.writeFileSync(outside, 'outside content\n');
    const originalWriteFileSync = fs.writeFileSync;
    let replaced = false;
    fs.writeFileSync = function (target, ...args) {
      const written = originalWriteFileSync.call(this, target, ...args);
      if (typeof target === 'number' && !replaced) {
        replaced = true;
        fs.unlinkSync(legacy);
        fs.symlinkSync(outside, legacy);
      }
      return written;
    };
    let stderr = '';
    try {
      const status = await run([
        'init',
        '--non-interactive',
        '--agents',
        'copilot',
        '--remove-legacy',
      ], {
        cwd: project,
        isTTY: false,
        stderr: { write: (text) => { stderr += text; } },
      });
      assert.equal(status, 1);
    } finally {
      fs.writeFileSync = originalWriteFileSync;
    }

    assert.match(stderr, /symlink|changed since preflight/i);
    assert.equal(fs.lstatSync(legacy).isSymbolicLink(), true);
    assert.equal(fs.readFileSync(outside, 'utf8'), 'outside content\n');
  });
});

test('legacy deletion reports prior deletions if a later delete fails', async () => {
  const { run } = require('../bin/hive-boots.cjs');
  await withProject(async (project) => {
    const firstLegacy = createLegacyIntegration(project, 'copilot');
    const secondLegacy = createLegacyIntegration(project, 'claude');
    const originalUnlinkSync = fs.unlinkSync;
    let stderr = '';
    fs.unlinkSync = function (target) {
      if (path.resolve(String(target)) === path.resolve(secondLegacy)) {
        throw new Error('injected deletion failure');
      }
      return originalUnlinkSync.call(this, target);
    };
    try {
      const status = await run([
        'init',
        '--non-interactive',
        '--agents',
        'copilot,claude',
        '--remove-legacy',
      ], {
        cwd: project,
        isTTY: false,
        stderr: { write: (text) => { stderr += text; } },
      });
      assert.equal(status, 1);
    } finally {
      fs.unlinkSync = originalUnlinkSync;
    }

    assert.equal(fs.existsSync(firstLegacy), false);
    assert.equal(fs.readFileSync(secondLegacy, 'utf8'), priorLegacyContents.claude);
    assert.match(stderr, /injected deletion failure/);
    assert.match(stderr, /Removed legacy:.*\.github\/instructions\/hive\.instructions\.md/s);
    assert.match(stderr, /Created:/);
  });
});

test('CLI rejects missing, invalid, duplicate, and malformed options before writing', () => {
  const invalidArguments = [
    ['init', '--non-interactive'],
    ['init', '--non-interactive', '--agents'],
    ['init', '--non-interactive', '--agents', ''],
    ['init', '--non-interactive', '--agents', 'unknown'],
    ['init', '--non-interactive', '--agents', 'copilot,copilot'],
    ['init', '--non-interactive', '--agents', 'copilot', '--on-conflict'],
    ['init', '--non-interactive', '--agents', 'copilot', '--on-conflict', 'ask'],
    ['init', '--non-interactive', '--agents', 'copilot', '--unexpected'],
    ['init', '--non-interactive', '--agents', 'copilot', '--remove-legacy', '--remove-legacy'],
  ];

  for (const args of invalidArguments) {
    withProject((project) => {
      const result = runCli(project, args);
      assert.notEqual(result.status, 0, args.join(' '));
      assert.match(result.stderr, /error|agent|option|value|require/i);
      assert.equal(fs.existsSync(path.join(project, agentDestinations.copilot)), false);
    });
  }
});

test('noninteractive conflict policies error, skip, and overwrite are explicit and safe', () => {
  const overwriteStatus = process.platform === 'win32' ? 1 : 0;
  for (const [policy, expectedStatus] of [
    ['error', 1],
    ['skip', 0],
    ['overwrite', overwriteStatus],
    [undefined, 1],
  ]) {
    withProject((project) => {
      const integrationPath = path.join(project, agentDestinations.copilot);
      fs.mkdirSync(path.dirname(integrationPath), { recursive: true });
      fs.writeFileSync(integrationPath, 'existing user instructions\n');
      const args = ['init', '--non-interactive', '--agents', 'copilot'];
      if (policy) args.push('--on-conflict', policy);
      const result = runCli(project, args);

      assert.equal(result.status, expectedStatus, result.stderr);
      if (policy === 'skip') {
        assert.equal(fs.readFileSync(integrationPath, 'utf8'), 'existing user instructions\n');
        assert.match(result.stdout, /incomplete|skipped/i);
        assert.equal(fs.existsSync(path.join(project, '.hive-config/knowledge/schema.json')), true);
      } else if (policy === 'overwrite') {
        if (process.platform === 'win32') {
          assert.equal(fs.readFileSync(integrationPath, 'utf8'), 'existing user instructions\n');
          assert.match(result.stderr, /Windows.*ACL|ACL.*preserv/i);
          assert.equal(fs.existsSync(path.join(project, '.hive-config/knowledge/schema.json')), false);
        } else {
          assert.notEqual(fs.readFileSync(integrationPath, 'utf8'), 'existing user instructions\n');
          assert.match(result.stdout, /overwritten/i);
        }
      } else {
        assert.equal(fs.readFileSync(integrationPath, 'utf8'), 'existing user instructions\n');
        assert.equal(fs.existsSync(path.join(project, '.hive-config/knowledge/schema.json')), false);
      }
    });
  }
});

test('interactive CLI uses injected prompts for agents and each conflict', async () => {
  const { run } = require('../bin/hive-boots.cjs');
  await withProject(async (project) => {
    const integrationPath = path.join(project, agentDestinations.copilot);
    fs.mkdirSync(path.dirname(integrationPath), { recursive: true });
    fs.writeFileSync(integrationPath, 'manual file\n');
    const responses = ['copilot', 'yes'];
    const prompts = [];
    let stdout = '';
    let stderr = '';
    const status = await run(['init'], {
      cwd: project,
      isTTY: true,
      prompt: async (message) => {
        prompts.push(message);
        return responses.shift();
      },
      stdout: { write: (text) => { stdout += text; } },
      stderr: { write: (text) => { stderr += text; } },
    });

    assert.equal(prompts.length, 2);
    assert.match(prompts[1], /overwrite/i);
    if (process.platform === 'win32') {
      assert.equal(status, 1);
      assert.match(stderr, /Windows.*ACL|ACL.*preserv/i);
      assert.equal(fs.readFileSync(integrationPath, 'utf8'), 'manual file\n');
    } else {
      assert.equal(status, 0, stderr);
      assert.match(fs.readFileSync(integrationPath, 'utf8'), /\.hive\/skills\/artifact/);
      assert.match(stdout, /overwritten/i);
    }
  });
});

test('CLI refuses to prompt when standard input is not a TTY', async () => {
  const { run } = require('../bin/hive-boots.cjs');
  await withProject(async (project) => {
    let stderr = '';
    const status = await run(['init'], {
      cwd: project,
      isTTY: false,
      stderr: { write: (text) => { stderr += text; } },
    });
    assert.notEqual(status, 0);
    assert.match(stderr, /non-interactive|TTY|--agents/i);
    assert.equal(fs.existsSync(path.join(project, '.hive')), false);
  });

  await withProject(async (project) => {
    let stderr = '';
    const status = await run([
      'init',
      '--agents',
      'copilot',
      '--on-conflict',
      'overwrite',
    ], {
      cwd: project,
      isTTY: false,
      stderr: { write: (text) => { stderr += text; } },
    });
    assert.notEqual(status, 0);
    assert.match(stderr, /legacy|interactive|TTY/i);
    assert.equal(fs.existsSync(path.join(project, '.hive')), false);
  });

  withProject((project) => {
    const result = runCli(project, ['init']);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /non-interactive|TTY|--agents/i);
  });
});

test('allowlisted npm package runs its executable with defaults and all integrations', async () => {
  await withProject(async (testRoot) => {
    const packageDir = path.join(testRoot, 'package');
    const unpackedDir = path.join(packageDir, 'unpacked');
    const project = path.join(testRoot, 'consumer');
    fs.mkdirSync(packageDir, { recursive: true });
    fs.mkdirSync(unpackedDir, { recursive: true });
    fs.mkdirSync(project, { recursive: true });

    const npmCliPath = resolveNpmCliPath();
    assert.ok(npmCliPath, 'could not resolve npm CLI from npm_execpath or standard PATH locations');
    const pack = await execFile(process.execPath, [npmCliPath,
      'pack',
      '--json',
      '--ignore-scripts',
      '--pack-destination',
      packageDir,
    ], { cwd: projectRoot });
    const packed = JSON.parse(pack.stdout)[0];
    assert.ok(packed.files.some((file) => file.path === 'bin/hive-boots.cjs'));
    assert.ok(packed.files.some((file) => file.path === 'installer/manifest.cjs'));
    assert.ok(packed.files.some((file) => file.path === 'scripts/validate-checkpoint.ts'));
    assert.ok(packed.files.some((file) => file.path === '.hive/scripts/validate-checkpoint.cjs'));
    assert.ok(packed.files.some((file) => file.path === '.hive/defaults/knowledge.schema.json'));
    assert.ok(packed.files.some((file) => file.path === '.hive/defaults/knowledge-fields.yaml'));
    for (const skill of ['artifact', 'getting-started']) {
      assert.ok(packed.files.some((file) => file.path === `.hive/skills/${skill}/SKILL.md`));
    }
    assert.equal(packed.files.some((file) => file.path.startsWith('.hive-config/')), false);
    assert.equal(packed.files.some((file) => file.path.startsWith('tests/')), false);

    const tarball = path.join(packageDir, packed.filename);
    const extracted = spawnSync('tar', ['-xzf', tarball, '-C', unpackedDir], { encoding: 'utf8' });
    assert.equal(extracted.status, 0, extracted.stderr);
    const unpackedPackage = path.join(unpackedDir, 'package');
    const unpackedManifest = JSON.parse(fs.readFileSync(
      path.join(unpackedPackage, 'package.json'),
      'utf8',
    ));
    assert.ok(unpackedManifest.dependencies.tsx);
    const unpackedCli = path.join(unpackedPackage, 'bin/hive-boots.cjs');
    if (process.platform !== 'win32') {
      assert.notEqual(fs.statSync(unpackedCli).mode & 0o111, 0, 'npm bin must be executable in the tarball');
    }
    const cliResult = spawnSync(process.execPath, [unpackedCli,
      'init',
      '--non-interactive',
      '--agents',
      'copilot,claude,cursor,kiro,opencode',
    ], { cwd: project, encoding: 'utf8' });

    assert.equal(cliResult.status, 0, cliResult.stderr);
    assert.equal(fs.existsSync(path.join(project, '.hive-config/knowledge/schema.json')), true);
    assert.equal(fs.existsSync(path.join(project, '.hive-config/knowledge/fields.yaml')), true);
    for (const destinations of Object.values(nativeDestinations)) {
      for (const destination of destinations) {
        assert.equal(fs.existsSync(path.join(project, destination)), true, destination);
      }
    }

    const checkpointPath = path.join(
      project, '~temp', 'alice', 'run-1', 'checkpoint.json',
    );
    fs.mkdirSync(path.dirname(checkpointPath), { recursive: true });
    fs.writeFileSync(checkpointPath, JSON.stringify({
      run_id: 'run-1', user_scope: 'alice', config_root: 'config',
      workflow_context: 'setup', run_state: 'running',
      field_states: { '/project': 'in_progress' }, omitted_field_paths: [],
      field_path: '/project', current_action: 'resolve_project',
      action_state: 'not_started', action_result_references: [], retry_count: 0,
      evidence_references: [], clarification: null, original_prompt: 'Set up',
      shared_context: {}, config_fingerprint: 'config-1',
      schema_contribution_fingerprints: {}, policy_fingerprints: {},
      target_bases: [{ path: 'workflow.yaml', base: { kind: 'absent' } }],
      resolved_values: {}, dependencies: {}, validator_results: {},
      proposal_id: null,
      integrity: { algorithm: 'sha256', digest: 'a'.repeat(64) },
    }));
    const validCheckpoint = spawnSync(process.execPath, [
      unpackedCli,
      'validate-checkpoint',
      checkpointPath,
      '--workspace', project,
      '--scope', 'alice',
      '--run-id', 'run-1',
      '--kind', 'context',
    ], { cwd: project, encoding: 'utf8' });
    assert.equal(validCheckpoint.status, 0, validCheckpoint.stderr);
    assert.match(validCheckpoint.stdout, /valid/i);
    const invalidCheckpoint = spawnSync(process.execPath, [
      unpackedCli,
      'validate-checkpoint',
      checkpointPath,
      '--workspace', project,
      '--scope', 'alice',
      '--run-id', 'run-2',
      '--kind', 'context',
    ], { cwd: project, encoding: 'utf8' });
    assert.notEqual(invalidCheckpoint.status, 0);
    assert.match(invalidCheckpoint.stderr, /run|identity/i);
  });
});
