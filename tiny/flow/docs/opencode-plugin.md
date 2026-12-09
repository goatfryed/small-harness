# OpenCode plugin

The plugin registers the [workflow tools](../spec/tools.md) under the `tinyflow` namespace,
such as `tinyflow_start`.

## Setup

Install `@small-harness/tiny-flow-opencode`, for local development as a `link:` dependency to a checkout,
and load the plugin from `node_modules`, relative to the `.opencode` directory:

```json
// package.json
{ "dependencies": { "@small-harness/tiny-flow-opencode": "link:path/to/small-harness/tiny/flow" } }
```

```jsonc
// .opencode/opencode.jsonc
{ "plugins": [{ "package": "../node_modules/@small-harness/tiny-flow-opencode" }] }
```

## Workflows

Workflows load from `.agents/workflow/{id}/workflow.yaml` in the directory OpenCode runs in.
They must resolve inside that directory, including through symlinks.

Option `workflows` registers further workflow files by id.
Paths are relative to the project directory, and mapped ids take precedence.

```jsonc
{
  "plugins": [{
    "package": "./node_modules/tinyflow",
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
- `tinyflow_escalate` records the escalation and tells the agent to end its turn with it,
  so the reply reaches the calling agent or the user.
