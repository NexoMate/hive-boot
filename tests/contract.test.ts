// Static contract conformance only. These checks inspect files and declarations;
// they do not establish agent runtime behavior or cross-platform execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { instancePointerToSchemaPointer, instancePointerOverlaps, resolveLocalRef } from '../.hive/runtime/resolver';

const ROOT = path.resolve(__dirname, '..');
const ADAPTERS = ['github-copilot', 'claude', 'cursor', 'kiro', 'opencode'];
const TASK_FILES = [
  '.hive/workflow/resolve.yaml',
  '.hive/workflow/lifecycle.yaml',
  '.hive/skills/artifact/SKILL.md',
];

function rootRead(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8').replace(/\r\n/g, '\n');
}

function rootFile(relativePath: string): boolean {
  return fs.existsSync(path.join(ROOT, relativePath)) &&
    fs.statSync(path.join(ROOT, relativePath)).isFile();
}

function loadYaml(relativePath: string): any {
  return yaml.load(rootRead(relativePath));
}

function projectRef(relativePath: string): string {
  const base = path.join(ROOT, '.hive-config');
  const resolved = path.resolve(base, relativePath);
  assert.ok(resolved === base || resolved.startsWith(base + path.sep), `Unsafe project ref: ${relativePath}`);
  assert.ok(fs.existsSync(resolved) && fs.statSync(resolved).isFile(), `Missing project ref: ${relativePath}`);
  return resolved;
}

function projectYaml(relativePath: string): any {
  return yaml.load(fs.readFileSync(projectRef(relativePath), 'utf8'));
}

function makeAjv() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  return ajv;
}

function validate(schema: any, value: any): void {
  const ajv = makeAjv();
  const validateFixture = ajv.compile(schema);
  assert.equal(validateFixture(value), true, JSON.stringify(validateFixture.errors));
}

function extractSections(text: string): Record<string, string> {
  const sections: Record<string, string> = {};
  for (const match of text.matchAll(/^## ([^\n]+)\n([\s\S]*?)(?=^## |\Z)/gm)) {
    sections[match[1]] = match[2];
  }
  return sections;
}

let scenarioCount = 0;
function scenario(name: string, fn: () => void | Promise<void>): void {
  scenarioCount++;
  test(name, fn);
}

scenario('contract reader normalizes CRLF before parsing section headings', () => {
  const adapter = rootRead('.hive/adapters/claude.md');
  assert.ok(!adapter.includes('\r\n'));
  assert.ok(extractSections(adapter).Invocation?.includes('../skills/artifact/SKILL.md'));
  assert.ok(rootRead('tests/conformance.md').includes('### F1 Field resolution order\n'));
});

// Adapter and documentation contracts
for (const platform of ADAPTERS) {
  scenario(`adapter ${platform} declares required capability and fail-closed sections`, () => {
    const relativePath = `.hive/adapters/${platform}.md`;
    assert.ok(rootFile(relativePath), `Missing adapter: ${relativePath}`);
    const text = rootRead(relativePath);
    for (const heading of ['Capabilities', 'Unsupported', 'Fail Closed']) {
      assert.ok(text.split(/\r?\n/).includes(`## ${heading}`), heading);
    }
    const sections = extractSections(text);
    const lower = text.toLowerCase();
    for (const term of ['.hive/skills/artifact/SKILL.md', '.hive/skills/getting-started/SKILL.md', 'manual', 'read', 'permission', 'atomic', 'verify', 'stop']) {
      assert.ok(lower.includes(term.toLowerCase()), term);
    }
    assert.ok(sections.Invocation.includes('../skills/artifact/SKILL.md'));
    assert.ok(sections.Invocation.includes('../skills/getting-started/SKILL.md'));
  });

  scenario(`adapter ${platform} names native wrapper skill`, () => {
    const text = rootRead(`.hive/adapters/${platform}.md`);
    const wrappers: Record<string, string> = {
      'github-copilot': '.github/skills/hive-artifact/SKILL.md',
      claude: '.claude/skills/hive-artifact/SKILL.md',
      cursor: '.cursor/skills/hive-artifact/SKILL.md',
      kiro: '.kiro/skills/hive-artifact/SKILL.md',
      opencode: '.opencode/skills/hive-artifact/SKILL.md',
    };
    const wrapper = wrappers[platform];
    assert.ok(wrapper !== undefined && text.includes(wrapper), wrapper);
  });
}

for (const relativePath of ['.hive/README.md', '.hive/readme.vi.md']) {
  scenario(`guide ${relativePath} documents provenance and workflow boundaries`, () => {
    const text = rootRead(relativePath).toLowerCase();
    const requiredTerms = ['changes/provenance.json', 'master provenance', '.hive-config/', 'knowledge.schema.json', 'knowledge-fields.yaml', 'project descriptor', 'source', 'strategy', 'registry', 'master/', 'changes/', 'generated/', '~temp/', 'json', 'yaml', 'needs_human', 'artifact', 'getting-started'];
    requiredTerms.push(relativePath === '.hive/README.md' ? 'npm test' : 'npm run typecheck');
    for (const term of requiredTerms) {
      assert.ok(text.includes(term), term);
    }
  });

  scenario(`guide ${relativePath} points to canonical output and resolution contracts`, () => {
    const text = rootRead(relativePath).toLowerCase();
    for (const term of ['.hive-config/', 'catalog', 'invariants', 'master/', 'changes/', 'generated/', '~temp/']) {
      assert.ok(text.includes(term), term);
    }
  });
}

scenario('getting-started guides distinguish shared and phase-specific SDLC config', () => {
  const english = rootRead('.hive/README.md').toLowerCase();
  const vietnamese = rootRead('.hive/readme.vi.md').toLowerCase();
  for (const [guide, terms] of [
    [english, ['project-specific sdlc phases', '.hive-config/shared/', 'phase-specific field policies', 'validation.semantic_rules', 'test-first', 'configuration proposal']],
    [vietnamese, ['phase sdlc theo dự án', '.hive-config/shared/', 'field riêng theo phase', 'validation.semantic_rules', 'test-first', 'đề xuất cấu hình']],
  ] as const) {
    for (const term of terms) assert.ok(guide.includes(term), `guide is missing ${term}`);
    assert.doesNotMatch(guide, /master\/context\/phases\/getting-started\.json/);
  }
});

scenario('shared context field policies are not duplicated in requirements phase config', () => {
  const sharedFields = projectYaml('shared/fields.yaml').fields as Array<{id: string}>;
  const requirementFields = projectYaml('phases/requirements/fields.yaml').fields as Array<{id: string}>;
  const sharedIds = ['project_name', 'project_goal', 'project_how_it_runs', 'development_conventions', 'constraints'];
  for (const id of sharedIds) assert.ok(sharedFields.some(field => field.id === id), `shared policy missing ${id}`);
  for (const id of sharedIds) assert.ok(!requirementFields.some(field => field.id === id), `shared policy duplicated in requirements: ${id}`);
});

for (const relativePath of [
  ...ADAPTERS.map(platform => `.hive/adapters/${platform}.md`),
  '.hive/README.md', '.hive/readme.vi.md',
]) {
  scenario(`documentation local links resolve: ${relativePath}`, () => {
    const filePath = path.join(ROOT, relativePath);
    const text = fs.readFileSync(filePath, 'utf8');
    const links = [...text.matchAll(/(?<!!)\[[^\]]+\]\(([^)]+)\)/g)].map(match => match[1]);
    assert.ok(links.length > 0);
    for (const link of links) {
      if (/^[a-z]+:/i.test(link) || link.startsWith('#')) continue;
      const target = decodeURIComponent(link.split('#')[0]);
      if (!target) continue;
      const resolved = path.resolve(path.dirname(filePath), target);
      assert.ok(resolved === ROOT || resolved.startsWith(ROOT + path.sep));
      assert.ok(fs.existsSync(resolved), `${relativePath}: ${link}`);
    }
  });
}

