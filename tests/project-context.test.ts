import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import Ajv2020 from 'ajv/dist/2020';
import { instancePointerToSchemaPointer, instancePointerOverlaps, resolveLocalRef } from '../.hive/runtime/resolver';

const root = path.resolve('.hive');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const parse = (file: string) => yaml.load(read(file)) as Record<string, any>;
const schema = (file: string) => new Ajv2020({ strict: false }).compile(JSON.parse(read(file)));

const workflow = {
  phases: [
    { id: 'discover', depends_on: [], artifacts: [
      { id: 'one', artifact_config: 'artifacts/one.yaml', outputs: [{ path: 'master/one.json', schema: 'schema/one.json' }], quality_gates: [], acceptance: ['Reviewed'] },
      { id: 'two', artifact_config: 'artifacts/two.yaml', outputs: [{ path: 'master/two.md', criteria: ['Complete'] }], quality_gates: ['Evidence'], acceptance: ['Accepted'] },
    ], quality_gates: ['Coverage'], acceptance: ['Approved'] },
    { id: 'design', depends_on: ['discover'], artifacts: [], quality_gates: [], acceptance: ['Reviewed'] },
  ],
};

test('bootstrap references project-editable schema and allowed-source policies', () => {
  const manifest = parse('config-definitions/config.yaml');
  const validate = schema(manifest.workflow_schema);
  assert.equal(validate(workflow), true, JSON.stringify(validate.errors));
  const policies = parse(manifest.workflow_fields).fields as any[];
  assert.ok(policies.length > 5);
  const paths = policies.map(field => field.schema_path);
  assert.equal(new Set(paths).size, paths.length);
  const definition = JSON.parse(read(manifest.workflow_schema));
  for (const [index, left] of paths.entries()) {
    const pointer = instancePointerToSchemaPointer(left, definition);
    assert.ok(resolveLocalRef(definition, `#${pointer}`), `${left} maps to a real schema location`);
    for (const right of paths.slice(index + 1)) assert.equal(instancePointerOverlaps(left, right, definition), false, `${left} overlaps ${right}`);
  }
  for (const suffix of ['path', 'schema', 'criteria']) {
    assert.ok(paths.includes(`/phases/*/artifacts/*/outputs/*/${suffix}`));
  }
  for (const field of policies) {
    assert.ok(field.resolution.sources.every((s: string) => ['user_prompt', 'project_context'].includes(s)));
    assert.equal(field.resolution.on_missing, 'needs_human');
    assert.equal(field.resolution.on_conflict, 'needs_human');
  }
});

test('bootstrap guidance keeps shared fields separate from SDLC phase semantics', () => {
  const config = parse('config-definitions/config.yaml');
  const guidance = (config.bootstrap as string[]).join('\n').toLowerCase();
  for (const term of [
    'project-specific sdlc phases',
    'shared field policies',
    'phase-specific field semantics',
    'validation.semantic_rules',
    'test-first',
    'do not infer dependencies from phase order',
  ]) assert.ok(guidance.includes(term), term);
});

test('existing knowledge defaults map to real schema nodes and have no same-node overlaps', () => {
  const definition = JSON.parse(read('defaults/knowledge.schema.json'));
  const fields = parse('defaults/knowledge-fields.yaml').fields as { schema_path: string }[];
  for (const [index, field] of fields.entries()) {
    const pointer = instancePointerToSchemaPointer(field.schema_path, definition);
    assert.ok(resolveLocalRef(definition, `#${pointer}`));
    for (const other of fields.slice(index + 1)) {
      assert.equal(instancePointerOverlaps(field.schema_path, other.schema_path, definition), false);
    }
  }
});

test('workflow schema rejects incomplete, unknown and unusable output definitions', () => {
  const validate = schema('defaults/project-workflow.schema.json');
  for (const change of [
    (x: any) => { delete x.phases[0].id; },
    (x: any) => { x.phases[0].unexpected = true; },
    (x: any) => { x.phases[0].artifacts[1].outputs[0].criteria = [42]; },
    (x: any) => { delete x.phases[0].artifacts[1].outputs[0].criteria; },
  ]) {
    const candidate = structuredClone(workflow);
    change(candidate);
    assert.equal(validate(candidate), false);
  }
});

