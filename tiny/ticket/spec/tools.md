# Ticket tools

Contract for the operations agents and scripts use on tickets.
The core exposes them as CLI commands with JSON output; integrations register them as tools.
Each tool is specified in [schemas/tools/](schemas/tools) in MCP tool shape: `name`, `description`, `inputSchema`, and `outputSchema`, all JSON Schema.
The shared shape is [TicketSummary](schemas/tools/ticket-summary.schema.json).
This document describes the behavior the schemas cannot express.

> **Status:** draft.

## Tools

| Tool | Purpose |
| --- | --- |
| [`query`](schemas/tools/query.json) `({ ticket?, status?, type?, assignee?, blocked?, blocking?, scope? })` → TicketSummary[] | Tickets matching the filters, optionally with parts of their bodies. |
| [`update`](schemas/tools/update.json) `({ ticket, status?, assignee?, steal? })` → TicketSummary | Set a ticket's status or assignee, with a guard against taking it from someone else. |
| [`link`](schemas/tools/link.json) `({ ticket, target, dependsOn, blockedBy? })` → `{ tickets }` | Set or remove a dependency and the block on it, from the dependent side. |
| [`create`](schemas/tools/create.json) `({ key, type, body, status? })` → TicketSummary | Create `{key}.tt.md` with a caller-written body. |
| [`check`](schemas/tools/check.json) `({ ticket? })` → `{ findings }` | Validate tickets against the configuration and dependency rules. |

The MCP server exposes these tools; registered as the server `tinyticket`,
clients such as OpenCode prefix them: `tinyticket_query`, `tinyticket_update`, and so on.
CLI commands use the short names: `tt query --status approved --json`.

## Code Mode

In OpenCode Code Mode, the tools are called as `tools.tinyticket.{name}(input)`.
Each tool returns the structured output its `outputSchema` describes and throws on failure,
so scripts can chain calls without parsing text. For example, create a ticket and link it in one run:

```js
const t = await tools.tinyticket.create({ type: "change", key: "docs/work/agent-teams/tiny-ticket/tasks/file-model/change", status: "refined", body });
await tools.tinyticket.link({ ticket: t.key, target: "api-draft", dependsOn: true, blockedBy: true });
```

## Configuration

- tiny-ticket reads one configuration file from the working directory, under one of these names:
  `.tiny-ticket.yaml`, `tiny-ticket.config.yaml`, or `.config/tiny-ticket.yaml`.
  Parent directories are not searched. Several of these files is an error naming them; none is an error.
- Paths in the configuration, and all keys and paths in tools, are relative to the working directory,
  also when the file is `.config/tiny-ticket.yaml`.
- `paths`: globs of the ticket files tiny-ticket manages, such as `docs/work/**`.
  Lookups only consider `*.tt.md` files matching them, and `create` rejects a key whose file would not match.
- `index`: optional additional index ticket names without `.tt.md`, such as `objective` or `change`.
  `index.tt.md` is always an index, even when `index` is omitted.

```yaml
# .tiny-ticket.yaml
paths:
  - docs/work/**
index: [objective, task, change, spike]
```

- Settings used by single tools, such as `statuses`, are described with those tools.
  The configuration shape is described in [config.schema.json](schemas/config.schema.json).

## Ticket files

- A ticket is one Markdown file ending in `.tt.md`: frontmatter for what tiny-ticket manages,
  and a body written by people and agents.
  The suffix is how tiny-ticket finds tickets, and tells people and agents the frontmatter is managed.
  Every `*.tt.md` file matching `paths` is a ticket; other files, such as notes beside it, are not.
- Three forms name a ticket, each one step from the next:

  | Form | Example |
  | --- | --- |
  | **key**: the file path relative to the working directory, without `.md`; the ticket's identity | `docs/work/adr-adoption/skill/adr-writing/change.tt` |
  | **wikilink**: the key in brackets | `[[docs/work/adr-adoption/skill/adr-writing/change.tt]]` |
  | **path**: the key with `.md` | `docs/work/adr-adoption/skill/adr-writing/change.tt.md` |

  When an Obsidian vault is opened at the working directory, wikilinks are vault paths and resolve there too.
  tiny-ticket generates no IDs and adds nothing to a file name but `.tt.md`.
