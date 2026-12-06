# Workflow tools

Draft contract for tools that let an agent follow a workflow step by step, instead of reading the whole `workflow.md`.
Each tool is specified in [schemas/tools/](schemas/tools) in MCP tool shape: `name`, `description`, `inputSchema`, and `outputSchema`, all JSON Schema.
`inputSchema` can be passed directly as `input` to an OpenCode tool registration.
The shared shapes are [StepInfo](schemas/tools/step-info.schema.json) and [StepContext](schemas/tools/step-context.schema.json),
which wraps a StepInfo with the workflow's id, name, description, and global instructions.
This document describes the behavior the schemas cannot express.

Execution flows, where several nodes are active and move on automatically once accepted, are a separate flow type with their own spec, not covered here.
`escalate` and `history` are meant to be shared by both types.

## Tools

| Tool | Purpose |
| --- | --- |
| [`workflow_start`](schemas/tools/workflow_start.json) `({ workflow, step? })` → StepContext | Start a workflow in this session and get its global instructions and first step in detail. |
| [`workflow_current`](schemas/tools/workflow_current.json) `()` → StepContext | The current step with its full instructions, and the workflow's global instructions. |
| [`workflow_steps`](schemas/tools/workflow_steps.json) `({ from?, lookahead? })` → StepInfo[] | All steps, or a step and the steps reachable from it, without instructions. |
| [`workflow_transition`](schemas/tools/workflow_transition.json) `({ transition, verified?, evidenceAbstract? })` → StepInfo | Leave the current step through a transition and get the step you enter. |
| [`escalate`](schemas/tools/escalate.json) `({ escalationAbstract })` → `{ step, next }` | Escalate when the current step cannot be continued as instructed. |
| [`history`](schemas/tools/history.json) `({ step? })` | The path taken so far, including escalations. |

The OpenCode plugin registers these tools under the `agentflow` namespace,
so their effective names are prefixed: `agentflow_workflow_start`, `agentflow_escalate`, `agentflow_history`, and so on.
Permission rules can match `agentflow_*` for all tools or `agentflow_workflow_*` for the workflow-specific tools.
This document and the tool files use the short names.
Agents refer to workflows as `@agentflow:workflow:{workflow-id}`.
For `@agentflow:workflow:objective/plan`, pass `objective/plan` to `workflow_start`; the full reference is also accepted.
Unregistered workflow files must resolve inside the real `.agents/workflow` root, including through symlinks.
Registered workflow paths are trusted.

## Runs

- A run is one execution of a workflow, bound to the session that started it.
  No tool takes a run or workflow argument except `workflow_start`.
  A subagent has its own session and therefore its own run.
- A run is **active** until it enters a final step, which **settles** it with the step id as the outcome.
  If the final step has transitions, the agent may still take them, and the run is active again.
- Settling is not the end of the work: the agent still carries out the final step's instructions and delivers the outcome.
- A run is **escalated** from an `escalate` call until its next transition.
- `workflow_start` fails while a run is active and not escalated, and replaces a settled or escalated run.
  Whether a run is settled or escalated is stored with it, so replacing it does not depend on its workflow file.
- Calls that change a run are processed one at a time per session.
  Serialization is per plugin instance and assumes the OpenCode host has one writer per session.

## Workflow changes

Runs store a hash of the canonical parsed workflow, excluding its hash.
Comments and YAML formatting changes do not migrate runs; exported Markdown uses a separate hash of the raw source.
Runs stored with the older raw-source hash migrate once when next loaded.
When the source changes, a run whose current step still exists migrates to the new version, preserving visits and recording the old and new hashes in history.
The detecting call returns the current step with full instructions and a notice to reread them and retry, without performing its requested operation.
`history` instead migrates and returns normally.
`escalate` migrates and records the escalation, returning its normal response with a notice to reread instructions when continuing.
Older runs without a hash adopt the current hash silently.
If the current step no longer exists, calls instruct the agent to escalate.
`history` remains available, and `escalate` records the escalation without migrating, returning the removed step's id.

## What the agent gets when

| Field | When it is returned |
| --- | --- |
| `summary`, `verify`, `transitions` | Always. |
| `delegation` | When specified; informative only, the engine does not dispatch. |
| `instructions` | On the first visit of a step, and from `workflow_current`. Never for a step the run is not in. |
| Workflow `instructions` | From `workflow_start` and `workflow_current`, with the step they return. |

