# Hive artifact framework

Hive is a set of declarative agent contracts, not an executable runtime. Start with the [catalog](config-definitions/catalog.yaml), [invariants](config-definitions/invariants.yaml), and [artifact skill](skills/artifact/SKILL.md). The [Vietnamese guide](readme.vi.md) covers the same workflow.

Check the installed framework version and browse the packaged resource inventory in `.hive/manifest.json`:

```sh
node -p "require('./.hive/manifest.json').frameworkVersion"
```

The manifest summarizes framework files and their roles; it is not project configuration. Project-owned configuration remains under `.hive-config/` and is not included in the framework bundle. The catalog and schemas remain authoritative. Keep `frameworkVersion` synchronized with the root `package.json` version during releases, and update the inventory when packaged files are added, removed, or repurposed.

## Installation and setup

Place `.hive/` in your project workspace and create a project-owned `.hive-config/`. The installer intentionally does not include project configuration examples or phases. Start from the packaged [catalog](config-definitions/catalog.yaml) and [invariants](config-definitions/invariants.yaml) to create the configuration your project needs. Select an adapter for [GitHub Copilot](adapters/github-copilot.md), [Claude](adapters/claude.md), [Cursor](adapters/cursor.md), [Kiro](adapters/kiro.md), or [OpenCode](adapters/opencode.md); follow its manual invocation steps and verify access. The canonical `artifact` and `getting-started` skills remain under `.hive/skills/`. For selected agents the installer writes two thin native-format wrappers that point to those canonical skills; actual platform discovery and loading have not been verified.

### GitHub installer

With Node.js 20+, npm, network access, and access to the GitHub repository, run this from the target project's root. The installer supports Linux, macOS, and Windows. Planned write paths reject symlink components, and legacy symlinks are retained with a warning. Paths are rechecked before writes and legacy deletions. Node's portable filesystem APIs cannot bind every operation to an already-validated parent directory, so concurrent directory replacement between a check and filesystem operation may still redirect a write or deletion. Do not run installation while another process is actively changing the target directories.

```sh
npx github:cuongnm0808/hiveboot init
```

The interactive installer lets you choose one or more agents, asks whether to overwrite or skip each differing planned file, and separately asks whether to remove each exact-match legacy integration. For automation, select agents explicitly:

```sh
npx github:cuongnm0808/hiveboot init --non-interactive --agents copilot,claude --on-conflict error
```

The non-interactive default conflict policy is `error`: any differing planned file stops installation before files are written. `skip` preserves conflicts, installs other files, and warns that setup may be incomplete. `overwrite` explicitly replaces only differing planned files on Linux and macOS. On Windows, overwriting existing files is rejected because portable Node.js filesystem APIs cannot preserve their existing ACL during atomic replacement; installing new files remains supported. Identical files are left untouched. A selected agent's old integration file is removed only when its bytes exactly match the previous installer format. Interactive use asks separately for each eligible file; non-interactive use preserves and warns by default, while `--remove-legacy` opts in to removing exact matches. Modified, symlinked, or unsupported legacy paths are retained with a warning. The installer installs `.hive/`, independent copies of only the two knowledge defaults below, and two native wrapper skills per selected agent. It does not copy other project configuration, run onboarding, grant agent permissions, or guarantee an agent discovers or loads a wrapper. Configure project settings, phases, registries, and any other required project-owned configuration separately before onboarding. Manual installation remains supported.

To enable knowledge onboarding, the installer can copy [knowledge.schema.json](defaults/knowledge.schema.json) to `.hive-config/knowledge/schema.json` and [knowledge-fields.yaml](defaults/knowledge-fields.yaml) to `.hive-config/knowledge/fields.yaml`. Manual installation can copy these files to the same destinations. Create parent directories as needed; do not overwrite project edits. These are independent editable defaults, not a complete project configuration. Define the required knowledge phase configuration, delta policy, template, project descriptor, and registries from the packaged catalog before use.

