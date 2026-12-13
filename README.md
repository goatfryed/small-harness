# small-harness
**WIP**

A small framework for better harnesses (maybe.).
Contains tiny tools for your agent harness.

| Project | Purpose |
| --- | --- |
| [`@small-harness/tiny-flow-opencode`](./tiny/flow/README.md) | progessive disclosure workflows for agents |
| [`@small-harness/tiny-party-opencode`](./tiny/party/README.md) | sibling primary sessions for break-outs |
| [`@small-harness/tiny-ticket`](./tiny/ticket/README.md) | minimal markdown ticketing tools |
| [`@small-harness/smh`](./small/cli/README.md) | CLI views over the tiny tools, such as ticket trees |

A Bun workspace: run `bun install`, `bun run test`, and `bun run typecheck` at the root.
Packages are independently versioned and publishable; for now they all carry `0.0.0-develop`.