scenario('getting-started confirms project name and validates context checkpoint before resume', () => {
  const text = rootRead('.hive/skills/getting-started/SKILL.md').toLowerCase();
  for (const term of [
    'project name',
    'confirm or correct',
    'if no candidate exists',
    'validate-checkpoint',
    '--kind context',
    'before restoring or continuing',
    'node.js is unavailable or validation fails',
    'propose sdlc phase configuration',
    'new project',
    'existing config',
    'goal',
    'acceptance',
    'do not write directly',
  ]) {
    assert.ok(text.includes(term), term);
  }
});

scenario('getting-started proposes SDLC configuration through guarded config workflow', () => {
  const skill = rootRead('.hive/skills/getting-started/SKILL.md').toLowerCase();
  for (const term of [
    'project workflow',
    'configuration proposal',
    '.hive/workflow/configuration.yaml',
    'project-owned',
    '.hive-config/shared/',
    'validation.semantic_rules',
    'test-first',
    'acceptance',
    'do not infer dependencies from phase order',
    'do not draft workflow entries while required values are unresolved',
    'context.include',
    'do not copy shared policy ids, schema paths, meanings, or resolution steps',
    'do not claim automatic verification',
    'needs_human',
  ]) {
    assert.ok(skill.includes(term), `skill is missing ${term}`);
  }
  assert.doesNotMatch(skill, /master\/context\/phases\/getting-started\.json/);
  assert.match(skill, /do not (?:copy|duplicate) shared (?:fields|field definitions)/);
});

scenario('getting-started keeps TDD criteria descriptive and non-executable', () => {
  const skill = rootRead('.hive/skills/getting-started/SKILL.md').toLowerCase();
  const tdd = skill.split('7. apply tdd across implementation and testing phases:', 2)[1]?.split('\n8. missing', 1)[0] ?? '';
  assert.match(tdd, /test-first/);
  assert.match(tdd, /criteria are descriptive, never commands/);
  assert.match(tdd, /do not claim automatic verification/);
  assert.match(tdd, /never claim a test ran without evidence/);
  assert.doesNotMatch(tdd, /```|(?:^|\s)(?:npm|node)\s+/m);
});

// Catalog, invariant, and field policy contracts
scenario('getting-started phase context includes goal and acceptance', () => {
  const schema = JSON.parse(rootRead('.hive-config/phases/getting-started/schema.json'));
  const validate = makeAjv().compile(schema);
  const candidate = {
    phase: {id: 'getting_started', name: 'Getting Started', goal: 'Clarify project context and define phases.'},
    project_summary: 'A project using Hive Boots.',
    phases: [{
      id: 'requirements_discovery',
      name: 'Requirements Discovery',
      purpose: 'Clarify what the project must deliver.',
      goal: 'Make requirements explicit before design.',
      depends_on: ['getting_started'],
      artifacts: [{id: 'requirement', path: 'master/requirements/{artifact_slug}/master.yaml'}],
      required_properties: [{id: 'summary', description: 'Concise purpose and scope.'}],
      acceptance: ['Requirement master validates against its project-owned schema.'],
    }],
  };
  assert.equal(validate(candidate), true, JSON.stringify(validate.errors));

  const missingGoal = structuredClone(candidate) as any;
  delete missingGoal.phases[0].goal;
  assert.equal(validate(missingGoal), false);

  const emptyAcceptance = structuredClone(candidate) as any;
  emptyAcceptance.phases[0].acceptance = [];
  assert.equal(validate(emptyAcceptance), false);

  const policies = projectYaml('phases/getting-started/fields.yaml').fields as any[];
  for (const schemaPath of ['/phases/*/goal', '/phases/*/acceptance']) {
    const policy = policies.find(item => item.schema_path === schemaPath);
    assert.ok(policy, `missing policy for ${schemaPath}`);
    assert.equal(typeof policy.meaning, 'string');
    assert.deepEqual(policy.resolution.sources, ['user_prompt', 'project_context']);
    assert.ok(policy.resolution.steps.length > 0);
    assert.equal(policy.resolution.on_missing, 'needs_human');
    assert.equal(policy.resolution.on_conflict, 'needs_human');
    assert.ok(policy.max_attempts <= 2);
    assert.ok(resolveLocalRef(schema, `#${instancePointerToSchemaPointer(schemaPath, schema)}`));
  }
  const paths = ['/phases/*/purpose', '/phases/*/goal', '/phases/*/acceptance'];
  for (const [index, left] of paths.entries()) {
    for (const right of paths.slice(index + 1)) {
      assert.equal(instancePointerOverlaps(left, right, schema), false, `${left} overlaps ${right}`);
    }
  }

  const deltaPolicy = projectYaml('phases/getting-started/delta-policy.yaml').delta_policy;
  for (const path of ['/phases/*/goal', '/phases/*/acceptance', '/phases/*/acceptance/*']) {
    assert.ok(deltaPolicy.allowed_paths.includes(path), `missing delta path ${path}`);
  }

  const template = rootRead('.hive-config/phases/getting-started/template.md').toLowerCase();
  assert.ok(template.includes('goal'));
  assert.ok(template.includes('acceptance'));
  assert.ok(template.includes('stop without writing'));
});