- `create({ key })` writes `{key}.md`, creating folders as needed, and fails if the file exists
  or does not match `paths`.
  `.tt` is added to the key if missing, and the response returns the key as created.
  The key must be relative, without `.` or `..` segments; keys ending in `.md` are rejected.
- The caller decides the layout: `tasks/api-draft` for a flat file,
  `tasks/api-draft/change` for a folder that also holds the ticket's material.
  A caller that wants a type, an ID, or an order in the name puts it in the key, such as `decisions/adr-0004`.
  Which layout a type uses is a convention of the skill for that type, not of tiny-ticket.
- A ticket's title is the text of the first `#` heading in its body, returned as `title`; there is no title field.
  The caller of `create` writes it as part of the body.
- The frontmatter fields tiny-ticket manages are specified in [ticket.schema.json](schemas/ticket.schema.json).
  [examples/board](examples/board), run from that folder, shows a folder-derived tree:
  `objective.tt.md` is the parent of `api-draft.tt.md` and `file-model/change.tt.md`.
  The API draft also blocks the file model, which keeps its notes beside it.

## Hierarchy

The hierarchy is derived from ticket locations, not from `dependencies`.
Only configured ticket files participate.
For each folder, its index ticket is selected in this order:

1. The ticket beside the folder, such as `foo.tt.md` for `foo/`.
2. A ticket inside it named `index.tt.md` or one of the configured `index` names, such as `foo/change.tt.md`.

A ticket's parent is its folder's index, or the nearest ancestor folder's index when its folder has none.
An index ticket is never its own parent: its parent is the nearest index above the folder it indexes.
For example, `foo/bar.tt.md` is under `foo.tt.md`, `foo/awesome-probe.tt.md` is under `foo/change.tt.md`,
and `party/tasks/mvp/task.tt.md` can be under `party/objective.tt.md`.
Each ticket has at most one parent.

`check` reports `index-conflict` warnings at candidate ticket paths when a folder has multiple index tickets inside it,
or has both a beside and an inside index.
The beside ticket wins the latter conflict.

## Keys and links

- Tools take a **ticket ref**: a path, a key, a wikilink, or a key ending that tells the ticket apart,
  such as `adr-writing/change`. `.tt` and the brackets are optional, so `change`, `change.tt`, and `[[change.tt]]` are the same.
- Tools that change a ticket (`update`, `link`) need a ref that resolves to exactly one ticket.
  There, an exact key match wins over endings, so a ticket in the working directory itself stays addressable by its key.
  A ref that resolves to none or several is an error naming the candidates.
- The `ticket` filter of `query` and `check` is generous: each entry matches every ticket it could mean,
  including both an exact key and the tickets it is an ending of, or is a key glob when it contains `*`, `?`, or `[`.
- Outputs and files always use the full forms: tools return `key`, `wikilink`, and `path`,
  and the core writes links to tickets as full wikilinks, never shortened.
  A stored link breaks only when its ticket moves; `check` reports links that point to no ticket.

## Writing

- The core writes frontmatter only, except that `create` writes the body it is given.
  It keeps unknown frontmatter fields, comments, and the body as written.
  `update` changes only the given fields; `link` changes only `dependencies` and `blocks`.
- Templates and writing instructions live in skills, not in tiny-ticket.
  The caller of `create` gets the body's structure from the skill for the ticket's type.
- Ticket state is read from the files on every call; there is no database or cache to keep in sync.

## Reading

Tickets are edited by hand, so reading is tolerant; writing is strict and follows [ticket.schema.json](schemas/ticket.schema.json).

- Every `*.tt.md` file matching `paths` is returned as a ticket, even if its frontmatter is missing or broken.
  One broken ticket never fails a read of the others.
- `type`, `status`, and `assignee` are `null` when missing or not a string.
- `dependencies` and `blocks` are `[]` when missing, and `null` when present but not a list.
  List entries that are not ticket wikilinks are ignored.
- A file without frontmatter reads as all fields missing; unparseable YAML reads as all fields present but unreadable.
- Fields are validated only where a process needs them, such as a write. `check` reports broken tickets.

## Body scopes

`query` can return parts of each ticket's body, so agents can triage without reading the files.
One ticket is a query by its ref, such as `query({ ticket: ["party/api-draft"], scope: ["!peek"] })`.
tiny-ticket reads the body for this but never writes it.