A revisit returns only the summary; `workflow_current` gives the instructions again when the agent needs them.
In place of the omitted instructions, the active step carries `instructionsHint`,
a short note to call `workflow_current` if the instructions are no longer in the agent's context.
The OpenCode plugin also adds a system reminder naming the workflow and step for active, unsettled runs,
so the agent can reread instructions after compaction.
Reminder errors are logged and do not block the session request.
The reminder notes an escalation waiting for an answer.
If the current step is missing, it directs an un-escalated run to `escalate` instead of `workflow_current`.
If loading the workflow fails, it falls back to the generic reminder.
`workflow_steps` is for looking ahead, such as "where can I get from here, and from there?",
and keeps the overview small by leaving out instructions.
`lookahead` follows transitions forward; how the run got somewhere is in `history`.
`active` marks the step the run is in; `visits` tells the agent whether it has been in a step before.
A workflow has no other step states: the run is in exactly one step, and it is settled when that step is final.
Delegation may name an `agent`, `model`, and `prompt_template`.
The parser rejects unknown delegation keys to catch typos.
`agent: developer` marks a developer approval or decision.
The plain-text template may contain placeholders such as `{name}`; they are not interpolated.
Step `style` and workflow `styles` only affect exported Mermaid diagrams.
Style names must be built in or defined in `styles`, and definitions must be single-line text without semicolons or backticks.

## Gates

- A transition is **gated** if it has its own `verify`,
  or if it has `requireStepVerified` and its step has a `verify`.
- `requireStepVerified` comes from `require-step-verified` in the YAML.
  It defaults to true for the default transition and false for conditional ones, which are deliberate deviations.
  StepInfo always returns the resolved value, so the agent does not apply the default itself.
- A gated transition needs `verified: true`.
  Without it, the call is rejected with the gate text.
  The error tells the agent: if the checks hold, call again with `verified: true`;
  if the route still applies but a check fails, stay and fix the gap, or escalate;
  choose a different transition only if the facts behind the choice have changed.
  This keeps a failed gate from turning into a search for an ungated route.
  A rejected call does not change the run or the history.
- A final step's `verify` gates only transitions that require it.
  Without such transitions, it is advisory for whoever receives the outcome;
  to gate an outcome, put `verify` on the transitions into the final step.
- The tools do not judge the agent's check; they record it, with an optional `evidenceAbstract`.
  The abstract is one or two sentences naming the evidence, kept for later investigation alongside the agent's turns;
  it is not a full account.
  `history` makes the record visible to the agent, reviewers, and later hooks.

## Escalation

`escalate` is the agent's way to say "I cannot continue this step as instructed", instead of guessing or stopping silently.
Typical reasons: no transition applies, no evidence can be found for any gate,
or the instructions are unclear, contradictory, or impossible.

- The tool records an `escalationAbstract`, one or two sentences for tracking, and the run stays in the step, escalated.
- Once answered, the agent either continues the run, which clears the escalation with its next transition,
  or starts a workflow anew with `workflow_start`, which replaces the escalated run.
- The response tells the agent to end its turn and reply with the full escalation.
  The reply reaches whoever the agent works for: the calling agent for a subagent session, otherwise the user.
- The agent waits for an answer before continuing.

## Errors

Errors are returned as tool errors with a message the agent can act on:

| Situation | Message tells the agent |
| --- | --- |
| `workflow_start` while a run is active and not escalated | Which workflow is active, its current step, and to continue or escalate it first. |
| Unknown workflow or step id, including `history` with an unknown step | The known ids. |
| Invalid workflow id | Ids are segments of letters, digits, `_` and `-`, separated by `/`, such as `objective/plan`. |
| `workflow_start` on a workflow without entry steps | That it cannot be started. |
| `workflow_start` with a step that is not an entry step, or without `step` when there are several | The entry step ids. |
| `workflow_transition` with an unknown transition | The current step's transitions. |
| `workflow_transition` on a gated transition without `verified: true` | The gate text, and what to do: confirm, fix or escalate, and change routes only if the facts changed. |
| Any tool except `workflow_start` without a run | To start a workflow first. |