test('output with schema and criteria validates and maps concrete and wildcard field paths', () => {
  const definition = JSON.parse(read('defaults/project-workflow.schema.json'));
  const candidate = structuredClone(workflow);
  candidate.phases[0].artifacts[0].outputs[0] = { path: 'master/one.json', schema: 'schema/one.json', criteria: ['Complete'] };
  const validate = schema('defaults/project-workflow.schema.json');
  assert.equal(validate(candidate), true, JSON.stringify(validate.errors));
  for (const suffix of ['path', 'schema', 'criteria']) {
    assert.doesNotThrow(() => instancePointerToSchemaPointer(`/phases/0/artifacts/0/outputs/0/${suffix}`, definition, candidate));
    assert.doesNotThrow(() => instancePointerToSchemaPointer(`/phases/*/artifacts/*/outputs/*/${suffix}`, definition));
  }
});

test('proposal schema requires an approval digest and explicit target bases', () => {
  const validate = schema('schemas/config-proposal.schema.json');
  const proposal = {
    proposal_id: 'p1', targets: [{ path: 'workflow.yaml', base: { kind: 'absent' }, operations: [{ op: 'add', path: '/phases', value: [] }], proposed_content: '{"phases":[]}', proposed_content_digest: 'abc' }],
    snapshot_digest: 'abc', validation_dependencies: [{ path: 'schema.json', base: { kind: 'revision', revision: 'r1' }, recheck: { kind: 'revision', reference: 'schema-registry' } }], validation_results: ['passed'],
    state: 'approved', approval: { reviewer: 'human', authority: { basis: 'project-owner', evidence_reference: 'authority-record' }, snapshot_digest: 'abc', decision: 'approved', reviewed_at: '2026-01-01T00:00:00Z' },
  };
  assert.equal(validate(proposal), true, JSON.stringify(validate.errors));
  const missingRecheck = structuredClone(proposal) as any;
  delete missingRecheck.validation_dependencies[0].recheck;
  assert.equal(validate(missingRecheck), false);
  missingRecheck.validation_dependencies[0].recheck = { kind: 'command', reference: 'run-this' };
  assert.equal(validate(missingRecheck), false);
  const absent = structuredClone(proposal);
  absent.validation_dependencies[0] = { path: 'missing.json', base: { kind: 'absent' } as any, recheck: { kind: 'absence', reference: 'config-root' } };
  assert.equal(validate(absent), true, JSON.stringify(validate.errors));
  const missingAuthority = structuredClone(proposal) as any;
  delete missingAuthority.approval.authority;
  assert.equal(validate(missingAuthority), false);
  const invalid = structuredClone(proposal) as any;
  invalid.targets[0].base = { kind: 'revision' };
  assert.equal(validate(invalid), false);
  invalid.targets[0].base = { kind: 'revision', revision: 'r1' };
  delete invalid.approval.snapshot_digest;
  assert.equal(validate(invalid), false);
  delete invalid.approval;
  assert.equal(validate(invalid), false);
});

test('phase approval records require output, evidence and dependency snapshots', () => {
  const validate = schema('schemas/project-phase-approval.schema.json');
  const record = { phase_id: 'discover', snapshot_digest: 'abc', workflow_revision: 'r1', configuration: [{ path: 'workflow.yaml', revision: 'r1' }], outputs: [{ path: 'master/one.json', digest: 'd1' }], evidence: [{ reference: 'review', digest: 'd2' }], dependencies: [], validation_result: 'passed', check_results: [{ scope: 'artifact', subject: 'one', criterion: 'Reviewed', result: 'passed', evidence: ['review'] }], change_detection: { mode: 'tokens', tokens: [
    { kind: 'configuration', reference: 'workflow.yaml', token: 'c1', issuer: 'registry', verification_reference: 'config-registry' },
    { kind: 'output', reference: 'master/one.json', token: 'o1', issuer: 'registry', verification_reference: 'output-registry' },
    { kind: 'evidence', reference: 'review', token: 'e1', issuer: 'registry', verification_reference: 'evidence-registry' },
    { kind: 'dependency', reference: 'other-phase', token: 'p1', issuer: 'registry', verification_reference: 'phase-registry' },
  ] }, reviewer: 'human', authority: { basis: 'project-owner', evidence_reference: 'authority-record' }, decision: 'approved', reviewed_at: '2026-01-01T00:00:00Z' };
  assert.equal(validate(record), true, JSON.stringify(validate.errors));
  const noAuthority = structuredClone(record) as any;
  delete noAuthority.authority;
  assert.equal(validate(noAuthority), false);
  const guard = { ...record, change_detection: { mode: 'guard', guard: { reference: 'guard-1', provider: 'guard-service', verification_reference: 'guard-status' } } };
  assert.equal(validate(guard), true, JSON.stringify(validate.errors));
  const noDetection = structuredClone(record) as any;
  delete noDetection.change_detection;
  assert.equal(validate(noDetection), false);
  const emptyTokens = structuredClone(record) as any;
  emptyTokens.change_detection.tokens = [];
  assert.equal(validate(emptyTokens), false);
  const noToken = structuredClone(record) as any;
  delete noToken.change_detection.tokens[0].token;
  assert.equal(validate(noToken), false);
  const invalidGuard = structuredClone(guard) as any;
  delete invalidGuard.change_detection.guard.verification_reference;
  assert.equal(validate(invalidGuard), false);
  const incompatible = structuredClone(guard) as any;
  incompatible.change_detection.tokens = record.change_detection.tokens;
  assert.equal(validate(incompatible), false);
  const invalid = structuredClone(record) as any;
  delete invalid.evidence;
  assert.equal(validate(invalid), false);
  invalid.evidence = record.evidence;
  invalid.check_results[0].result = 'failed';
  assert.equal(validate(invalid), false);
});

