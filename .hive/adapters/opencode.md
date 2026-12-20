# OpenCode adapter

## Invocation

The installer writes two thin native-format wrapper skills for the selected agent: `.opencode/skills/hive-artifact/SKILL.md` and `.opencode/skills/hive-getting-started/SKILL.md`. Each wrapper points to its canonical skill under `.hive/skills/`, its referenced contracts, and the selected project configuration root. Actual OpenCode discovery and loading of this location has not been verified; do not assume the wrappers are automatically active.

Manual invocation: open the project in OpenCode with verified workspace access and ask the agent to open the corresponding wrapper, then read the canonical [artifact](../skills/artifact/SKILL.md) (`.hive/skills/artifact/SKILL.md`) or [getting-started](../skills/getting-started/SKILL.md) (`.hive/skills/getting-started/SKILL.md`) skill, every referenced contract, and the selected project configuration. Confirm the files were read. If access is unavailable, provide the complete relevant contents in the prompt or stop.

## Capabilities

Verify the active OpenCode environment has authorized file and tool access, schema validation, durable checkpoints, human approval, and the guarded write and recovery capabilities required by the contracts. Verify source, tool and file permission for each operation; the prompt does not grant access.

## Unsupported

This adapter supplies no integration runtime, permission enforcement, cross-file atomicity, isolation, or crash recovery. Do not infer these from OpenCode instructions or the availability of a file-editing tool.

## Fail Closed

When a required capability, permission, guard, approval, or write outcome is unknown, stop and ask a human or use a suitable verified tool. Never assume atomic apply or blindly repeat an uncertain action. Agent conformance is evaluated separately.