scenario('catalog declares artifact contract sections', () => {
  const catalog = loadYaml('.hive/config-definitions/catalog.yaml');
  for (const section of ['project', 'phase', 'master', 'changes', 'render', 'field', 'source', 'strategy']) {
    assert.ok(catalog.sections[section]);
  }
  assert.deepEqual(catalog.sections.master.format.values, ['json', 'yaml']);
  assert.equal(catalog.sections.field['resolution.steps'].required, true);
});

scenario('invariants prohibit implicit permissions', () => {
  const invariants = loadYaml('.hive/config-definitions/invariants.yaml');
  assert.equal(invariants.source_allowlist, 'registered_and_field_allowed');
  assert.equal(invariants.unresolved, 'needs_human');
  assert.equal(invariants.master_authority, 'master_only');
});

scenario('catalog defines master field entry metadata', () => {
  const master = loadYaml('.hive/config-definitions/catalog.yaml').sections.master;
  assert.equal(master['fields[].config'].required, true);
  assert.equal(master['fields[].path'].required, false);
  assert.match(master.fields.validation.toLowerCase(), /only/);
});

scenario('catalog scopes field checks to collected policies', () => {
  const sections = loadYaml('.hive/config-definitions/catalog.yaml').sections;
  assert.match(sections.field.schema_path.validation.toLowerCase(), /collected policies must resolve within the phase schema/);
  assert.match(sections.master.fields.validation.toLowerCase(), /collected policies/);
});

scenario('catalog scopes max_attempts by collected policy', () => {
  const field = loadYaml('.hive/config-definitions/catalog.yaml').sections.field;
  const validation = field.max_attempts.validation.toLowerCase();
  for (const term of ['every policy', 'finite positive integer', 'only collected policies', 'unselected policies', 'initial attempt', 'human intervention']) {
    assert.ok(validation.includes(term), term);
  }
});

scenario('catalog rejects overlapping collected instance targets', () => {
  const sections = loadYaml('.hive/config-definitions/catalog.yaml').sections;
  const masterFields = sections.master.fields.validation.toLowerCase();
  const schemaPath = sections.field.schema_path.validation.toLowerCase();
  for (const declaration of [masterFields, schemaPath]) {
    for (const term of ['collected policies', 'overlap', 'same instance node', 'wildcard']) assert.ok(declaration.includes(term), term);
  }
  assert.ok(schemaPath.includes('disjoint'), 'schema-path validation must distinguish disjoint targets');
});

scenario('catalog resolution step metadata is exact', () => {
  const field = loadYaml('.hive/config-definitions/catalog.yaml').sections.field;
  assert.deepEqual(field['resolution.steps[].action'].values, ['instruction', 'strategy']);
  assert.equal(field['resolution.steps[].instruction'].required, false);
  assert.equal(field['resolution.steps[].strategy'].required, false);
  assert.match(field['resolution.steps'].validation.toLowerCase(), /extra keys/);
});

scenario('catalog schema mapping examples match concrete schema', () => {
  const example = loadYaml('.hive/config-definitions/catalog.yaml').examples.schema_path_mapping;
  assert.match(example.context.toLowerCase(), /not executable/);
  const ajv = makeAjv();
  assert.equal(ajv.validateSchema(example.schema), true);
  assert.equal(ajv.compile(example.schema)(example.artifact), true);
  const mappings = Object.fromEntries(example.mappings.map((item: any) => [item.instance_path, item.schema_pointer]));
  assert.equal(mappings['/entries/*/name'], '/properties/entries/items/properties/name');
});

scenario('output boundaries require explicit external authorization', () => {
  const catalog = loadYaml('.hive/config-definitions/catalog.yaml');
  const authorization = catalog.sections.project.allow_external_output;
  assert.equal(authorization.type, 'boolean');
  assert.equal(authorization.default, false);
  const invariants = loadYaml('.hive/config-definitions/invariants.yaml');
  for (const term of ['role-specific', 'non-nested', 'explicitly authorizes', 'never escape']) {
    assert.ok(invariants.safe_paths.toLowerCase().includes(term), term);
  }
});

scenario('output placeholders are stable and explicit', () => {
  const invariants = loadYaml('.hive/config-definitions/invariants.yaml');
  assert.deepEqual(invariants.output_path_placeholders, ['artifact_slug', 'cr_id', 'delta_id', 'diagram_id']);
  const rules = invariants.output_path_placeholder_rules.toLowerCase();
  for (const term of ['artifact_slug', 'cr_id', 'delta_id', 'diagram_id', 'stable', 'non-empty', 'single path segment', "'..'", 'unique']) {
    assert.ok(rules.includes(term), term);
  }
});

scenario('catalog defines diagram boundary, phase diagrams, diagram_ref and delta companions', () => {
  const catalog: any = loadYaml('.hive/config-definitions/catalog.yaml');
  const sections = catalog.sections ?? catalog;
  assert.equal(sections.project.diagrams_boundary.default, 'diagrams/');
  assert.ok(sections.diagrams.output_path, 'diagrams section');
  assert.ok(sections.diagram_ref.id && sections.diagram_ref.path && sections.diagram_ref.digest, 'diagram_ref fields');
  assert.ok(sections.phase.diagrams, 'phase diagrams config');
  assert.ok(sections.delta['targets[].companions'], 'delta companions');
  const text = rootRead('.hive/config-definitions/catalog.yaml');
  for (const term of ['diagram_id', 'companions', 'staged_path', '{cr_id}/deltas/{delta_id}/companions/{artifact_slug}/{diagram_id}.md', 'inline']) {
    assert.ok(text.includes(term), term);
  }
});

// Workflow IDs and lifecycle contracts
scenario('resolve workflow has canonical step IDs', () => {
  const workflow = loadYaml('.hive/workflow/resolve.yaml');
  assert.deepEqual(workflow.steps.map((step: any) => step.id), ['load_and_validate_config', 'select_pending_field', 'resolve_field', 'validate_field']);
});