test('phase workflow requires complete non-reusable tokens or a continuously verified guard', () => {
  const text = read('workflow/project-phases.yaml');
  assert.match(text, /complete coverage/i);
  assert.match(text, /changes later reverted/i);
  assert.match(text, /same guard covers all relevant writers and inputs continuously/i);
  assert.match(text, /never reuse a guard-only approval after its guard ends/i);
});

test('separate workflows describe fail-closed approval, recovery and invalidation', () => {
  const config = read('workflow/configuration.yaml');
  const phases = read('workflow/project-phases.yaml');
  for (const phrase of ['absent', 'dependency', 'isolation', 'uncertain', 'human', 'untouched']) assert.match(config, new RegExp(phrase, 'i'));
  for (const phrase of ['cycle', 'collision', 'human', 'evidence', 'invalidate', 'commands', 'no project workflow']) assert.match(phases, new RegExp(phrase, 'i'));
});

test('context checkpoint is independent of artifact identities and captures target bases', () => {
  const validate = schema('schemas/context-checkpoint.schema.json');
  const checkpoint = {
    run_id: 'run', user_scope: 'user', config_root: 'config', workflow_context: 'setup',
    run_state: 'running', field_states: {}, omitted_field_paths: [], field_path: '/phases',
    current_action: 'resolve', action_state: 'not_started', action_result_references: [],
    retry_count: 0, evidence_references: [], clarification: null, original_prompt: '',
    shared_context: {}, config_fingerprint: 'abc', schema_contribution_fingerprints: {},
    policy_fingerprints: {}, target_bases: [{ path: 'workflow.yaml', base: { kind: 'absent' } }],
    resolved_values: {}, dependencies: {}, validator_results: {}, proposal_id: null,
    integrity: { algorithm: 'sha256', digest: '0'.repeat(64) },
  };
  assert.equal(validate(checkpoint), true, JSON.stringify(validate.errors));
  assert.equal(validate({ ...checkpoint, target_bases: [] , artifact_id: 'fake' }), false);
  assert.equal(validate({ ...checkpoint, target_bases: [{ path: 'workflow.yaml', base: { kind: 'revision' } }] }), false);
});

// This synthetic fixture checker illustrates graph semantics; it is not an agent or runtime validator.
function fixtureGraphErrors(candidate: typeof workflow, refs: Set<string>): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const outputs = new Set<string>();
  for (const phase of candidate.phases) {
    if (ids.has(phase.id)) errors.push('duplicate phase');
    ids.add(phase.id);
    const artifacts = new Set<string>();
    for (const artifact of phase.artifacts) {
      if (artifacts.has(artifact.id)) errors.push('duplicate artifact');
      artifacts.add(artifact.id);
      if (path.posix.isAbsolute(artifact.artifact_config) || artifact.artifact_config.split('/').includes('..')) errors.push('unsafe reference');
      if (!refs.has(artifact.artifact_config)) errors.push('missing reference');
      for (const output of artifact.outputs) {
        const normalized = path.posix.normalize(output.path);
        if (outputs.has(normalized)) errors.push('output collision');
        outputs.add(normalized);
      }
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) { errors.push('cycle'); return; }
    if (visited.has(id)) return;
    const phase = candidate.phases.find(p => p.id === id);
    if (!phase) { errors.push('missing dependency'); return; }
    visiting.add(id);
    phase.depends_on.forEach(visit);
    visiting.delete(id);
    visited.add(id);
  };
  candidate.phases.forEach(p => visit(p.id));
  return errors;
}

