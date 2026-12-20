---
name: getting-started
description: Use when a new or unclear project needs SDLC workflow configuration, shared context fields, or phase-specific field policies.
---

# Getting Started

## Default flow (phase initial: `getting_started`)

Run this as the **default initial phase** for a new/unclear project. The user does **not** fill technical fields directly; they describe the project in their own words. Ask a few high-level questions first (project goal, how it runs, constraints, what phases are needed). For every user answer, always provide options and a recommendation, then:
1. Rewrite/paraphrase the answer into a clear, concrete description in plain language (keep facts only; do not invent, do not copy vague raw text into artifact fields).
2. If the description is still vague or missing facts needed to resolve a field, pause field resolution and brainstorm/clarify with the user first (one focused question at a time, with options and a recommendation) until the meaning is clear.
3. Run the context JSON script to persist the rewrite before continuing (agent runs it on every clarified/chosen answer):

```sh
node .hive/scripts/write-context-json.cjs \
  --workspace /path/to/workspace \
  --scope <user-scope> --run-id <run-id> \
  --phase getting_started \
  --user-text "<original user text>" \
  --rewritten-text "<rewritten clear description>"
```

The script appends to `~temp/<user-scope>/<run-id>/context.json` (scoped, local, non-master). It is only a clarification log; it does not write an artifact master. Master output is written only in the publish apply step by `.hive/scripts/write-artifact.cjs --manifest @<path>`. That script accepts an approved, validated apply manifest binding the approved digest, canonical snapshot, target paths/formats/bases, dependencies and an operation record under `~temp/<user-scope>/<run-id>/`; it writes JSON/YAML payloads to nested master paths under a guarded, best-effort atomic apply. Do not pass raw resolved properties to it and do not write directly to master; a digest, base, dependency, boundary or lock mismatch stops the apply, and any uncertainty must be reported rather than claimed successful. Never store secrets/credentials; if input contains secrets, ask for sanitized input and stop.

## Propose SDLC phase configuration

Use getting-started to propose project-owned workflow and phase configuration. Do not create a `getting-started.json` master or publish configuration through artifact CR/delta.

1. Read `.hive/config-definitions/config.yaml`, the catalog, invariants and selected config root. Validate the project descriptor, workflow config, schemas, field policies, source registry, strategy registry, references and output paths. Invalid project descriptor, workflow config, schema, field policy, registry, reference or output path blocks onboarding. Stop and ask the human before proposing changes. Never silently repair, substitute defaults, or treat invalid config as absent.
2. Confirm the project name and shared project context first. Resolve shared fields through the separate shared config and artifact flow. Keep shared context data in its configured shared master; do not copy shared field definitions or policies into phase configuration.
3. Elicit project-specific SDLC phases from the user's words. Treat examples such as requirements, design, implementation and testing as candidates until confirmed. Ask one focused question at a time. Confirm each phase's goal, purpose, dependencies, artifacts and output paths, required properties, quality gates and acceptance criteria. Never invent them. Do not infer dependencies from phase order or familiar SDLC conventions.

Do not draft workflow entries while required values are unresolved. Return confirmed facts, unresolved fields and one focused question. Do not fill arrays with guesses, use placeholder paths, or invent YAML keys. After confirmation, follow exact keys and structure from the validated project schema and catalog.

4. For each confirmed phase, propose a project workflow entry with its stable id, `depends_on`, artifact references, quality gates and acceptance. Create one project-owned artifact configuration per phase under `.hive-config/phases/<phase-name>/`, with `phase.yaml`, `schema.json`, `fields.yaml`, `delta-policy.yaml`, `template.md` and required artifact configs. Each artifact declares its own output paths. Place the project knowledge artifact configuration under `.hive-config/knowledge/`, at the same level as `.hive-config/phases/` rather than inside it, with the same component files.
5. Define each phase field with its own `meaning`. Add `quality_criteria` and `validation.semantic_rules` when the field needs them. JSON Schema remains authoritative for structure, types and requiredness. Semantic rules cannot weaken schema, evidence, approval or safety requirements. If meaning or semantic validation is unclear, ask the human and block that field.
6. Keep common field schemas and policies in `.hive-config/shared/fields.yaml`. A phase `fields.yaml` may use `context.include` only with a valid reference supported by the project schema. Do not copy shared policy IDs, schema paths, meanings, or resolution steps into phase policies. If a shared reference is missing or ambiguous, stop and ask; do not invent a reference format.
7. Apply TDD across implementation and testing phases: require a test-first cycle with a failing test for the expected reason, implementation that passes it, and refactoring that keeps tests passing. Criteria are descriptive, never commands. Do not create a separate TDD phase unless the human confirms it. Do not claim automatic verification. Never claim a test ran without evidence.
8. Missing or conflicting evidence sets `needs_human`. Keep required fields blocked. Omit an optional field only after human confirmation, no conflict, and schema permission.

### New project

For a new project without config, use framework bootstrap schema and field policies. Propose one complete configuration change containing project descriptor with `project.workflow`, workflow definition/schema/fields, source and strategy registries with descriptor references, shared config, and every confirmed phase's artifact configuration. Use absent-base markers for absent targets and exact bases for existing targets. Validate the complete candidate overlay. Empty external registries are valid when none are needed. Do not depend on a knowledge master that does not exist.

### Existing config