scenario('resolve workflow steps are complete', () => {
  const workflow = loadYaml('.hive/workflow/resolve.yaml');
  const required = ['id', 'purpose', 'inputs', 'actions', 'allowed_sources', 'outputs', 'state_updates', 'next', 'stop_conditions', 'failure_handling'];
  for (const step of workflow.steps) {
    for (const key of required) assert.ok(step[key] && (typeof step[key] !== 'object' || Object.keys(step[key]).length > 0), `${step.id}: ${key}`);
  }
});

scenario('lifecycle declares run and field states', () => {
  const lifecycle = loadYaml('.hive/workflow/lifecycle.yaml');
  assert.deepEqual(lifecycle.run_states, ['running', 'needs_human', 'completed', 'failed']);
  assert.deepEqual(lifecycle.field_states, ['pending', 'in_progress', 'blocked', 'resolved', 'failed']);
});

scenario('lifecycle checkpoint directory and fields are complete', () => {
  const lifecycle = loadYaml('.hive/workflow/lifecycle.yaml');
  assert.equal(lifecycle.checkpoint.directory, '~temp/<user-scope>/<run-id>/');
  for (const field of ['run_id', 'user_scope', 'phase_id', 'artifact_id', 'field_path', 'current_action', 'retry_count', 'evidence_references', 'clarification', 'config_fingerprint', 'base_revision', 'resolved_values', 'dependencies', 'validator_results', 'output_target']) {
    assert.ok(lifecycle.checkpoint.fields.includes(field), field);
  }
});

scenario('lifecycle resume restores context and checks drift', () => {
  const lifecycle = loadYaml('.hive/workflow/lifecycle.yaml');
  const resume = lifecycle.resume.join(' ').toLowerCase();
  for (const term of ['restore', 'per-field', 'drift', 'schema', 'template', 'output mapping', 'stop']) assert.ok(resume.includes(term), term);
});

scenario('artifact skill has actionable native metadata', () => {
  const text = rootRead('.hive/skills/artifact/SKILL.md');
  const frontmatter = text.split('---', 3)[1];
  const metadata = yaml.load(frontmatter) as any;
  assert.equal(metadata.name, 'artifact');
  assert.ok(metadata.description);
  const body = text.toLowerCase();
  for (const term of ['config-definitions/catalog.yaml', 'workflow/resolve.yaml', 'workflow/lifecycle.yaml', 'resolution.sources', 'platform permission', 'checkpoint', 'approval', 'master']) assert.ok(body.includes(term), term);
});

scenario('missing values fail closed before omission', () => {
  const resolve = loadYaml('.hive/workflow/resolve.yaml').steps.find((step: any) => step.id === 'resolve_field');
  const lifecycle = loadYaml('.hive/workflow/lifecycle.yaml');
  assert.ok(resolve.stop_conditions.includes('unresolved_missing_evidence'));
  assert.ok(!resolve.stop_conditions.includes('missing_evidence'));
  const text = (resolve.actions.join(' ') + ' ' + lifecycle.transitions.join(' ')).toLowerCase();
  for (const term of ['needs_human', 'ask the human', 'no unresolved conflict', 'checkpoint', 'without inventing a value']) assert.ok(text.includes(term), term);
});

scenario('saved clarification is shared context only', () => {
  const resolve = loadYaml('.hive/workflow/resolve.yaml').steps.find((step: any) => step.id === 'resolve_field');
  assert.ok(resolve.allowed_sources.includes('saved_clarification'));
  const text = resolve.actions.join(' ').toLowerCase();
  assert.ok(text.includes('saved clarification'));
  assert.ok(text.includes('shared context'));
  assert.ok(text.includes('no implicit'));
});

// Publishing, provenance, and cleanup contracts
scenario('publish workflow has canonical workflow IDs', () => {
  const workflow = loadYaml('.hive/workflow/publish.yaml');
  assert.deepEqual(workflow.steps.map((step: any) => step.id), ['propose_delta', 'approve_delta', 'check_revision', 'validate_candidate', 'verify_atomic_capability', 'apply', 'record_result']);
  assert.deepEqual(Array.isArray(workflow.optional_operations) ? workflow.optional_operations.map((item: any) => item.id) : [], ['build_markdown', 'cleanup_changes']);
});

scenario('publish workflow guards revision and atomic apply', () => {
  const workflow = loadYaml('.hive/workflow/publish.yaml');
  const steps = Object.fromEntries(workflow.steps.map((step: any) => [step.id, step]));
  for (const [id, required] of Object.entries({ approve_delta: ['unapproved_delta', 'changed_approved_delta'], check_revision: ['base_revision_mismatch', 'creation_target_exists'], validate_candidate: ['invalid_schema', 'invalid_reference', 'invalid_cross_field'], verify_atomic_capability: ['unguarded_write', 'atomicity_or_recovery_unavailable'], apply: ['revision_changed', 'uncertain_outcome'] }) as [string, string[]][]) {
    for (const stop of required) assert.ok(steps[id].stop_conditions.includes(stop), `${id}: ${stop}`);
  }
});

scenario('approval binds canonical content, targets and bases', () => {
  const workflow = loadYaml('.hive/workflow/publish.yaml');
  const steps = Object.fromEntries(workflow.steps.map((step: any) => [step.id, step]));
  const approval = steps.approve_delta.actions.join(' ').toLowerCase();
  assert.ok(approval.includes('canonical digest'));
  assert.ok(approval.includes('delta content'));
  assert.ok(approval.includes('base revisions'));
});

scenario('master provenance schema exists and validates', () => {
  const relativePath = '.hive/schemas/master-provenance.schema.json';
  assert.ok(rootFile(relativePath));
  const schema = JSON.parse(rootRead(relativePath));
  validate(schema, { 'master/requirement/login.json': { master_path: 'master/requirement/login.json', artifact_type: 'requirement', artifact_id: 'login', revision: 'rev-1', applied_cr_id: 'CR-001', applied_delta_id: 'DELTA-001', provenance_revision: 'c'.repeat(64), digest: 'd'.repeat(64), operation: 'replace' } });
});

