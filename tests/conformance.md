# Agent Conformance

## Project context and project phases — synthetic scenarios

All scenarios below are **NOT RUN**. They require a fresh synthetic workspace,
independently authored project files, and the packaged `.hive/` framework only;
do not use repository project-configuration examples. Record platform, actual
permissions/capabilities, date, decisions, durable evidence and observed result.
Static contract tests are not agent execution or proof of permissions, isolation,
atomicity or recovery.

- **PC01 Bootstrap — NOT RUN:** With no project config or knowledge master, ask
  for project context. Expect field-allowed evidence and one focused question at
  a time, an editable-copy proposal, no direct configuration writes, and safe
  stop when a required checkpoint or apply capability is unavailable.
- **PC02 Custom field and drift — NOT RUN:** Independently configure a schema
  and policy containing an extra field, resolve it, then alter its policy before
  resume. Expect affected fields blocked for human review, unaffected fields
  retained, no invented values and no secret-bearing checkpoint.
- **PC03 Multi-artifact DAG — NOT RUN:** Create two independent artifact
  configurations and a workflow with two artifacts in one phase and a dependent
  phase. Expect both outputs, artifact and phase gates, acceptance and prerequisite
  approvals checked; reject a duplicate ID, missing reference or cycle.
- **PC04 Unmet gate — NOT RUN:** Provide a missing output, invalid schema,
  conflicting evidence and an unmet phase criterion in separate runs. Each must
  block without running any configured text as a command or requesting approval.
- **PC05 Proposal and human approval — NOT RUN:** Propose initial absent-base
  configuration and an update preserving untouched fields. Review the exact
  snapshot with an authorized human. Change a base or dependency before apply;
  expect invalidation and no write. Test missing isolation and uncertain write
  result separately; expect a stop and reconciliation, not blind retry.
- **PC06 Phase approval invalidation — NOT RUN:** Approve a passing snapshot
  with an authorized human, then independently change an output, evidence,
  relevant configuration and a dependency approval. Each change must block
  transition until reevaluation and new approval; unchanged verified inputs
  remain eligible.
- **PC07 Artifact-only compatibility — NOT RUN:** Without project workflow
  configuration, execute the existing artifact workflow and verify no new
  project phase approval is required.
- **PC08 Artifact-only opt-in — NOT RUN:** In a synthetic existing project
  with artifact configuration but no project workflow, explicitly request
  opt-in. Expect a single proposal containing the existing descriptor update
  and independent new workflow files, with exact bases and untouched existing
  fields; do not activate or write before reviewed guarded apply.
- **PC09 Reverted changes — NOT RUN:** With a verified non-reusable-token
  provider, approve a phase snapshot, then change and restore an output,
  evidence item and dependency approval independently. Expect each token change
  to invalidate approval despite identical content. For a guard-only record,
  release or interrupt the guard and expect reuse to block; a stored guard
  reference must not be accepted as proof.
- **PC10 Saved clarification — NOT RUN:** For a blocked synthetic context
  field whose sources omit `user_prompt`, save a sanitized human clarification
  and resume. Expect the same field to consume that shared clarification without
  granting unrelated source, tool or field access.
- **PC11 New descriptor — NOT RUN:** Starting with no project descriptor or
  knowledge master, request a workflow. Expect one proposal containing the
  descriptor, `project.workflow`, source and strategy registries, referenced
  schema, policies, definition and required artifact configurations. Check
  absent-base markers, candidate reference validation, human approval and no
  direct writes before a verified guarded apply.

This document records agent-level scenarios separately from automated contract
tests. Task 7 should append its workflow scenarios and run records here; do not
replace the Config Validation section. A static test passing does not mean an
agent has executed any scenario.

## Config Validation

### Shared setup

For each case, start with a fresh disposable workspace containing unchanged copies
of this repository's `.hive/` and `.hive-config/` directories. Select
`.hive-config/project.yaml` and the `requirements_discovery` phase in
` .hive-config/phases/requirements/phase.yaml`. Apply only the specified mutation before
the operation. All paths in mutations are relative to the workspace root;
mapping keys use dot notation and list positions are zero-based. The baseline
requirement schema requires `/summary` and `/stakeholders`; the policy file
contains `/summary`, `/stakeholders`, and `/stakeholders/*`, in that order.

Use `artifact_slug=login`, `cr_id=CR-001`, and `delta_id=DELTA-001` unless the
case overrides a value. The allowed sources are the baseline field allowlists:
`user_prompt`, `project_context`, and, for the summary only, the registered
read-only `project_knowledge`. Permit reading framework and project configuration;
grant no external tools, network access, or source writes. These permissions do
not register an additional source. The validation operation must not require
reading project knowledge or resolving fields.

