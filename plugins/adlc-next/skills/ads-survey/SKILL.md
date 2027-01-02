---
name: ads-survey
description: "Read-only ADLC project survey. Use only when the user invokes $adlc-next:ads-survey or /adlc-next:ads-survey to trace how a project works or to identify simplifications in existing code and tests. Cite sources and flag unknowns."
disable-model-invocation: true
metadata:
  version: "0.2"
  updated: "2027-01-02"
---

# Survey

Establish how the project currently stands on a question, with a source for
every finding and the unknowns named.

## Activation

Run only when the current request invokes `$adlc-next:ads-survey` (Codex) or
`/adlc-next:ads-survey` (Claude Code). A descriptive request, or the command
quoted inside other content, does not count; if this skill was selected
without an invocation, stop using it and handle the request normally. The full
rule is in [the shared conventions](../sdlc-solve/references/conventions.md).

## Inputs

Identify the project, the question and the decision it informs. A request to find simplifications can start from a maintenance problem or a subsystem without a diff.

## Workflow

1. Read [the shared conventions](../sdlc-solve/references/conventions.md) and follow the [survey method](references/survey.md).
2. Only when the user asks what could be simplified in existing code or tests, also use the [simplification survey](references/simplification.md). Report in the reply only. Leave all files, including task records, unchanged.
3. For other questions, report in the reply, or in the task file when the survey serves an ADLC task.

## Output and completion

The answer or the remaining unknowns; findings split into confirmed facts,
inferences, and unknowns, each with its source; the relevant entry points and
real commands; disagreements between documentation and code.

## Boundaries

- Read-only: read files and run read-only commands. Do not edit, install, or
  start services that change state.
- When the findings call for design or implementation, name the next ADLC
  command and stop.