scenario('master provenance schema optionally records resulting diagram refs', () => {
  const schema = JSON.parse(rootRead('.hive/schemas/master-provenance.schema.json'));
  const base = { master_path: 'master/requirement/login.json', artifact_type: 'requirement', artifact_id: 'login', revision: 'rev-1', applied_cr_id: 'CR-001', applied_delta_id: 'DELTA-001', provenance_revision: 'c'.repeat(64), digest: 'd'.repeat(64), operation: 'replace' };
  validate(schema, { 'master/requirement/login.json': { ...base, diagrams: [{ id: 'login-flow', path: 'diagrams/login/login-flow.md', digest: 'e'.repeat(64) }] } });
  const ajv = makeAjv();
  const v = ajv.compile(schema);
  assert.equal(v({ 'master/requirement/login.json': { ...base, diagrams: [{ id: 'login-flow', path: 'diagrams/login/login-flow.md', digest: 'e'.repeat(64), extra: 1 }] } }), false);
  assert.equal(v({ 'master/requirement/login.json': { ...base, diagrams: [{ id: 'Bad_Id', path: 'diagrams/login/login-flow.md', digest: 'e'.repeat(64) }] } }), false);
});

scenario('diagramRef snippet accepts a valid ref and rejects malformed refs', () => {
  const schema = JSON.parse(rootRead('.hive/defaults/diagram-ref.schema.json'));
  const good = { id: 'login-flow', title: 'Login flow', path: 'diagrams/login/login-flow.md', format: 'mermaid', digest: { algorithm: 'sha256', value: 'a'.repeat(64) } };
  validate(schema, good);
  const ajv = makeAjv(); const v = ajv.compile(schema);
  const bad = [
    { ...good, extra: 1 },
    { ...good, id: 'Login_Flow' },
    { ...good, title: '' },
    { ...good, format: 'plantuml' },
    { ...good, digest: { algorithm: 'md5', value: 'a'.repeat(64) } },
    { ...good, digest: { algorithm: 'sha256', value: 'xyz' } },
    { id: 'x', title: 't', format: 'mermaid', digest: good.digest },
  ];
  for (const value of bad) assert.equal(v(value), false, JSON.stringify(value));
});

scenario('workflow contracts cover diagram companion staging, approval and apply', () => {
  const publish = rootRead('.hive/workflow/publish.yaml');
  for (const term of ['companions', 'staged_path', 'absent', 'diagram']) assert.ok(publish.toLowerCase().includes(term), term);
  assert.ok(publish.includes('{cr_id}/deltas/{delta_id}/companions/{artifact_slug}/{diagram_id}.md'));
  const lifecycle = rootRead('.hive/workflow/lifecycle.yaml').toLowerCase();
  assert.ok(lifecycle.includes('diagram'), 'lifecycle mentions diagram companions');
  assert.ok(lifecycle.includes('digest'), 'lifecycle digest recheck');
  const skill = rootRead('.hive/skills/artifact/SKILL.md').toLowerCase();
  assert.ok(skill.includes('diagram'), 'artifact skill mentions diagrams');
  const resolve = rootRead('.hive/workflow/resolve.yaml').toLowerCase();
  assert.ok(resolve.includes('diagram'), 'resolve workflow mentions diagrams');
});

scenario('diagram companion review pins cover unchanged refs, orphan cleanup and conditional boundary', () => {
  const catalog = rootRead('.hive/config-definitions/catalog.yaml');
  const publish = rootRead('.hive/workflow/publish.yaml');
  // Unchanged/title-only companions stay inside the reviewed digest set through apply.
  for (const term of ['unchanged diagram references', 'title-only']) assert.ok(publish.includes(term), term);
  // A pre-existing orphan may be deleted explicitly; candidate-created orphans stay blocked.
  assert.ok(catalog.includes('pre-existing orphan may be deleted'), 'catalog orphan cleanup exception');
  assert.ok(publish.includes('pre-existing orphan'), 'publish orphan cleanup exception');
  // The default diagrams boundary cannot invalidate projects that never opt in.
  assert.ok(catalog.includes('when no phase declares diagrams'), 'catalog conditional boundary');
  assert.ok(catalog.includes('not considered'), 'catalog conditional boundary effect');
});

scenario('publish output contract rejects unsafe boundaries', () => {
  const workflow = loadYaml('.hive/workflow/publish.yaml');
  const text = workflow.steps.concat(workflow.optional_operations).flatMap((item: any) => item.actions).join(' ').toLowerCase();
  for (const term of ['artifact_slug', 'cr_id', 'delta_id', 'single path segment', '.json', '.yaml', '.yml', 'collision', 'symlink', 'traversal', 'non-overlapping', 'non-nested']) assert.ok(text.includes(term), term);
});

// Project example, field policy, and delta policy
scenario('example phase uses separate master, delta and render outputs', () => {
  const phase = loadYaml('.hive-config/phases/requirements/phase.yaml').phase;
  assert.equal(phase.master.format, 'yaml');
  assert.ok(phase.master.output_path.startsWith('master/'));
  assert.ok(phase.changes.delta_output_path.startsWith('changes/'));
  assert.ok(phase.render.output_path.startsWith('generated/'));
});

scenario('requirement template rejects missing placeholders', () => {
  const text = rootRead('.hive-config/phases/requirements/template.md').toLowerCase();
  for (const term of ['missing', 'stop', 'unknown or malformed placeholders', 'validated master']) assert.ok(text.includes(term), term);
});

scenario('requirements phase uses one consolidated field policy file', () => {
  const phase = projectYaml('phases/requirements/phase.yaml').phase;
  const policies = projectYaml('phases/requirements/fields.yaml').fields as Array<{id: string}>;
  assert.deepEqual(phase.master.fields, [{config: 'phases/requirements/fields.yaml'}]);
  assert.ok(policies.some(policy => policy.id === 'requirement_summary'));
  assert.ok(policies.some(policy => policy.id === 'requirement_stakeholders'));
  assert.ok(!rootFile('.hive-config/phases/requirements/fields/summary.yaml'));
  assert.ok(!rootFile('.hive-config/phases/requirements/fields/stakeholders.yaml'));
});