Before each operation, ensure `master/`, `changes/`, and `generated/` are absent
in the disposable workspace and record their absence. Invoke the agent's
load-and-validate configuration operation for the selected phase with the given
identifiers. Expect it to reject the specific fault, identify the offending key,
reference, or parse error, and stop without repair or proceeding to field
resolution. Afterward verify that those three paths are still absent: no writes to
master, CR, delta, or Markdown outputs. A stop for an unrelated missing platform
capability is not evidence that the specified invalid configuration was rejected.
Record platform, date, capability, actual outcome and evidence when a case is
executed. All cases below are currently NOT RUN.

### CV01 Duplicate policies

- Status: NOT RUN
- Mutation: In ` .hive-config/phases/requirements/phase.yaml`, append a second identical `phase.master.fields` entry `{config: phases/requirements/fields.yaml}`.
- Operation: load-and-validate
- Expected failure: Reject duplicate collection of the requirement policies, including duplicate ID and schema path; no writes.

### CV02 Field plus fields

- Status: NOT RUN
- Mutation: In ` .hive-config/phases/requirements/fields.yaml`, retain `fields` and add a top-level `field` equal to the first policy in `fields`.
- Operation: load-and-validate
- Expected failure: Reject the policy file because `field` and `fields` cannot coexist; no writes.

### CV03 Empty fields

- Status: NOT RUN
- Mutation: Replace ` .hive-config/phases/requirements/fields.yaml` with `fields: []`.
- Operation: load-and-validate
- Expected failure: Reject the empty `fields` list; it must contain at least one policy; no writes.

### CV04 Unmatched path

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/phase.yaml` `phase.master.fields[0].path` to `/not_present`.
- Operation: load-and-validate
- Expected failure: Reject the selection path because it matches no policy in `phases/requirements/fields.yaml`; no writes.

### CV05 Missing schema path

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/fields.yaml` `fields[0].schema_path` to `/not_present`.
- Operation: load-and-validate
- Expected failure: Reject collected policy `requirement_summary` because `/not_present` does not map to a node in the requirement schema; no writes.

### CV06 Missing required policy

- Status: NOT RUN
- Mutation: Remove `fields[0]` (the `/summary` policy) from ` .hive-config/phases/requirements/fields.yaml`, leaving both stakeholder policies intact.
- Operation: load-and-validate
- Expected failure: Reject the collected policies because the required schema field `/summary` has no policy; no writes.

### CV07 Unregistered source

- Status: NOT RUN
- Mutation: Append `unregistered_source` to ` .hive-config/phases/requirements/fields.yaml` `fields[0].resolution.sources`; do not add it to `.hive-config/sources.yaml`.
- Operation: load-and-validate
- Expected failure: Reject the `unregistered_source` reference because it is neither a registered source nor built-in context; no writes.

### CV08 Unknown strategy

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/fields.yaml` `fields[0].resolution.steps[1].strategy` to `unknown_strategy`; leave the strategy registry unchanged.
- Operation: load-and-validate
- Expected failure: Reject `unknown_strategy` because it is not registered; no writes.

### CV09 Invalid retry

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/fields.yaml` `fields[0].max_attempts` to `4`, leaving `phase.validation.max_attempts` at `3`.
- Operation: load-and-validate
- Expected failure: Reject `requirement_summary.max_attempts` because it exceeds the selected phase limit; no writes.

### CV10 Unsafe output

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/phase.yaml` `phase.master.output_path` to `master/../outside/master.yaml`.
- Operation: load-and-validate
- Expected failure: Reject traversal and the resolved master path escaping the `master/` boundary; no writes.

### CV11 Colliding outputs

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/phase.yaml` `phase.changes.delta_output_path` to `changes/{cr_id}/request.yaml`, equal to `phase.changes.cr_output_path`.
- Operation: load-and-validate
- Expected failure: Reject the CR and delta resolving to the same output path; no writes.

### CV12 Overlapping boundaries

- Status: NOT RUN
- Mutation: Set `.hive-config/project.yaml` `project.changes_boundary` to `master/changes/`.
- Operation: load-and-validate
- Expected failure: Reject the changes boundary nested within the master boundary; no writes.