## Project configuration

### Project context and workflow phases

For a new project, `getting-started` can bootstrap without an existing
knowledge master from [config.yaml](config-definitions/config.yaml). It proposes
independent project-owned copies of the workflow schema and field policies,
along with the workflow definition; it does not write them directly. For a new
project it also proposes the project descriptor with `project.workflow` and
the required source and strategy registry references, the registries themselves,
and any required artifact configurations together. Each absent target has an
absent-base marker; existing files require their exact bases. The
installer still installs only its existing knowledge defaults. To opt in,
define `project.workflow` with `definition`, `schema`, and `fields` references
within the selected config root. The project may customize these copies and
the field sources, policies and criteria, without overriding framework safety
invariants. Resolve each value from permitted evidence or one focused human
question; do not invent values.

During onboarding, `getting-started` proposes project-specific SDLC phases only after confirmation; examples such as requirements, design, implementation and testing are not mandatory. It does not create a getting-started phase-context master. Project workflow entries define dependencies, outputs, gates and acceptance; each confirmed phase gets its own artifact configuration.

Keep shared field schemas and policies once in `.hive-config/shared/`. Phase `fields.yaml` files define phase-specific field policies. Use `meaning`, `quality_criteria` and `validation.semantic_rules` where needed; JSON Schema remains authoritative. Treat TDD as descriptive test-first guidance across implementation and testing, not as a separate phase by default. Submit config through the reviewed configuration proposal workflow; never write config directly.

Use a phase-oriented config layout: each phase owns its components under
`.hive-config/phases/<phase-name>/` (`phase.yaml`, `schema.json`, `fields.yaml`,
`delta-policy.yaml`, `template.md`, optional `artifacts/`). Put the project
knowledge artifact configuration under `.hive-config/knowledge/`, at the same
level as `.hive-config/phases/`, not inside it. Shared project-wide
context lives under `.hive-config/shared/` and is stored separately from phase
context (`master/context/shared.json` vs `master/context/phases/<phase>.json`).
Each artifact declares its own output paths in `phase.yaml`.

An existing artifact-only project can explicitly request workflow opt-in.
Propose the independent workflow files and a `project.workflow` update to its
existing project descriptor together, preserving existing fields and artifacts;
the same review and guarded apply rules apply. No opt-in occurs automatically.

Project workflow phases are distinct from artifact phases. A phase can depend
on other phases and contain multiple artifact configuration references, each
with outputs and its own gates and acceptance; phase-level gates and acceptance
also apply. All outputs and criteria must pass against permitted evidence,
and an authorized human must approve the exact snapshot. A change to relevant
configuration, outputs, evidence or dependencies invalidates approval. Projects
without `project.workflow` retain existing artifact behavior.

Configuration, schema and policy changes use the separate
[configuration proposal workflow](workflow/configuration.yaml), not artifact
CR/delta. Review binds a human approval to exact proposed content, target bases
and complete validation dependencies. Apply requires verified authority,
guards, isolation, durable atomic installation or full recovery and durable
reconciliation; otherwise stop. See the
[project phase workflow](workflow/project-phases.yaml). These declarative
contracts and static tests do not prove agent execution, permissions,
isolation, atomicity or recovery; criteria are not commands and are never run.

The installed framework contains no project descriptor, phase definitions, field policies, templates, or source and strategy registries. Create the files your project needs under `.hive-config/` using the packaged [catalog](config-definitions/catalog.yaml) as the authoritative configuration reference and [invariants](config-definitions/invariants.yaml) for safety constraints. At minimum, define the project configuration root and output boundaries, the schemas and phases you will use, field-resolution policies, and any source or strategy registrations required by those phases. The two knowledge defaults are editable inputs for a knowledge phase, not a substitute for defining that phase or its policies.