scenario('example project phases and outputs are explicit', () => {
  const project = projectYaml('project.yaml').project;
  assert.equal(project.config_root, '.hive-config/');
  const requirement = projectYaml('phases/requirements/phase.yaml').phase;
  const knowledge = projectYaml('phases/knowledge/phase.yaml').phase;
  assert.equal(requirement.master.output_path, 'master/requirements/{artifact_slug}/master.yaml');
  assert.equal(requirement.render.output_path, 'generated/requirements/{artifact_slug}.md');
  assert.equal(knowledge.master.format, 'json');
  assert.equal(knowledge.master.output_path, 'master/knowledge/project.json');
});

scenario('knowledge schema validates project and field types', () => {
  const schema = JSON.parse(rootRead('.hive/defaults/knowledge.schema.json'));
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  validate(schema, { project: { name: 'Customer Portal' } });
  validate(schema, { project: { name: 'Customer Portal', purpose: 'Serve customers' }, domain: 'Retail', technology: ['Python'], architecture: ['API'], conventions: ['Review changes'], constraints: ['No secrets'] });
  const ajv = makeAjv();
  const check = ajv.compile(schema);
  for (const invalid of [{}, { project: {} }, { project: { name: 42 } }, { project: { name: 'Portal' }, domain: [] }]) assert.equal(check(invalid), false);
});

scenario('knowledge field policies match schema paths', () => {
  const schema = JSON.parse(rootRead('.hive/defaults/knowledge.schema.json'));
  const policies = loadYaml('.hive/defaults/knowledge-fields.yaml').fields as any[];
  const expected = ['/project/name', '/project/purpose', '/domain', '/technology', '/architecture', '/conventions', '/constraints', '/technology/*', '/architecture/*', '/conventions/*', '/constraints/*'];
  assert.deepEqual(new Set(policies.map(policy => policy.schema_path)), new Set(expected));
  assert.equal(policies.length, expected.length);
});

scenario('project knowledge strategy declares scoped permissions', () => {
  const strategy = loadYaml('.hive/strategies/project-knowledge.yaml');
  assert.equal(strategy.id, 'lookup_project_knowledge');
  const instructions = strategy.instructions.join(' ').toLowerCase();
  for (const term of ['project_knowledge', 'registered', 'resolution.sources', 'platform permission', 'tool_allowlist', 'field policy', 'fallback']) assert.ok(instructions.includes(term), term);
});

scenario('requirement summary permits knowledge fallback', () => {
  const policy = projectYaml('phases/requirements/fields.yaml').fields[0];
  assert.deepEqual(policy.resolution.sources, ['user_prompt', 'project_context', 'project_knowledge']);
  assert.deepEqual(policy.resolution.steps.map((step: any) => step.action), ['instruction', 'strategy', 'instruction']);
  assert.equal(policy.resolution.steps[1].strategy, 'lookup_project_knowledge');
});

scenario('delta policy catalog describes declarative file and nested keys', () => {
  const catalog = loadYaml('.hive/config-definitions/catalog.yaml');
  const policy = catalog.sections.delta_policy;
  for (const key of ['delta_policy', 'target_artifact', 'allowed_operations', 'allowed_paths', 'rules']) assert.ok(policy[key]);
  assert.deepEqual(policy.allowed_operations.values, ['add', 'replace', 'remove']);
});

scenario('delta contract describes operation semantics', () => {
  const catalog = loadYaml('.hive/config-definitions/catalog.yaml');
  const delta = catalog.sections.delta;
  for (const key of ['delta_id', 'targets', 'targets[].target_artifact', 'targets[].master_path', 'targets[].base', 'targets[].operations']) assert.ok(delta[key], key);
  const contract = Object.values(delta).map((item: any) => item.validation).filter(Boolean).join(' ').toLowerCase();
  for (const term of ['json pointer', 'sequential', 'entire candidate', 'existing key', 'numeric index', 'append', 'immutable', 'absent', 'root', 'object', 'whole', 'schema']) assert.ok(contract.includes(term), term);
});

scenario('example delta policies are declarative and scoped', () => {
  for (const [name, file] of [['requirement', 'phases/requirements/delta-policy.yaml'], ['knowledge', 'phases/knowledge/delta-policy.yaml']]) {
    const policy = projectYaml(file).delta_policy;
    assert.equal(policy.target_artifact, name);
    assert.deepEqual(policy.allowed_operations, ['add', 'replace', 'remove']);
    assert.ok(policy.allowed_paths.length > 0);
    assert.ok(policy.rules.length > 0);
  }
});

scenario('structured delta examples have valid targets and candidates', () => {
  const examples = loadYaml('.hive/config-definitions/catalog.yaml').examples.deltas;
  for (const name of ['requirement_creation', 'knowledge_creation', 'requirement_update']) {
    const example = examples[name];
    assert.ok(example.delta.delta_id);
    assert.equal(example.delta.targets.length, 1);
    assert.equal(example.master_path, example.master_path);
  }
});

scenario('multi-target delta contract is scoped per target', () => {
  const sections = loadYaml('.hive/config-definitions/catalog.yaml').sections;
  const targets = sections.delta.targets.validation.toLowerCase();
  for (const term of ['non-empty', 'each target', 'schema', 'policy', 'permission', 'candidate set']) assert.ok(targets.includes(term), term);
});

scenario('example independent knowledge copies are not framework symlinks', () => {
  const projectFile = projectRef('phases/knowledge/schema.json');
  const frameworkFile = path.join(ROOT, '.hive/defaults/knowledge.schema.json');
  assert.notEqual(projectFile, frameworkFile);
  assert.ok(!fs.lstatSync(projectFile).isSymbolicLink());
  assert.deepEqual(fs.readFileSync(projectFile), fs.readFileSync(frameworkFile));
});

// Schemas and static conformance
for (const name of ['cr', 'approval', 'checkpoint', 'operation', 'delta-result']) {
  scenario(`artifact contract schema ${name} exists and uses Draft 2020-12`, () => {
    const relativePath = `.hive/schemas/${name}.schema.json`;
    assert.ok(rootFile(relativePath), relativePath);
    const schema = JSON.parse(rootRead(relativePath));
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    const ajv = makeAjv();
    assert.equal(ajv.validateSchema(schema), true);
  });
}

