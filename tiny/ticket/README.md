# tiny-ticket

Package `@small-harness/tiny-ticket`; CLI `tt` (or `tiny-ticket`).

A kanban board of markdown files.
Tickets are plain markdown files with frontmatter; tiny-ticket lists them by status, moves them, and tracks dependencies.
People read and edit the same files anywhere, such as in Obsidian.

> **Status:** draft. Nothing is implemented; the tool contract is being shaped.

## Concepts

- **Ticket:** a markdown file ending in `.tt.md`, with frontmatter carrying at least `type` and `status`,
  and optionally `dependencies`, `blocks`, and `assignee`.
  The body is yours; tiny-ticket does not own or rewrite it.
- **Status:** a board column. Any status can move to any other.
  What statuses mean belongs to your skills or workflows, not to tiny-ticket.
- **Dependencies:** a record of the tickets a ticket depends on.
- **Blocks:** active locks a ticket holds on others. A ticket is blocked while another lists it in `blocks`;
  task processing assesses a block's effect and lifts it.
- **Hierarchy:** tickets belong to their folder's index ticket, or the nearest index above it.
  Dependencies and blocks are separate from this tree.

## Packages

- **Core:** ticket loading and queries. No OpenCode dependency.
- **MCP server (`tt mcp`):** exposes the core operations as MCP tools over stdio, such as through `bunx`.
  It is a thin adapter over the core, so an OpenCode plugin can wrap the same core if MCP falls short.

## Setup in OpenCode

Install `@small-harness/tiny-ticket` in the project, such as through a `link:` dependency to a checkout,
register its server, and configure where tickets live:

```jsonc
// .opencode/opencode.jsonc: `bun run` takes `tt` from node_modules/.bin, in the project directory
"mcp": { "servers": { "tinyticket": { "type": "local", "command": ["bun", "run", "tt", "mcp"] } } }
```

```yaml
# .config/tiny-ticket.yaml (or .tiny-ticket.yaml, tiny-ticket.config.yaml)
paths:
  - "docs/work/**"
index: [objective, task, change, spike]
```

Agents call the tools as `tinyticket_create` and `tinyticket_query`, or `tools.tinyticket.*` in Code Mode.

## Documentation

- [Tool contract](spec/tools.md): the ticket tools and their behavior.
