# tiny-tickets

Package `@small-harness/tiny-tickets`; CLI `tt` (or `tiny-tickets`).

A kanban board of markdown files.
Tickets are plain markdown files with frontmatter; tiny-tickets lists them by status, moves them, and tracks dependencies.
People read and edit the same files anywhere, such as in Obsidian.

> **Status:** draft. Nothing is implemented; the tool contract is being shaped.

## Concepts

- **Ticket:** a markdown file ending in `.tt.md`, with frontmatter carrying at least `type` and `status`,
  and optionally `dependencies`, `blocks`, and `assignee`.
  The body is yours; tiny-tickets does not own or rewrite it.
- **Status:** a board column. Any status can move to any other.
  What statuses mean belongs to your skills or workflows, not to tiny-tickets.
- **Dependencies:** a record of the tickets a ticket depends on.
- **Blocks:** active locks a ticket holds on others. A ticket is blocked while another lists it in `blocks`;
  task processing assesses a block's effect and lifts it.

## Packages

- **Core:** ticket loading and queries. No OpenCode dependency.
- **MCP server (`tt mcp`):** exposes the core operations as MCP tools over stdio, such as through `bunx`.
  It is a thin adapter over the core, so an OpenCode plugin can wrap the same core if MCP falls short.

## Documentation

- [Tool contract](spec/tools.md): the ticket tools and their behavior.
