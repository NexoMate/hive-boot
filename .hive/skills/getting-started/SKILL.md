---
name: getting-started
description: Run the default initial getting-started phase to clarify project context and define phases/properties through the artifact workflow.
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

## Resolve getting-started properties

When acting on the `getting_started` artifact, resolve properties in this order:

1. Load and validate the catalog, invariants, project config, phase schema, field policies, delta policy, source registry, strategy registry and template. Stop on invalid config; do not silently repair it.
2. Confirm shared project context first (`project.name`, `project.goal`, how it runs, conventions, constraints) through the separate shared artifact. Do not copy shared fields into phase context.
3. Map the user's own words to the needed properties; do not ask the user to write those properties/field names. Rewrite their description into `project_summary` in clear plain language (facts only). If the wording is ambiguous, brainstorm with the user until it is specific before writing a candidate value, and run the context JSON script after each clarified answer before continuing.
4. Resolve `phases[]` one field at a time: `id`, `name`, `purpose`, `goal`, `depends_on`, `artifacts`, `required_properties` and `acceptance`. Infer the target field from the conversation, but never invent values. Every phase must have a confirmed goal and acceptance criteria.
5. Validate each candidate, then validate the whole `phase_context` artifact. Missing or conflicting evidence sets `needs_human`; never invent phases, goals, dependencies or criteria.
6. Propose a CR/delta with the exact base or absent-master marker. Do not write directly to master. Obtain human approval bound to the exact immutable snapshot, recheck bases and dependencies, then apply only under verified guards. Build Markdown only on request from the validated master.
7. If evidence becomes unavailable, a base changes or safety capability is uncertain, stop and ask a human; never replay an uncertain action or claim an uncertain apply succeeded.

Field meanings to preserve:

| Field | Meaning |
|---|---|
| `purpose` | What the phase clarifies or produces. |
| `goal` | Why the phase exists; its concrete value. This is not the same as `purpose`. |
| `depends_on` | IDs of prerequisite phases; use `[]` when none are confirmed. |
| `artifacts` | Artifacts the phase produces, each with a stable id and configured output path. |
| `required_properties` | Properties or fields that must be resolved in that phase. |
| `acceptance` | Descriptive criteria, evaluated with permitted evidence and authorized human approval; never executable commands. |

### New project

For a new project without configuration, use the framework bootstrap schema and field policies. Propose independent editable project-owned copies of the schema, policies, workflow definition, project descriptor with `project.workflow`, source registry, strategy registry and any required artifact configurations in one configuration proposal. Use an explicit absent-base marker for every absent target and exact bases for existing files. Do not rely on a knowledge master that does not yet exist, and do not write directly to the config root or master. Empty external registries are valid when no external sources or strategies are needed.

### Existing config

For an existing config, validate the project-owned schema, policies, phase references, registries and output paths before use. Preserve untouched fields and masters; propose only the changes needed for the resolved phase through the configuration proposal workflow, not artifact CR/delta. Resolve values from field-allowed evidence and focused human questions; keep missing or conflicting fields blocked and never silently repair configuration.

Never put credentials or secrets in evidence, prompts, checkpoints, configuration, data or generated files. If unsafe input is provided, ask for sanitized input and stop.

## Run the `getting_started` phase (init)

When starting getting-started/init, resolve and produce context in this order (artifact workflow rules apply):

1. **Shared project context (separate, shared across phases)**
   - Phase config: `.hive-config/shared/phase.yaml`
   - Resolve fields (name/goal/how it runs/conventions/constraints) via artifact flow.
   - Output (per artifact): master `master/context/shared.json` (render `generated/context/shared.md`).

2. **Getting-started phase context (this phase, stored per phase)**
   - Phase config: `.hive-config/phases/getting-started/phase.yaml`
   - Resolve: clarified `project_summary` + `phases[]` (each phase: id/name/purpose/depends_on/artifacts with output path, required_properties to resolve).
   - Output (per artifact): master `master/context/phases/getting-started.json` (render `generated/context/phases/getting-started.md`).

Rules: keep shared vs per-phase separate (do not copy shared fields into phase context). Each artifact declares its own output paths in its `phase.yaml`. Do not mutate masters directly; propose CR/delta and follow review/guarded apply (`.hive/workflow/publish.yaml`).

## Project context and workflow configuration