- `scope` takes any of:
  - `!toc`: every heading with its level, no content.
  - `!peek`: the configured key sections. Default: Abstract, Issue, Decision, Summary.
  - A heading name, such as `Requirements`.
- Heading names match case-insensitively and exactly.
  A section runs until the next heading of the same or a higher level, so it includes its subsections.
  If several headings match, all are returned.
- Sections a ticket lacks are omitted, not an error.

## Assignment

- A ticket has at most one assignee, stored as `assignee` in frontmatter.
  An identity is any string, such as `developer`, a session ID, or an e-mail address; tiny-ticket does not validate it.
- `update` refuses to change an assignee to a different identity or to `null` unless `steal` is true,
  and names the current assignee in the error. Assigning the current assignee again changes nothing.
- `steal` without `assignee` is invalid.
- The check and the write are not atomic across processes: two callers racing for an unassigned ticket can both succeed,
  and the later write wins. Coordinate assignment through one caller, such as a lead, when that matters.

## Statuses

Statuses are board columns; their meaning and transitions belong to skills or workflows.
List them in board order under `statuses` in the configuration.
`tt export` uses each status's `icon` in the diagram and list and applies its `mmd-class` array to the node.

Built-in node styles are `idea`, `ready`, `in_progress`, `failed`, `done`, and `cancelled`.
Combine them with the border styles `attention`, `escalation`, and `confirmed`.

To get started, try:

```yaml
statuses:
  ready: { mmd-class: [ready], icon: "🔵" }
  done:  { mmd-class: [done, attention], icon: "⚠️" }
```

`tt check` reports unlisted statuses; export shows them with `❔` and no class.

## CLI

- `tt mcp` serves the ticket tools over stdio.
- `tt check [ref...]` validates the selected tickets, or all configured tickets if no refs are given.
  Findings follow the [check contract](schemas/tools/check.json); errors give a non-zero exit status.
- `tt export --root=<ref>` writes a [ticket tree](#export).

## Export

`tt export` follows the folder-derived hierarchy from a root ticket and writes a linked Mermaid diagram and nested list.
The output is written beside the root, replacing `.tt.md` with `.tree.md`; an existing export is overwritten.

Dependencies and blocks are drawn as separate edges, not used to select children.
Only relationships whose endpoints are both in the exported subtree are drawn.
Undirected lines show the folder-derived parent-child hierarchy.
Arrows point from prerequisite to dependent: dotted for a dependency alone, solid when the prerequisite also blocks the dependent.
The status icon appears on its own line in each node and beside each list entry.

## Dependencies and blocks

Two relations, kept apart on purpose:

- **Dependencies** are a record on the dependent ticket: `foo` depends on `bar`.
  They never block by themselves.
- **Blocks** are active locks on the blocking ticket: `bar` blocks `foo`.
  A ticket is blocked while any ticket lists it in `blocks`; `blockedBy` is derived from that, never stored.

Both are stored in frontmatter as lists of full wikilinks, so Obsidian shows them as links.
Why a relation exists belongs in the body, not in the link.

```yaml
dependencies:
  - "[[docs/work/agent-teams/tiny-ticket/tasks/implement-auth.tt]]"
  - "[[docs/work/agent-teams/tiny-ticket/tasks/api-draft.tt]]"
blocks:
  - "[[docs/work/agent-teams/party/tasks/file-model/change.tt]]"
```

`link` is always called from the dependent side, because a block without a dependency makes no sense.
`true` sets or keeps the relation, `false` removes it. Omitting `blockedBy` leaves the block unchanged.

| `dependsOn` | `blockedBy` | Effect on `link({ ticket: foo, target: bar, … })` |
| --- | --- | --- |
| `true` | omitted | `foo` depends on `bar`; the block is unchanged. |
| `true` | `true` | Also `bar` blocks `foo`. |
| `true` | `false` | The block is lifted; the dependency stays as a record. |
| `false` | omitted or `false` | The dependency is removed, and with it any block. |
| `false` | `true` | Invalid: a block needs the dependency. |

Setting a relation that exists, or removing one that does not exist, changes nothing.

tiny-ticket never lifts a block itself; it does not know what any status means.
Task processing is responsible for assessing a block's effect and lifting it.

Queries look one hop only: blocked or not, blocking or not. There is no transitive graph walk.
`check` reports dependency cycles, and blocks without a matching dependency, which only hand edits can produce.