test('synthetic graph fixtures illustrate semantic contract beyond JSON Schema', () => {
  const refs = new Set(['artifacts/one.yaml', 'artifacts/two.yaml']);
  assert.deepEqual(fixtureGraphErrors(workflow, refs), []);
  const cases: [(x: typeof workflow) => void, string][] = [
    [x => { x.phases[1].id = 'discover'; }, 'duplicate phase'],
    [x => { x.phases[0].artifacts[1].id = 'one'; }, 'duplicate artifact'],
    [x => { x.phases[1].depends_on = ['missing']; }, 'missing dependency'],
    [x => { x.phases[0].depends_on = ['design']; }, 'cycle'],
    [x => { x.phases[0].artifacts[0].artifact_config = 'absent.yaml'; }, 'missing reference'],
    [x => { x.phases[0].artifacts[0].artifact_config = '../outside'; }, 'unsafe reference'],
    [x => { x.phases[0].artifacts[1].outputs[0].path = 'master/one.json'; }, 'output collision'],
  ];
  for (const [change, error] of cases) {
    const candidate = structuredClone(workflow);
    change(candidate);
    assert.ok(fixtureGraphErrors(candidate, refs).includes(error), error);
  }
});

test('catalog, lifecycle and skills route only configured project workflows', () => {
  for (const file of ['config-definitions/catalog.yaml', 'config-definitions/invariants.yaml', 'workflow/lifecycle.yaml', 'workflow/configuration.yaml', 'workflow/project-phases.yaml']) assert.ok(parse(file), file);
  assert.match(read('skills/getting-started/SKILL.md'), /config-definitions\/config.yaml/);
  assert.match(read('skills/getting-started/SKILL.md'), /no direct|do not directly write/i);
  assert.match(read('skills/artifact/SKILL.md'), /without a project workflow/i);
  assert.match(read('workflow/lifecycle.yaml'), /context-checkpoint\.schema\.json/);
});

test('existing artifact-only project can explicitly propose workflow opt-in', () => {
  const config = read('workflow/configuration.yaml');
  const onboarding = read('skills/getting-started/SKILL.md');
  for (const contract of [config, onboarding]) {
    assert.match(contract, /existing artifact-only project/i);
    assert.match(contract, /explicit(?:ly)? (?:requests?|opt.in)/i);
    assert.match(contract, /project descriptor/i);
    assert.match(contract, /project\.workflow/);
    assert.match(contract, /preserv(?:e|ing) (?:existing |untouched )/i);
  }
});

test('getting-started blocks invalid existing config before proposing changes', () => {
  const onboarding = read('skills/getting-started/SKILL.md');
  assert.match(onboarding, /invalid .* descriptor.*workflow.*schema.*policy.*registry.*reference/i);
  assert.match(onboarding, /stop and ask .* before proposing/i);
  assert.match(onboarding, /never silently repair|do not repair/i);
  assert.match(onboarding, /never treat invalid config as absent|do not treat invalid config as absent/i);
});

test('configuration resolution retains saved clarification for its blocked field without granting sources', () => {
  for (const file of ['workflow/configuration.yaml', 'skills/getting-started/SKILL.md']) {
    const text = read(file);
    assert.match(text, /saved clarification/i);
    assert.match(text, /blocked field/i);
    assert.match(text, /(?:does not require|without) (?:listing |a )?user_prompt/i);
    assert.match(text, /no (?:source|tool|permission) grants?/i);
  }
});

test('new project bootstrap proposes a complete descriptor and registries as absent-base targets', () => {
  for (const file of ['config-definitions/config.yaml', 'workflow/configuration.yaml', 'skills/getting-started/SKILL.md']) {
    const text = read(file);
    assert.match(text, /new project/i);
    assert.match(text, /project descriptor/i);
    assert.match(text, /project\.workflow/);
    assert.match(text, /source (?:and|\/) strateg(?:y|ies) registr/i);
    assert.match(text, /absent.base/i);
  }
});
