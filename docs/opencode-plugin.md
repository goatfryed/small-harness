# OpenCode plugin

The plugin registers the [workflow tools](../spec/tools.md) under the `agentflow` namespace,
such as `agentflow_workflow_start`.

## Setup

Add agentflow as a git dependency and load the plugin from `node_modules`:

```sh
bun add github:goatfryed/agentflow       # pin a ref with #<commit or tag>
```

```jsonc
// opencode.jsonc
{ "plugins": ["./node_modules/agentflow"] }
```

A local checkout works too: `{ "plugins": ["/path/to/agentflow"] }`.

## Workflows

Workflows load from `.agents/workflow/{id}/workflow.yaml` in the directory OpenCode runs in.
They must resolve inside that directory, including through symlinks.

Option `workflows` registers further workflow files by id.
Paths are relative to the project directory, and mapped ids take precedence.

```jsonc
{
  "plugins": [{
    "package": "./node_modules/agentflow",
    "options": { "workflows": { "example/greeting": "vendor/greeting/workflow.yaml" } }
  }]
}
```

## Behavior

- `/flow-print` sends its arguments to the agent and requests the workflow diagram at the end of the response.
- Runs are stored per session in the plugin's storage; a subagent has its own run.
- While a run is active, each model request carries a short reminder of the workflow and step,
  so the agent can reread the instructions after compaction.
- When a workflow file changes, runs move to the new version; see [workflow changes](../spec/tools.md#workflow-changes).
- `agentflow_escalate` records the escalation and tells the agent to end its turn with it,
  so the reply reaches the calling agent or the user.