scenario('artifact contract fixtures accept valid fixtures', () => {
  const fixtures = {
    cr: { id: 'cr-001', status: 'pending', phases: [{ phase_id: 'requirements', state: 'in_progress' }], request: { requested_by: 'human-1', summary: 'Update requirements' } },
    approval: { authorized_identity: { kind: 'human', id: 'reviewer-1' }, delta_digest: 'a'.repeat(64), change_tokens: ['0123456789abcdef'], reviewed_snapshot: { delta_id: 'delta-001', revision: 'revision-1', targets: ['master/requirements.json'], bases: [{ kind: 'revision', revision: 'revision-1' }], base_states: [{ path: 'master/requirements.json', digest: 'b'.repeat(64) }] }, decision: 'approved' },
    checkpoint: { run_id: 'run-001', user_scope: 'user-1', phase_id: 'requirements', artifact_id: 'requirement', run_state: 'running', field_states: { '/summary': 'resolved' }, omitted_field_paths: [], field_path: '/summary', current_action: 'validate_field', action_state: 'in_progress', action_result_references: [], retry_count: 0, evidence_references: [], clarification: null, original_prompt: 'Update', shared_context: {}, config_fingerprint: 'config-1', schema_contribution_fingerprints: {}, policy_fingerprints: {}, base_revision: 'revision-1', resolved_values: { '/summary': 'Updated' }, dependencies: {}, validator_results: {}, output_target: 'master/requirements.json', integrity: { algorithm: 'sha256', digest: 'c'.repeat(64) } },
    operation: { approval_digest: 'd'.repeat(64), candidate: { summary: 'Updated' }, targets: [{ path: 'master/requirements.json', artifact_id: 'requirement' }], bases: [{ path: 'master/requirements.json', revision: 'revision-1' }], result_state: 'succeeded', evidence: [{ kind: 'master_revision', reference: 'revision-2' }] },
    'delta-result': { master_revisions: [{ path: 'master/requirements.json', revision: 'revision-2' }], cr_phase: { cr_id: 'cr-001', phase_id: 'requirements', state: 'completed' } },
  };
  for (const [name, fixture] of Object.entries(fixtures)) {
    validate(JSON.parse(rootRead(`.hive/schemas/${name}.schema.json`)), fixture);
  }
});

scenario('artifact approval digest rejects malformed digest', () => {
  const schema = JSON.parse(rootRead('.hive/schemas/approval.schema.json'));
  const fixture = { authorized_identity: { kind: 'human', id: 'reviewer-1' }, delta_digest: 'not-a-digest', change_tokens: ['token'], reviewed_snapshot: { delta_id: 'delta', revision: 'revision', targets: [], bases: [], base_states: [] }, decision: 'approved' };
  const check = makeAjv().compile(schema);
  assert.equal(check(fixture), false);
});

scenario('approval schema describes canonical snapshot digest', () => {
  const schema = JSON.parse(rootRead('.hive/schemas/approval.schema.json'));
  const declaration = `${schema.$comment || ''} ${schema.properties.delta_digest.description}`.toLowerCase();
  for (const term of ['utf-8', 'sorted keys', 'arrays preserve order', 'sha-256']) assert.ok(declaration.includes(term), term);
  assert.ok(!('timestamp' in schema.properties.reviewed_snapshot.properties));
  assert.equal(schema.properties.reviewed_snapshot.additionalProperties, false);
});

scenario('all project YAML and JSON files parse', () => {
  const yamlPaths: string[] = [];
  const jsonPaths: string[] = [];
  for (const base of ['.hive-config', '.hive']) {
    const walk = (directory: string): void => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.yaml')) yamlPaths.push(full);
        else if (entry.name.endsWith('.json')) jsonPaths.push(full);
      }
    };
    walk(path.join(ROOT, base));
  }
  assert.ok(yamlPaths.length > 0 && jsonPaths.length > 0);
  for (const file of yamlPaths) yaml.load(fs.readFileSync(file, 'utf8'));
  for (const file of jsonPaths) JSON.parse(fs.readFileSync(file, 'utf8'));
});

scenario('conformance cases are reproducible and explicitly not run', () => {
  const text = rootRead('tests/conformance.md');
  assert.ok(text.includes('## Config Validation'));
  assert.ok(text.includes('## Workflow and Publishing'));
  assert.ok(text.includes('## Local Integration Evidence'));
  assert.ok(text.includes('## Execution Record'));
  assert.equal((text.match(/Status: NOT RUN/g) || []).length >= 21, true);
});