Validate all relevant project-owned schemas, policies, workflow references, registries and output paths before use. Preserve existing files, fields and masters that are not part of the proposal. Propose only confirmed changes. An existing artifact-only project remains artifact-only unless a human explicitly requests project workflow opt-in; ask before adding `project.workflow`. Never treat invalid config as absent or silently repair it.

### Proposal and apply

Read `.hive/workflow/configuration.yaml`, `.hive/workflow/project-phases.yaml` and the context-run section of `.hive/workflow/lifecycle.yaml`. Propose all configuration changes through the configuration proposal workflow, not artifact CR/delta. Include exact bases, proposed content, complete validation dependencies and results. Do not directly write to `.hive-config/` or apply without authorized human approval and verified guards, isolation, durability and recovery. If a capability or outcome is uncertain, stop and reconcile before retrying.

Never put credentials or secrets in evidence, prompts, checkpoints, configuration, data or generated files. If unsafe input is provided, ask for sanitized input and stop.

Framework-provided saved clarification is shared context for the blocked field and does not require user_prompt in its sources or registry. Safely checkpoint the answer and resume that field after reassessing evidence; this gives no source grants or tool permissions and does not authorize unrelated fields.

## Project knowledge

Gather context and knowledge about the project being developed, not the framework project. Ask about one section at a time: project name and purpose, domain, technology, architecture, conventions, and constraints. Ask one focused question at a time and record safe answers as evidence. Follow the selected project's customizable schema and field policies; these sections are defaults, not mandatory fields for every project.

Before asking project-knowledge questions, inspect permitted current-workspace configuration and documentation for a plausible project name, including the selected project descriptor, README files and package metadata when available. State the source of each candidate and ask the human to confirm or correct it. If candidates conflict, present the conflict and ask which name is authoritative; do not choose one. Do not treat the Hive framework name as the target project name unless the human confirms that the framework itself is the project. If no candidate exists, ask for the project name and wait for confirmation before proceeding.

Record the confirmed name as safe context-run checkpoint data under the lifecycle path and secret rules. For every workspace with a context checkpoint to resume, the agent must validate that checkpoint separately after it is durably written. Use the local validator installed at `.hive/scripts/validate-checkpoint.cjs`; it validates a checkpoint produced by that project's Hive workflow, not a checkpoint from the Hive Boots repository. Run it with that workspace's actual root, independently derived current user scope and run ID, `--kind context`, and checkpoint path before restoring or continuing the run. Do not validate a checkpoint using another workspace's root or another run's identity:

```sh
node .hive/scripts/validate-checkpoint.cjs \
  /path/to/workspace/~temp/<user-scope>/<run-id>/checkpoint.json \
  --workspace /path/to/workspace \
  --scope <user-scope> --run-id <run-id> --kind context
```

The installer places this self-contained Node.js validator and its schemas in `.hive/`, so it can run locally without downloading the Hive Boots package. It checks checkpoint schema, identity and workspace path; it does not validate project configuration. If Node.js is unavailable or validation fails, stop and report the failure for that workspace/run. Do not restore or continue that context run, and do not claim it was validated. Shape and path validation do not prove crash durability, digest authenticity, or action replay safety.

Use the project-owned configuration inside the selected config root. The framework defaults `.hive/defaults/knowledge.schema.json` and `.hive/defaults/knowledge-fields.yaml` are starting points for project-owned copies under `.hive-config/knowledge/`, not references across the config root. The project may customize the schema, policies, format and master output path. Configure a phase, source registry, changes policy and other required project settings before resolving; validate them under `.hive/config-definitions/catalog.yaml` and `.hive/config-definitions/invariants.yaml`. The default field retry limit is two attempts including the initial attempt; the phase limit must be at least as large, or the project must customize the field limits. Exhaustion requires human intervention.

Follow `.hive/skills/artifact/SKILL.md`, `.hive/workflow/resolve.yaml` and `.hive/workflow/lifecycle.yaml`. Use only sources listed in each field's `resolution.sources`: the defaults use built-in `user_prompt` and `project_context`. Saved clarification is shared context for the blocked field; external sources must also be registered and have platform permission, and MCP tools require the source tool allowlist. On first bootstrap, do not depend on `project_knowledge` or the not-yet-existing master to resolve knowledge. Do not invent answers.

For missing evidence or conflicts, block the field, set `needs_human`, checkpoint and ask for clarification. Required fields stay blocked until resolved; conflicts must be resolved, never omitted. For an optional field, omit it only after the human explicitly confirms unknown or chooses omission, no conflict remains, and schema and parent constraints permit absence. Record the clarification and omission, without substituting null. Validate fields and the entire candidate before proposing changes.

Exclude secrets, credentials and unnecessary sensitive information from answers, evidence, candidates and checkpoints. Request sanitized input and stop if safe input is unavailable. Checkpoint safe progress and answers under the lifecycle's scoped `~temp/` rules. Resume the same field from a validated checkpoint, respecting config drift and retaining unaffected resolved fields; never reconstruct missing checkpoint state from conversation history.

The default master path is `master/knowledge/project.json`, subject to project configuration. If it is absent, propose a CR and delta with the explicit absent-master base. Obtain human approval and follow `.hive/workflow/publish.yaml` for revision checks, whole-candidate validation and guarded apply before creating the master. If knowledge already exists, use a new CR and delta based on its current revision; never overwrite it by rerunning onboarding. If required guards, permissions or recovery cannot be verified, stop and ask a human. Drafts and checkpoints are not the master.
