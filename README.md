# agentflow

Prototype for agents that follow workflows defined in `workflow.yaml`:
as generated `workflow.md` instructions, or step by step through tools in an OpenCode plugin.
It is a proof of concept for discussion and an interim bridge.

## Layout

One package, `agentflow`, that works as a CLI and as an OpenCode plugin:

| Part | Content | Package entry |
| --- | --- | --- |
| [spec](spec) | The contract: workflow and tool JSON Schemas, tool behavior, and examples. | `agentflow/schemas/*`, `agentflow/examples/*` |
| [src/core](src/core) | Workflow parser and run engine. | `agentflow/core` |
| [src/cli](src/cli) | The `agentflow` command line: validation and Markdown export. | `bin: agentflow` |
| [src/opencode](src/opencode) | OpenCode plugin providing the workflow tools. | `agentflow` (main entry) |

## Use in another project

Add it as a git dependency, then load the plugin from `node_modules`:

```sh
bun add github:goatfryed/agentflow       # pin a ref with #<commit or tag>
```

```jsonc
// opencode.jsonc
{ "plugins": ["./node_modules/agentflow"] }
```

The command line is then available as `bunx agentflow`, or without adding the dependency as `bunx github:goatfryed/agentflow`.
How OpenCode resolves a relative plugin path, and whether a git install works with this repository's SHA-256 object format,
still need to be checked in a first trial.

## Usage

```sh
bun install
bun run agentflow validate path/to/workflow.yaml        # checks schema and parser rules
bun run agentflow export path/to/workflow.yaml          # writes path/to/workflow.md
bun run agentflow export --check path/to/workflow.yaml  # fails if workflow.md is missing or stale
bun test
bun run typecheck
```

## workflow.yaml

Spec: [workflow.schema.json](spec/schemas/workflow.schema.json), a JSON Schema the examples reference for editor support.
Examples: [greeting](spec/examples/greeting/workflow.yaml), a minimal two-step workflow,
and [dicey-dungeon](spec/examples/dicey-dungeon/workflow.yaml), with conditional routes, loops, revisits, and gates.

| Key | Meaning |
| --- | --- |
| `name`, `description` | Workflow name and what it achieves. |
| `styles` | Mermaid class definitions to add or override for the exported diagram. |
| `steps.<id>.label` | Step title. |
| `steps.<id>.entry` | The workflow can start here. `true`, or a text naming the trigger, such as `request`. |
| `steps.<id>.final` | The workflow ends after this step; the step id is the outcome. |
| `steps.<id>.summary` | The gist of what the step does. |
| `steps.<id>.instructions` | Full instructions for the step. |
| `steps.<id>.delegation` | Informative `agent`, `model`, and `prompt_template` guidance; the engine does not dispatch. |
| `steps.<id>.style` | Mermaid class name overriding the default diagram style. |
| `steps.<id>.verify` | Done criteria: checks that must hold before taking a transition that requires them; see `require-step-verified`. |
| `steps.<id>.transitions.<transition>` | Where to go next. A plain value is the target step; `to` defaults to the transition's id. |
| `…transitions.<transition>.when` | When to take the transition, written to complete "if …". A transition without `when` is the default. |
| `…transitions.<transition>.verify` | Gate for this transition only, for example cleanup a conditional route requires. |
| `…transitions.<transition>.require-step-verified` | Whether the step's `verify` also gates this transition. Defaults to true for the default transition, false for conditional ones. |

`when` chooses the route; `verify` gates it.
If a `when` is false, the agent considers the next transition.
If a `verify` check fails, the agent stays in the step and fixes the gap or reports a blocker; it does not switch routes.
Conditional transitions are deliberate deviations, so by default the step's `verify` does not block them.

Text fields are plain text; use YAML multiline (`|`) for several lines.
Use `agent: developer` to mark a developer approval or decision.
Delegation prompt templates are plain text; placeholders such as `{name}` are not interpolated.
Diagram defaults distinguish current-agent work, delegated work, developer decisions, and entry/final states.
Use `style` and `styles` to select and define Mermaid classes.
Styles must be built in or defined in `styles`; definitions must be single-line text without semicolons or backticks.
The JSON Schema is strict: `agentflow validate` and editors report unknown keys, such as typos or renamed keys.
The parser behind `agentflow export` and the plugin ignores unknown keys except within `delegation`, where it rejects them to catch typos.
The converter only rejects input it cannot turn into working output:
missing `name`, values of the wrong kind, ids Mermaid cannot use, and transitions pointing to unknown steps.
`agentflow validate` checks both the JSON Schema and these rules; `agentflow export` only applies the rules.

The step fields are meant for different moments, for tooling that tells the agent one step at a time:

| Field | When the agent gets it |
| --- | --- |
| `summary` | Always, such as in overviews and when entering the step. |
| `instructions` | On the first visit of the step, and on explicit request. |
| `verify` | On the first visit, and repeated before leaving the step for confirmation. |

The generated `workflow.md` contains everything, since an agent reads it as a whole.

## Workflow tools

A draft contract for tools that let an agent follow a workflow step by step: [tools.md](spec/tools.md).
Refer to workflows as `@agentflow:workflow:{workflow-id}`, for example `@agentflow:workflow:objective/plan`.
Pass `objective/plan` to `agentflow_workflow_start`; the full reference also works.

The [OpenCode plugin](src/opencode/plugin.ts) is a prototype that implements them,
registered under the `agentflow` namespace, with the run logic in the [engine](src/core/engine.ts).

- Workflows load from `.agents/workflow/{id}/workflow.yaml` in the directory OpenCode runs in.
  Unregistered files must resolve inside that root even through symlinks; registered paths are trusted.
- Runs are stored per session in the plugin's `ctx.storage`.
- The session context includes a reminder to reread an active step's instructions if compaction removes them.
  It identifies escalations waiting for an answer and directs the agent to escalate if its current step was removed.
- Workflow changes migrate a run when its current step still exists; the agent must reread the instructions and retry.
  Escalation is still recorded immediately if it detects the change.
  Comments and YAML formatting alone do not trigger migration; exports still track raw source changes.
  If the current step was removed, the agent can escalate and start again.
- Load it from a project's `opencode.jsonc` by path, for example:

  ```jsonc
  { "plugins": ["/path/to/agentflow"] }
  ```

- Option `workflows` registers specific workflow files by id, in addition to `.agents/workflow`.
  Paths are relative to the project directory; mapped ids take precedence.

  ```jsonc
  {
    "plugins": [{
      "package": "/path/to/agentflow",
      "options": { "workflows": { "example/dicey-dungeon": "src/agentflow/spec/examples/dicey-dungeon/workflow.yaml" } }
    }]
  }
  ```

- `agentflow_escalate` records a short abstract and tells the agent to end its turn with the full escalation,
  so the reply reaches the calling agent or the user.

## workflow.md

- Frontmatter with `name`, `description`, and `generator-hash`, a short hash of the YAML used to detect stale Markdown.
- A short "how to follow" block: follow the instructions, choose a transition, verify against evidence, report the outcome.
- A Mermaid graph of entry points and steps, with final steps highlighted.
- One section per step: summary, **Instructions**, **Verify**, and **Next**.
  Conditional transitions come first; the default is marked *otherwise*.
