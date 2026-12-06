# Workflow format

A workflow is a `workflow.yaml` file.
Its schema is [workflow.schema.json](../spec/schemas/workflow.schema.json); reference it for editor support.
Examples: [greeting](../spec/examples/greeting/workflow.yaml), a minimal two-step workflow,
and [dicey-dungeon](../spec/examples/dicey-dungeon/workflow.yaml), with conditional routes, loops, revisits, and gates.

## Keys

| Key | Meaning |
| --- | --- |
| `name`, `description` | Workflow name and what it achieves. |
| `instructions` | Rules for every step, given together with the current step. |
| `styles` | Mermaid class definitions to override for the exported diagram. |
| `collaborators` | Named collaborator defaults. |
| `steps.<id>.label` | Step title. Defaults to the id. |
| `steps.<id>.entry` | The workflow can start here. `true`, or a text naming the trigger, such as `request`. |
| `steps.<id>.final` | Entering this step settles the workflow; the step id is the outcome. |
| `steps.<id>.summary` | The gist of the step. |
| `steps.<id>.instructions` | Full instructions for the step. |
| `steps.<id>.verify` | Done criteria that gate leaving the step; see below. |
| `steps.<id>.collaboration` | Array of collaborator names or objects. |
| `steps.<id>.transitions.<transition>` | Where to go next. A plain value is the target step; `to` defaults to the transition's id. |
| `…transitions.<transition>.when` | When to take the transition, written to complete "if …". Without `when`, it is the default. |
| `…transitions.<transition>.verify` | Gate for this transition only. |
| `…transitions.<transition>.require-step-verified` | Whether the step's `verify` also gates this transition. |

## Routes and gates

`when` chooses the route; `verify` gates it.
Conditional transitions are considered in order, the default last.
If a gate fails, the agent stays in the step and fixes the gap or escalates; it does not switch routes.

The default transition requires the step's `verify`.
Conditional transitions are deliberate deviations, so they do not, unless `require-step-verified: true`.
Entering a final step settles the run, so gate an outcome with `verify` on the transitions into it.

## Collaboration and diagram styles

A string names a collaborator; an object has `name`, optional `role`, `agent`, `model`, `prompt`, and `class`.
Workflow `collaborators` maps names to the same fields without `name`.
Fields merge from built-in defaults, workflow defaults, then the step object.
`role` can only be `subagent`; `agent` and `model` require that role after merging.
Without an `agent`, the acting agent chooses one.
Name non-subagent collaborators with a leading `@`.
Names found in `.opencode/agents/**/*.md` resolve to subagents with the name as agent id unless a role is specified.
The plugin uses the project directory; the CLI searches upward from each workflow for the nearest agent directory.
`@developer` and `@user` default to `human_loop`; `@requester` and `@parent` to `co_work`.
Other collaborators default to `subagent` class for subagents and `co_work` otherwise.

The diagram uses the highest collaborator class in this order:
`autonomous`, `subagent`, `co_work`, `human_loop`.
Steps without collaborators use `autonomous`; final steps also get `final`.
Entry nodes use `entry`.
Workflow `styles` overrides these definitions with one-line values without semicolons or backticks.

## Validation

The schema is strict: `agentflow validate` and editors report unknown keys.
The parser behind export and the plugin ignores unknown keys, except within collaborators,
and only rejects input it cannot turn into working output:
missing `name`, values of the wrong kind, ids Mermaid cannot use, and transitions to unknown steps.

## When the agent gets which field

| Field | With the tools | In `workflow.md` |
| --- | --- | --- |
| `summary` | Always. | Always. |
| `instructions` | On the first visit, and on request. | Always. |
| `verify` | Always, and repeated before leaving the step. | Always. |

## Generated workflow.md

- Frontmatter with `name`, `description`, and `generator-hash`, a hash of the YAML used to detect stale Markdown.
- A note not to edit the file, and a short "how to follow" block.
- A Mermaid graph of entry points and steps.
- One section per step: summary, **Collaboration**, **Instructions**, **Verify**, and **Next**,
  with conditional transitions first and the default marked *otherwise*.
