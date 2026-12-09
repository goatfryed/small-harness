# Development

## Layout

One package, `@small-harness/tiny-flow-opencode`, that works as a CLI and as an OpenCode plugin:

| Part | Content | Package entry |
| --- | --- | --- |
| [spec](../spec) | The contract: workflow and tool JSON Schemas, tool behavior, and examples. | `@small-harness/tiny-flow-opencode/schemas/*`, `@small-harness/tiny-flow-opencode/examples/*` |
| [src/core](../src/core) | Workflow parser and run engine. | `@small-harness/tiny-flow-opencode/core` |
| [src/cli](../src/cli) | The `tf` command line (also `tiny-flow`): validation and Markdown export. | `bin: tf, tiny-flow` |
| [src/opencode](../src/opencode) | OpenCode plugin providing the workflow tools. | `@small-harness/tiny-flow-opencode` (main entry) |

## Commands

```sh
bun install
bun run tf validate path/to/workflow.yaml
bun run tf export path/to/workflow.yaml
bun test
bun run typecheck
```

Tests compare the examples with their checked-in `workflow.md`; re-export them after changing the renderer.

## Scenarios

[Scenarios](../spec/scenarios.md) describe agent runs of the examples and what a verifier checks.