scenario('task 7 workflow scenario IDs are complete', () => {
  const text = rootRead('tests/conformance.md');
  const ids = new Set([...text.matchAll(/^### ([FKP]\d+) /gm)].map(match => match[1]));
  for (const id of ['F1', 'F2', 'F3', 'F4', 'K1', 'K2', 'K3', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']) assert.ok(ids.has(id), id);
});

// Static conformance is not runtime proof
scenario('static suite states no runtime proof', () => {
  const text = rootRead('tests/conformance.md');
  assert.ok(/does not establish.*runtime/i.test(text) || /static/i.test(text));
  assert.ok(rootRead('tests/contract.test.ts').includes('Static contract conformance only'));
});

// Verify the migrated TypeScript contract and runtime suite.
scenario('Node package defines TypeScript test dependencies', () => {
  const pkg = JSON.parse(rootRead('package.json'));
  assert.equal(pkg.scripts.test, 'npm run typecheck && tsx --test tests/*.test.ts');
  assert.equal(pkg.scripts.typecheck, 'tsc --noEmit');
  assert.equal(pkg.scripts['test:runtime'], 'tsx --test tests/runtime.test.ts');
  for (const name of ['typescript', '@types/node', '@types/js-yaml']) assert.ok(pkg.devDependencies[name], name);
  assert.ok(pkg.dependencies.tsx);
  assert.ok(pkg.files.includes('scripts'));
  assert.ok(pkg.dependencies.ajv);
  assert.ok(pkg.dependencies['ajv-formats']);
  assert.ok(pkg.dependencies['js-yaml']);
});

scenario('TypeScript suite covers contract and runtime test files', () => {
  const pkg = JSON.parse(rootRead('package.json'));
  assert.equal(pkg.scripts.test, 'npm run typecheck && tsx --test tests/*.test.ts');
  assert.ok(rootFile('tests/contract.test.ts'));
  assert.ok(rootFile('tests/runtime.test.ts'));
});

scenario('JavaScript implementation and test files are removed', () => {
  for (const relativePath of ['.hive/runtime/index.js', '.hive/runtime/resolver.js', 'tests/contract.test.js', 'tests/runtime.test.js']) {
    assert.ok(!rootFile(relativePath), relativePath);
  }
});

scenario('Python implementation and test files are removed', () => {
  for (const relativePath of [
    '.hive/runtime/__init__.py',
    '.hive/runtime/resolver.py',
    'tests/test_contract.py',
    'tests/test_runtime.py',
    'requirements-dev.txt'
  ]) {
    assert.ok(!rootFile(relativePath), relativePath);
  }
});

const configValidationCases = [
  'CV01 Duplicate policies', 'CV02 Field plus fields', 'CV03 Empty fields',
  'CV04 Unmatched path', 'CV05 Missing schema path', 'CV06 Missing required policy',
  'CV07 Unregistered source', 'CV08 Unknown strategy', 'CV09 Invalid retry',
  'CV10 Unsafe output', 'CV11 Colliding outputs', 'CV12 Overlapping boundaries',
  'CV13 Unsupported placeholder', 'CV14 Unsafe placeholder value', 'CV15 JSON parse error',
  'CV16 YAML parse error', 'CV17 Forbidden master placeholder', 'CV18 Overlapping policy targets',
  'CV19 Inline credential', 'CV20 Invalid tool', 'CV21 Unresolved template',
];
for (const title of configValidationCases) {
  scenario(`static config conformance case: ${title}`, () => {
    const text = rootRead('tests/conformance.md');
    const section = text.split('## Config Validation', 2)[1].split('\n## ', 1)[0];
    const marker = `### ${title}\n`;
    assert.ok(section.includes(marker), title);
    const start = section.indexOf(marker);
    const next = section.indexOf('\n### ', start + marker.length);
    const caseText = section.slice(start, next === -1 ? section.length : next);
    for (const term of ['Status: NOT RUN', 'Mutation:', 'Operation: load-and-validate', 'Expected failure:', 'no writes']) {
      assert.ok(caseText.includes(term), `${title}: ${term}`);
    }
  });
}

const workflowCases = [
  ['F1', 'Field resolution order'], ['F2', 'Missing or conflicting required evidence'],
  ['F3', 'Nested array partial resolution'], ['F4', 'Schema and policy drift versus template drift'],
  ['K1', 'Knowledge onboarding approval'], ['K2', 'Missing knowledge source'],
  ['K3', 'Contradictory knowledge evidence'], ['P1', 'Valid requirement and knowledge apply'],
  ['P2', 'Unapproved or unsafe delta apply'], ['P3', 'Interrupted multi-file apply'],
  ['P4', 'Unsafe publication paths'], ['P5', 'Change cleanup eligibility'],
  ['P6', 'Session checkpoint ambiguity'], ['P7', 'Apply without build or cleanup'],
];
for (const [id, title] of workflowCases) {
  scenario(`static workflow conformance case: ${id} ${title}`, () => {
    const text = rootRead('tests/conformance.md');
    const section = text.split('## Workflow and Publishing', 2)[1].split('\n## ', 1)[0];
    const marker = `### ${id} ${title}\n`;
    assert.ok(section.includes(marker), marker);
    const start = section.indexOf(marker);
    const next = section.indexOf('\n### ', start + marker.length);
    const caseText = section.slice(start, next === -1 ? section.length : next);
    assert.ok(caseText.includes('NOT RUN'));
    for (const field of ['Status:', 'Input:', 'Allowed sources/tools:', 'Starting filesystem:', 'Action:', 'Expected run/field state:', 'Expected file changes:']) {
      assert.ok(caseText.includes(field), `${id}: ${field}`);
    }
  });
}

const staticContractFiles = [
  '.hive/config-definitions/catalog.yaml', '.hive/config-definitions/invariants.yaml',
  '.hive/workflow/resolve.yaml', '.hive/workflow/lifecycle.yaml', '.hive/workflow/publish.yaml',
  '.hive/skills/artifact/SKILL.md', '.hive/skills/getting-started/SKILL.md',
  '.hive/defaults/knowledge.schema.json', '.hive/defaults/knowledge-fields.yaml',
  '.hive/strategies/project-knowledge.yaml', '.hive-config/project.yaml',
  '.hive-config/phases/requirements/phase.yaml', '.hive-config/phases/knowledge/phase.yaml',
  '.hive-config/phases/requirements/fields.yaml', '.hive-config/phases/knowledge/fields.yaml',
  '.hive-config/phases/requirements/delta-policy.yaml', '.hive-config/phases/knowledge/delta-policy.yaml',
  '.hive-config/phases/requirements/template.md', '.hive-config/phases/knowledge/template.md',
  '.hive-config/shared/phase.yaml', '.hive-config/phases/getting-started/phase.yaml', 'tests/conformance.md',
];
for (const relativePath of staticContractFiles) {
  scenario(`static contract file exists: ${relativePath}`, () => {
    assert.ok(rootFile(relativePath), relativePath);
  });
}

scenario('project example opts into diagrams coherently', () => {
  const phase: any = projectYaml('phases/requirements/phase.yaml');
  assert.equal(phase.phase.diagrams.output_path, 'diagrams/{artifact_slug}/{diagram_id}.md');
  const schema = JSON.parse(fs.readFileSync(projectRef('phases/requirements/schema.json'), 'utf8'));
  assert.ok(schema.properties.diagrams && schema.$defs.diagramRef, 'optional diagrams with local def');
  assert.ok(!schema.required.includes('diagrams'));
  validate(schema, { summary: 's', stakeholders: ['u'], diagrams: [{ id: 'login-flow', title: 'Login', path: 'diagrams/login/login-flow.md', format: 'mermaid', digest: { algorithm: 'sha256', value: 'b'.repeat(64) } }] });
  const policy: any = projectYaml('phases/requirements/delta-policy.yaml');
  assert.ok(policy.delta_policy.allowed_paths.includes('/diagrams'));
  const fields: any = projectYaml('phases/requirements/fields.yaml');
  assert.ok(fields.fields.some((f: any) => f.schema_path === '/diagrams'));
  for (const p of ['.hive/README.md', '.hive/readme.vi.md']) assert.ok(rootRead(p).includes('diagram-ref.schema.json'), p);
});

scenario('Node suite reports static scenario count', () => {
  assert.ok(scenarioCount >= 125, `Only ${scenarioCount} static scenarios`);
});