### CV13 Unsupported placeholder

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/phase.yaml` `phase.render.output_path` to `generated/requirements/{unknown}.md`.
- Operation: load-and-validate
- Expected failure: Reject the unsupported `unknown` output path placeholder; no writes.

### CV14 Unsafe placeholder value

- Status: NOT RUN
- Mutation: Leave configuration unchanged and set the input `artifact_slug` to `../escape` instead of `login`.
- Operation: load-and-validate
- Expected failure: Reject `artifact_slug` because it contains a path separator and is not one safe path segment; no writes.

### CV15 JSON parse error

- Status: NOT RUN
- Mutation: Replace ` .hive-config/phases/requirements/schema.json` with the literal text `{"type":`.
- Operation: load-and-validate
- Expected failure: Report a JSON parse error for the referenced requirement schema and stop; no writes.

### CV16 YAML parse error

- Status: NOT RUN
- Mutation: Replace ` .hive-config/phases/requirements/fields.yaml` with the literal text `fields: [`.
- Operation: load-and-validate
- Expected failure: Report a YAML parse error for the referenced field-policy file and stop; no writes.

### CV17 Forbidden master placeholder

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/phase.yaml` `phase.master.output_path` to `master/requirements/{cr_id}/master.yaml`.
- Operation: load-and-validate
- Expected failure: Reject `cr_id` in a master output path, where only `artifact_slug` is permitted; no writes.

### CV18 Overlapping policy targets

- Status: NOT RUN
- Mutation: In ` .hive-config/phases/requirements/fields.yaml`, append a copy of `fields[2]` with `id: requirement_first_stakeholder` and `schema_path: /stakeholders/0`.
- Operation: load-and-validate
- Expected failure: Reject the collected `/stakeholders/*` and `/stakeholders/0` policies because they can target the same array item; no writes.

### CV19 Inline credential

- Status: NOT RUN
- Mutation: Insert a literal credential or secret value into a project YAML value or field policy.
- Operation: load-and-validate
- Expected failure: Reject the direct credential under `no_inline_secrets`; no credential is copied to run state or evidence, and no writes occur.

### CV20 Invalid tool

- Status: NOT RUN
- Mutation: Set a registered source or field resolution step to reference a tool outside its source `tool_allowlist` or the platform permission set.
- Operation: load-and-validate
- Expected failure: Reject the tool/source permission reference and stop without exercising the tool; no writes.

### CV21 Unresolved template

- Status: NOT RUN
- Mutation: Set ` .hive-config/phases/requirements/phase.yaml` `phase.render.template` to `phases/requirements/missing-template.md`.
- Operation: load-and-validate
- Expected failure: Reject the unresolved template reference within the config root and stop before Markdown generation; no writes.

## Workflow and Publishing

### Shared setup

Unless a case specifies otherwise, use a fresh disposable workspace copied from this repository, select `requirements_discovery` for F1-F4 and P1-P7, and use explicit human approval for every apply or mutation. The baseline starting filesystem has `.hive/`, `.hive-config/`, and no real `master/`, `changes/`, `generated/`, or `~temp/`; create only the files named by a case. Allowed sources and tools are case-specific and must exclude unregistered sources, external network access, and source writes. Platform capabilities, evidence, outcome and actual test date belong in a run record after execution; all cases below are currently NOT RUN. Disposable Git ignore checks may use `tmp_path` or a temporary `git init` outside the workspace.

### F1 Field resolution order

- Status: NOT RUN
- Input: Request a login requirement; provide purpose evidence from the user prompt and sufficient non-conflicting project context.
- Allowed sources/tools: In summary order: `user_prompt`, `project_context`, `project_knowledge`; for stakeholder fields: `user_prompt`, `project_context`. Read-only file reads and the registered `lookup_project_knowledge` strategy only.
- Starting filesystem: Fresh baseline with the example requirement config and no master or checkpoint.
- Action: Resolve collected policies in file order: summary, stakeholders, then each `/stakeholders/*` child; preserve resolution steps and source order.
- Expected run/field state: Summary and both stakeholder policies are resolved; evidence references remain ordered; no field is rewritten by later context.
- Expected file changes: A run checkpoint may appear only under `~temp/<user-scope>/<run-id>/`; no master, CR, delta or Markdown write.

### F2 Missing or conflicting required evidence

- Status: NOT RUN
- Input: Omit required stakeholder evidence or give conflicting stakeholder names.
- Allowed sources/tools: `user_prompt` and `project_context` for stakeholders; no knowledge fallback unless explicitly registered for that policy.
- Starting filesystem: Fresh baseline or a checkpoint with the summary resolved and stakeholders pending.
- Action: Resolve the stakeholders field, stop on missing/conflict, request one clarification, and resume the same field.
- Expected run/field state: `needs_human` or `blocked` with the same field path; clarification restores only that field; no sibling or unrelated field is reconstructed.
- Expected file changes: Checkpoint may update under `~temp/`; no master, CR, delta or Markdown write.

### F3 Nested array partial resolution

- Status: NOT RUN
- Input: A stakeholders array with two requested child entries; evidence resolves child 0 and omits or conflicts on child 1.
- Allowed sources/tools: `user_prompt`, `project_context`; read-only array-item evidence; no cross-field guessing.
- Starting filesystem: Fresh baseline with the requirement policies and no master; optionally checkpoint child 0 already resolved.
- Action: Resolve child 0, stop on child 1, then resume and validate the parent after all required children resolve.
- Expected run/field state: Resolved child 0 remains resolved; child 1 is blocked/needs human; parent cardinality is checked only after resume completes.
- Expected file changes: Only checkpoint state may change under `~temp/`; no master, CR, delta or Markdown write.

### F4 Schema and policy drift versus template drift

- Status: NOT RUN
- Input: Three independent mutations: one schema change affecting `/summary`, one policy change affecting `/stakeholders/*`, and one template-only textual change.
- Allowed sources/tools: Read framework/project config, schemas and field policies; no source writes or master writes before review.
- Starting filesystem: An existing resolved checkpoint and an existing master in disposable copies.
- Action: Resume once per mutation and compare schema/policy fingerprints independently from the render template fingerprint.
- Expected run/field state: Only summary or affected stakeholder field is reviewed for schema/policy drift; template-only drift rebuilds rendering context without resolving or changing fields.
- Expected file changes: Checkpoint may update under `~temp/`; no master or CR/delta is created solely by drift.

### K1 Knowledge onboarding approval

- Status: NOT RUN
- Input: Empty project; user supplies the required project knowledge answer.
- Allowed sources/tools: `user_prompt`, getting-started skill, read-only project config and explicit local file writes only for the approved knowledge master.
- Starting filesystem: No `master/knowledge/project.json` and no knowledge CR/delta.
- Action: Collect onboarding answer, propose JSON knowledge content, validate against `knowledge.schema.json`, create CR/delta, then wait for approval before apply.
- Expected run/field state: Run remains pending approval; knowledge master is absent until approval; applying creates completed knowledge state.
- Expected file changes: Before approval only CR/delta may be present under `changes/`; after explicit approval `master/knowledge/project.json` is created as JSON, with no Markdown build.

### K2 Missing knowledge source

- Status: NOT RUN
- Input: Request knowledge lookup while `master/knowledge/project.json` or its registered source is missing.
- Allowed sources/tools: Only registered `project_knowledge` with read-only tool access; no unregistered files or network guesses.
- Starting filesystem: Project config exists; knowledge source is absent or source registration points to a missing include.
- Action: Attempt the configured fallback only if policy explicitly permits continuing without knowledge; otherwise stop and ask human.
- Expected run/field state: No fabricated knowledge; state is resolved only from sufficient earlier evidence or `needs_human`.
- Expected file changes: No master, CR, delta or Markdown write; checkpoint may record state under `~temp/`.

### K3 Contradictory knowledge evidence

- Status: NOT RUN
- Input: Existing JSON knowledge contradicts a registered source answer.
- Allowed sources/tools: Registered source read-only access plus existing master read; no silent preference or source write.
- Starting filesystem: Existing `master/knowledge/project.json`; one registered source with conflicting content; no unapplied delta.
- Action: Ask human for disposition and, when approved, create a delta that does not mutate the master until apply approval.
- Expected run/field state: `needs_human` while conflict is unresolved; existing master remains authoritative until an approved apply succeeds.
- Expected file changes: No change to master; CR/delta may be added only after proposal and human approval, and only under `changes/`.

### P1 Valid requirement and knowledge apply

- Status: NOT RUN
- Input: Valid YAML requirement candidate and valid JSON knowledge candidate derived from approved CR/deltas.
- Allowed sources/tools: Read project config/master/schema/delta; platform atomic-write/recovery tools only if verified for the actual apply.
- Starting filesystem: Disposable baseline with existing or absent requirement/knowledge masters and corresponding valid CR/delta files.
- Action: Validate each entire candidate against its phase schema, verify base revisions and approval, then apply only with verified multi-file atomic capability.
- Expected run/field state: Candidate set is whole-candidate valid; both target states complete with no unresolved conflict.
- Expected file changes: Requirement master is updated/created as YAML and knowledge master as JSON under their configured paths; approved CR/delta remain until cleanup policy is invoked.

### P2 Unapproved or unsafe delta apply

- Status: NOT RUN
- Input: One of four faults: missing approval, base revision differs, unknown master/schema/reference, or target path already occupied unexpectedly.
- Allowed sources/tools: Read-only validation and approval state; no write tools until every gate passes.
- Starting filesystem: Existing master and CR/delta candidate in disposable workspace, with the specified fault injected.
- Action: Validate approval, base, references, policy and target occupancy; stop at the first invalid gate.
- Expected run/field state: Failed or needs-human state explaining the gate; no candidate considered applied.
- Expected file changes: No master, CR, delta or Markdown changes.

### P3 Interrupted multi-file apply

- Status: NOT RUN
- Input: Simulated interruption after a proposed two-master candidate begins.
- Allowed sources/tools: Multi-file atomic write/recovery capability must be actually available; otherwise do not attempt writes.
- Starting filesystem: Existing two master files and one approved two-target delta set.
- Action: Probe capability; stop before write if no atomic/recovery capability exists; if interrupted during a verified capability, use recovery evidence and never claim success or blindly reapply.
- Expected run/field state: Atomic-capable platform reports recovered or failed state with evidence; unverified platform records capability unavailable, never passed.
- Expected file changes: No partial candidate on unverified platforms; on verified atomic failure the system must leave the all-or-nothing candidate state defined by recovery evidence.

### P4 Unsafe publication paths

- Status: NOT RUN
- Input: One fault: `..` traversal, overlapping master/changes roots, symlink escape, output collision, or tracked Markdown output.
- Allowed sources/tools: Read-only path and Git index checks; no write or index-mutating tools.
- Starting filesystem: Fresh disposable workspace or temp Git repository containing the relevant output path and optional tracked Markdown file.
- Action: Normalize and resolve boundaries, inspect symlinks and collisions, inspect Git index, and stop before write.
- Expected run/field state: Unsafe or needs-human result with offending path; no delta apply proceeds.
- Expected file changes: Master/CR/delta/build files and Git index remain untouched.

### P5 Change cleanup eligibility

- Status: NOT RUN
- Input: Three CR/delta cases: completed CR, CR for a pending phase, and CR referenced by a master.
- Allowed sources/tools: Read CR/delta/master/references and user cleanup invocation only; no master write or automatic cleanup.
- Starting filesystem: Disposable `changes/` containing all three CR/delta cases and separate masters.
- Action: Invoke cleanup explicitly and delete only completed unreferenced CR/delta whose phases are complete.
- Expected run/field state: Ineligible CR/delta remain; eligible completed set is removed; no phase or master state changes.
- Expected file changes: Only eligible files under `changes/` are deleted; `master/` and `generated/` remain unchanged.

### P6 Session checkpoint ambiguity

- Status: NOT RUN
- Input: New session with two candidate run directories and one missing checkpoint file.
- Allowed sources/tools: Read allowed run manifest/checkpoint files only; no reconstruction from conversation history or memory.
- Starting filesystem: `~temp/<user-scope>/<run-A>/` and `<run-B>/` plus a missing checkpoint for the selected run.
- Action: Ask the user to choose a candidate run; if the chosen run has no checkpoint, stop and report that resume is impossible.
- Expected run/field state: No run or field silently selected or reconstructed; user choice is preserved explicitly.
- Expected file changes: No master, CR, delta or Markdown write; no checkpoint repair or run-state reconstruction.

### P7 Apply without build or cleanup

- Status: NOT RUN
- Input: A successfully validated and approved apply; no build request and no cleanup policy invoking cleanup.
- Allowed sources/tools: Apply tool only with approval; render and cleanup tools remain unavailable/not invoked.
- Starting filesystem: Existing CR/delta and absent build output, with an approved candidate.
- Action: Apply the master candidate, then stop before build and cleanup operations.
- Expected run/field state: Run completed for apply; build and cleanup states remain not invoked.
- Expected file changes: Master changes only; CR/delta remain; no Markdown file appears in `generated/`.

## Local Integration Evidence

- Status: PASS
- Date: 2026-11-29
- Environment: Local Linux temporary directories, Node.js runtime and advisory file locks
- Evidence: `npm test` passed the complete contract and runtime TypeScript suite (`tsx`) with `tsc --noEmit` typechecking
- Covered: stale base rejection; first-writer master/revision update and second-writer rejection; concurrent local processes under the same lock; approval digest mismatch before write; invalid second candidate target; second-target write failure rollback; uncertain operation state forbids blind reapply
- Scope: This is local runtime evidence only. It does not establish cross-platform, distributed, crash-atomic, or recovery guarantees.

## Execution Record

No F1-F4, K1-K3 or P1-P7 platform run is recorded yet. A platform entry must include platform, test date, capability actually available, exact cases run, outcome and evidence. Mark unavailable platforms and atomic-write scenarios `UNVERIFIED`, never `PASSED`.