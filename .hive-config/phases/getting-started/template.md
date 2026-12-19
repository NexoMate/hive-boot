<!--
Render from the validated master only. Required placeholders are
project_summary and phases; each phase requires id, name, purpose, goal,
depends_on and acceptance. Stop without writing if required values are missing
or invalid. Escape content as plain text (no raw HTML/markdown injection).
Repeat the phase block once per phases array item in order; repeat depends_on
and acceptance blocks once per item. Reject unknown or malformed placeholders.
Do not execute template code.
-->
# Getting Started Context

## Project summary

{{project_summary}}

## Phases

{{#phases}}
- {{id}}: {{name}} — {{purpose}}
  - Goal: {{goal}}
  - Depends on: {{#depends_on}}{{.}}, {{/depends_on}}
  - Acceptance:
{{#acceptance}}
    - {{.}}
{{/acceptance}}
{{/phases}}
