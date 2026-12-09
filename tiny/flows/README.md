# agentflow

Workflows for agents, defined in `workflow.yaml`.
Agents follow them step by step through tools, or read them as a whole from a generated `workflow.md`.

> **Status:** pre-release prototype.
> The format, tool contract, and plugin may change without notice.

## Runtime integration

- **OpenCode:** the plugin gives agents the `agentflow_*` tools to follow a workflow step by step.
  See [OpenCode plugin](docs/opencode-plugin.md).
- **Other runtimes:** agents read the generated `workflow.md`; export it with the CLI.

## CLI

```sh
bunx github:goatfryed/agentflow validate path/to/workflow.yaml        # schema and parser rules
bunx github:goatfryed/agentflow export path/to/workflow.yaml          # writes path/to/workflow.md
bunx github:goatfryed/agentflow export --check path/to/workflow.yaml  # fails if workflow.md is missing or stale
```

With agentflow as a dependency, use `bunx agentflow`.

## Documentation

- [Workflow format](docs/workflow-format.md): `workflow.yaml` and the generated `workflow.md`.
- [OpenCode plugin](docs/opencode-plugin.md): setup and behavior.
- [Tool contract](spec/tools.md): the workflow tools and their behavior.
- [Development](docs/development.md): layout, tests, and scenarios.