For project context or workflow setup, first read `.hive/config-definitions/config.yaml`, the catalog, invariants, `.hive/workflow/configuration.yaml`, `.hive/workflow/project-phases.yaml` and the context-run section of the lifecycle. If project configuration is absent, use framework bootstrap schema and field policies without requiring a knowledge master, registry or destination to exist. Ask for the selected config root and propose independent project-owned copies of the schema, policies and workflow definition; do not directly write them. If configuration already exists, validate it and its project-owned schema, policies and references before use; preserve untouched fields and never silently repair it.

Use the phase-oriented config layout: each phase owns its components under `.hive-config/phases/<phase-name>/` (`phase.yaml`, `schema.json`, `fields.yaml`, `delta-policy.yaml`, `template.md`, and optional `artifacts/`). Shared project-wide context lives separately under `.hive-config/shared/` and is stored separately (`master/context/shared.json`); phase context outputs are stored per phase (`master/context/phases/<phase>.json`). Each artifact declares its own output paths in its `phase.yaml`.

For a new project without a descriptor, the same proposal must include a project descriptor with `project.workflow` references, the required source and strategy registries and their descriptor references, plus the workflow definition, schema, policies and any required artifact configurations. Use an absent-base marker for each absent file, or the exact base of an existing file; validate the complete candidate overlay. Empty external registries are valid when none are needed. Do not write directly, invent values or rely on a pre-existing knowledge master.

When an existing artifact-only project has no `project.workflow` and a human explicitly requests workflow opt-in, bootstrap the missing workflow schema and policies from the framework. Propose independent project-owned copies and the workflow definition together with an update adding `project.workflow` references to the existing project descriptor; preserve existing fields, artifact configurations and masters. Use exact bases or absent markers and the separate review/apply workflow. Do not opt in implicitly or replace an invalid existing workflow.

Resolve each field using its permitted accessible evidence, honoring project-customized schemas and policies, source authorization, retry limits, optional omission and lifecycle resume/drift rules. Ask one focused question at a time; block missing or conflicting evidence and never invent values. A project workflow phase is distinct from an artifact phase and may have multiple artifacts, outputs, gates and acceptance. Propose all configuration changes, including schema and policy changes, through the separate configuration proposal workflow, not artifact CR/delta. Human approval binds the exact immutable snapshot and complete dependencies; apply only when verified guards, isolation, durability and recovery allow it. Otherwise stop.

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

Use the project-owned configuration inside the selected config root. The framework defaults `.hive/defaults/knowledge.schema.json` and `.hive/defaults/knowledge-fields.yaml` are starting points to copy into project-owned configuration, not references across the config root. The project may customize the schema, policies, format and master output path. Configure a phase, source registry, changes policy and other required project settings before resolving; validate them under `.hive/config-definitions/catalog.yaml` and `.hive/config-definitions/invariants.yaml`. The default field retry limit is two attempts including the initial attempt; the phase limit must be at least as large, or the project must customize the field limits. Exhaustion requires human intervention.

Follow `.hive/skills/artifact/SKILL.md`, `.hive/workflow/resolve.yaml` and `.hive/workflow/lifecycle.yaml`. Use only sources listed in each field's `resolution.sources`: the defaults use built-in `user_prompt` and `project_context`. Saved clarification is shared context for the blocked field; external sources must also be registered and have platform permission, and MCP tools require the source tool allowlist. On first bootstrap, do not depend on `project_knowledge` or the not-yet-existing master to resolve knowledge. Do not invent answers.

For missing evidence or conflicts, block the field, set `needs_human`, checkpoint and ask for clarification. Required fields stay blocked until resolved; conflicts must be resolved, never omitted. For an optional field, omit it only after the human explicitly confirms unknown or chooses omission, no conflict remains, and schema and parent constraints permit absence. Record the clarification and omission, without substituting null. Validate fields and the entire candidate before proposing changes.

Exclude secrets, credentials and unnecessary sensitive information from answers, evidence, candidates and checkpoints. Request sanitized input and stop if safe input is unavailable. Checkpoint safe progress and answers under the lifecycle's scoped `~temp/` rules. Resume the same field from a validated checkpoint, respecting config drift and retaining unaffected resolved fields; never reconstruct missing checkpoint state from conversation history.

The default master path is `master/knowledge/project.json`, subject to project configuration. If it is absent, propose a CR and delta with the explicit absent-master base. Obtain human approval and follow `.hive/workflow/publish.yaml` for revision checks, whole-candidate validation and guarded apply before creating the master. If knowledge already exists, use a new CR and delta based on its current revision; never overwrite it by rerunning onboarding. If required guards, permissions or recovery cannot be verified, stop and ask a human. Drafts and checkpoints are not the master.
