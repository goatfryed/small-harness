# Development

## Layout

One package, `agentflow`, that works as a CLI and as an OpenCode plugin:

| Part | Content | Package entry |
| --- | --- | --- |
| [spec](../spec) | The contract: workflow and tool JSON Schemas, tool behavior, and examples. | `agentflow/schemas/*`, `agentflow/examples/*` |
| [src/core](../src/core) | Workflow parser and run engine. | `agentflow/core` |
| [src/cli](../src/cli) | The `agentflow` command line: validation and Markdown export. | `bin: agentflow` |
| [src/opencode](../src/opencode) | OpenCode plugin providing the workflow tools. | `agentflow` (main entry) |

## Commands

```sh
bun install
bun run agentflow validate path/to/workflow.yaml
bun run agentflow export path/to/workflow.yaml
bun test
bun run typecheck
```

Tests compare the examples with their checked-in `workflow.md`; re-export them after changing the renderer.

## Scenarios

[Scenarios](../spec/scenarios.md) describe agent runs of the examples and what a verifier checks.
