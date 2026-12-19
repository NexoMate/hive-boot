<!--
Remove this instruction comment before substitution.
Render from the validated master only. Required placeholders are summary and
stakeholders; stop without writing if either is missing or invalid. Substitute
{{summary}} with the summary string. Repeat the block between
{{#stakeholders}} and {{/stakeholders}} once per stakeholder in array order;
{{.}} is the current string. For each value, first backslash-escape every ASCII punctuation
character except &, < and >; then escape HTML &, < and > as &amp;, &lt; and &gt;.
Replace each CRLF, CR or LF line break with one space. Do not recursively expand
substituted values. Reject unknown or malformed placeholders. This is a fixed
substitution policy: no code execution or template expressions are allowed.
-->
# Requirement

## Summary

{{summary}}

## Stakeholders

{{#stakeholders}}
- {{.}}
{{/stakeholders}}