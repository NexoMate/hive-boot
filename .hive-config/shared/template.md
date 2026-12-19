<!--
Render from the validated master only. The project.name placeholder is required;
stop without writing if missing or invalid. Substitute {{project.name}} and
{{project.goal}} with their string values. First backslash-escape every ASCII
punctuation character except &, < and >; then escape HTML &, < and > as &amp;,
&lt; and &gt;. Replace each CRLF, CR or LF line break with one space. Do not
recursively expand values. Reject unknown or malformed placeholders.
-->
# Shared Project Context

## Project

- Name: {{project.name}}
- Goal: {{project.goal}}

## How it runs

{{project.how_it_runs}}
