'use strict';

const fs = require('node:fs');
const path = require('node:path');

const AGENT_SKILL_ROOTS = {
  copilot: '.github/skills',
  claude: '.claude/skills',
  cursor: '.cursor/skills',
  kiro: '.kiro/skills',
  opencode: '.opencode/skills',
};

const SKILLS = [
  {
    name: 'hive-artifact',
    canonicalName: 'artifact',
    description: 'Resolve artifact fields using project policies, evidence, validation and resumable checkpoints.',
  },
  {
    name: 'hive-getting-started',
    canonicalName: 'getting-started',
    description: 'Gather project knowledge and propose its creation or update through the artifact workflow.',
  },
];

const LEGACY_INTEGRATIONS = {
  copilot: {
    path: '.github/instructions/hive.instructions.md',
    header: '---\napplyTo: "**"\n---\n\n',
  },
  claude: {
    path: '.claude/rules/hive.md',
    header: '',
  },
  cursor: {
    path: '.cursor/rules/hive.mdc',
    header: '---\nalwaysApply: true\ndescription: Hive project guidance\n---\n\n',
  },
  kiro: {
    path: '.kiro/steering/hive.md',
    header: '---\ninclusion: always\n---\n\n',
  },
};

const LEGACY_INSTRUCTION_BODY = `For Hive artifact work, read and follow \`.hive/skills/artifact/SKILL.md\` and every contract it references. For onboarding, read and follow \`.hive/skills/getting-started/SKILL.md\` and its referenced contracts.

Before any operation, verify the actual permissions, tools, and capabilities required for that operation. Instructions do not grant permissions or establish safety guarantees. If a required permission or capability cannot be verified, stop and ask a human.
`;

const CONFIGURATION_INSTRUCTION = 'Read the selected project configuration root (`.hive-config/` by default, or its configured location) and the configuration required by that skill before acting.';
const FAIL_CLOSED_INSTRUCTION = 'Read and follow the canonical Hive skill and its referenced contracts. Verify actual permissions and required tools or capabilities for each action; configuration and instructions do not grant them. If a skill, contract, selected project configuration root or required configuration, permission, or tool is missing, unavailable, or unverifiable, stop and ask a human.';

function assertAgentIds(agentIds) {
  if (!Array.isArray(agentIds)) throw new TypeError('agentIds must be an array');
  const seen = new Set();
  for (const agentId of agentIds) {
    if (!Object.hasOwn(AGENT_SKILL_ROOTS, agentId)) {
      throw new Error(`Unsupported agent: ${String(agentId)}`);
    }
    if (seen.has(agentId)) throw new Error(`Duplicate agent: ${agentId}`);
    seen.add(agentId);
  }
}

function collectHiveFiles(packageRoot, directory = '.hive') {
  const fullDirectory = path.join(packageRoot, ...directory.split('/'));
  const directoryStats = fs.lstatSync(fullDirectory);
  if (directoryStats.isSymbolicLink()) {
    throw new Error(`Refusing symlink in packaged Hive resources: ${directory}`);
  }
  if (!directoryStats.isDirectory()) {
    throw new Error(`Unsupported file type in packaged Hive resources: ${directory}`);
  }
  const entries = fs.readdirSync(fullDirectory, { withFileTypes: true })
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  const files = [];

  for (const entry of entries) {
    const relativePath = `${directory}/${entry.name}`;
    const fullPath = path.join(packageRoot, ...relativePath.split('/'));
    const stats = fs.lstatSync(fullPath);
    if (stats.isSymbolicLink()) throw new Error(`Refusing symlink in packaged Hive resources: ${relativePath}`);
    if (stats.isDirectory()) {
      files.push(...collectHiveFiles(packageRoot, relativePath));
    } else if (stats.isFile()) {
      files.push({ path: relativePath, content: fs.readFileSync(fullPath) });
    } else {
      throw new Error(`Unsupported file type in packaged Hive resources: ${relativePath}`);
    }
  }

  return files;
}

function createSkillWrapper(skill) {
  const body = [
    `Read and follow \`.hive/skills/${skill.canonicalName}/SKILL.md\`.`,
    CONFIGURATION_INSTRUCTION,
    FAIL_CLOSED_INSTRUCTION,
    '',
  ].join('\n\n');
  return Buffer.from(`---\nname: ${skill.name}\ndescription: ${skill.description}\n---\n\n# ${skill.name}\n\n${body}`, 'utf8');
}

function createManifest(packageRoot, agentIds) {
  assertAgentIds(agentIds);
  const root = path.resolve(packageRoot);
  const manifest = collectHiveFiles(root);
  const defaults = [
    ['.hive/defaults/knowledge.schema.json', '.hive-config/schema/knowledge.schema.json'],
    ['.hive/defaults/knowledge-fields.yaml', '.hive-config/fields/knowledge.yaml'],
  ];

  for (const [source, destination] of defaults) {
    manifest.push({
      path: destination,
      content: fs.readFileSync(path.join(root, ...source.split('/'))),
    });
  }

  for (const agentId of agentIds) {
    for (const skill of SKILLS) {
      manifest.push({
        path: `${AGENT_SKILL_ROOTS[agentId]}/${skill.name}/SKILL.md`,
        content: createSkillWrapper(skill),
      });
    }
  }

  return manifest;
}

function createLegacyMigrationPlan(agentIds) {
  assertAgentIds(agentIds);
  return agentIds
    .filter((agentId) => Object.hasOwn(LEGACY_INTEGRATIONS, agentId))
    .map((agentId) => ({
      path: LEGACY_INTEGRATIONS[agentId].path,
      content: Buffer.from(
        `${LEGACY_INTEGRATIONS[agentId].header}${LEGACY_INSTRUCTION_BODY}`,
        'utf8',
      ),
    }));
}

module.exports = { createLegacyMigrationPlan, createManifest };