Validate that output boundaries are distinct and non-nested, paths and targets satisfy the catalog, and only documented placeholders are used. External output requires explicit configuration and actual platform permission. Configure bounded attempts and validate field and phase limits. A source or strategy registration never grants access; MCP use also requires its allowlist and actual platform permission. Never put credentials or secrets in configuration, evidence, prompts, outputs or checkpoints.

## Onboarding and resolution

Invoke [getting-started](skills/getting-started/SKILL.md) to gather knowledge one section and focused question at a time. First bootstrap must not depend on the absent knowledge master. Resolve from allowed sources, validate each field, and record safe evidence. Missing or conflicting evidence blocks the field and sets `needs_human`; ask for clarification, never invent a value. A schema-optional field may be omitted only after human confirmation, no unresolved conflict and schema validation. Required fields and conflicts cannot be skipped.

Persist safe progress under `~temp/<user-scope>/<run-id>/` only with verified durable checkpoint and recovery capabilities. Resume from the validated checkpoint in the same user scope and field, preserving unaffected resolved fields; ask the human to choose among matching runs. Check config and schema drift, block affected fields for review, and do not reconstruct missing state from chat or replay an uncertain action. The [lifecycle contract](workflow/lifecycle.yaml) defines the details.

## Review, apply and recovery

`master/` holds the sole current authoritative JSON or YAML state; `changes/` holds change requests (CRs) and deltas, and `generated/` holds derived Markdown. A draft or delta is not a master. For first creation use the explicit absent-master base; updates use the current revision. Onboarding existing knowledge proposes a new CR/delta, never overwrites it directly.

Present the immutable delta snapshot to an authorized human for approval. Recheck approval, bases and all validation dependencies; validate the entire candidate including schema, references and cross-field rules. Conflicts or changed bases stop the apply and require a new delta and approval. Before writing, verify permissions, isolation, guarded atomic apply or full recovery, durable operation records and safe CR updates as required by [publish](workflow/publish.yaml). If any capability is unknown, stop and ask a human or obtain a suitable verified tool. On failed or interrupted apply, inspect durable evidence and reconcile the actual outcome under the required guards; never claim success or blindly reapply an uncertain write.

Build Markdown only on request from the current validated master and configured template, not from a draft. Ignore `/generated/` and `/~temp/` in the project's ignore configuration; refuse tracked Markdown outside the diagrams boundary or uncertain tracking and do not alter the Git index automatically. Apply does not automatically build or clean up. After verified apply, optionally record stable provenance outside master in `changes/provenance.json`; it maps each master path to artifact identity, resulting revision, applied CR/delta, digest and operation. Cleanup is only on request or under an explicit policy, with verified isolation: retain incomplete CR phases, unapplied deltas, and CRs referenced by a master provenance record. Never infer eligibility from master text or a missing record. Delete only eligible changes and leave master unchanged. Hive never automatically makes a Git commit.

### Diagram companions

A master can link to a Mermaid diagram without carrying it inline: the schema holds a `diagramRef` {id, title, path, format, digest} and the diagram itself lives in a tracked Markdown companion under the `diagrams/` boundary (phase template `diagrams/{artifact_slug}/{diagram_id}.md` by default). Copy the reusable [diagramRef snippet](defaults/diagram-ref.schema.json) into the project schema `$defs` to opt in. Companion changes are drafted at a per-delta staging path under `changes/`, reviewed and approved together with the master delta that changes the reference, and applied all-or-none with it; the reference digest is the SHA-256 of the companion's exact bytes, and generated Markdown may link to a companion but never inlines its content.

## Tests and limitations

From the project root, install the Node.js dependencies and run:

```sh
npm install
npm test
```

The runtime and tests are TypeScript; `npm run typecheck` runs `tsc --noEmit`, and `npm test` runs both test files through `tsx`.

These tests check declarative files, local links and the Node runtime, not actual agent behavior, tool permissions or atomicity. Agent conformance is a separate Task 7 activity; unavailable capabilities remain unverified.