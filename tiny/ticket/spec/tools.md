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
| [`query`](schemas/tools/query.json) `({ ticket?, status?, type?, assignee?, needing?, needed?, scope? })` → `{ tickets }` | Tickets matching the filters, optionally with parts of their bodies. |
| [`update`](schemas/tools/update.json) `({ ticket, status?, assignee?, steal?, needs? })` → TicketSummary | Set a ticket's status, roles, or needs, with a per-role guard against taking a role from someone else. |
| [`create`](schemas/tools/create.json) `({ key, type, body, status?, needs? })` → TicketSummary | Create `{key}.tt.md` with a caller-written body. |
| [`check`](schemas/tools/check.json) `({ ticket? })` → `{ findings }` | Validate tickets against the configuration and ticket rules. |

The MCP server exposes these tools; registered as the server `tinyticket`,
clients such as OpenCode prefix them: `tinyticket_query`, `tinyticket_update`, and so on.
CLI commands use the short names: `tt query --status approved --json`.

## Code Mode

In OpenCode Code Mode, the tools are called as `tools.tinyticket.{name}(input)`.
Each tool returns the structured output its `outputSchema` describes and throws on failure,
so scripts can chain calls without parsing text. For example, create a ticket that needs another:

```js
const t = await tools.tinyticket.create({ type: "change", key: "docs/work/agent-teams/tiny-ticket/tasks/file-model/change", status: "refined", body, needs: ["[[docs/work/agent-teams/tiny-ticket/tasks/api-draft.tt]]"] });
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
  The file model needs the API draft and keeps its notes beside it.

## Hierarchy

The hierarchy is derived from ticket locations, not from needs.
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
- `update` needs a ref that resolves to exactly one ticket.
  There, an exact key match wins over endings, so a ticket in the working directory itself stays addressable by its key.
  A ref that resolves to none or several is an error naming the candidates.
- The `ticket` filter of `query` and `check` is generous: each entry matches every ticket it could mean,
  including both an exact key and the tickets it is an ending of, or is a key glob when it contains `*`, `?`, or `[`.
- Outputs and files always use the full forms: tools return `key`, `wikilink`, and `path`,
  and `needs` inputs must be full wikilinks, never shortened.
  A stored link breaks only when its ticket moves; `check` reports links that point to no ticket.

## Writing

- The core writes frontmatter only, except that `create` writes the body it is given.
  It keeps unknown frontmatter fields, comments, and the body as written.
  `update` changes only the given fields.
- Templates and writing instructions live in skills, not in tiny-ticket.
  The caller of `create` gets the body's structure from the skill for the ticket's type.
- Ticket state is read from the files on every call; there is no database or cache to keep in sync.

## Reading

Tickets are edited by hand, so reading is tolerant; writing is strict and follows [ticket.schema.json](schemas/ticket.schema.json).

- Every `*.tt.md` file matching `paths` is returned as a ticket, even if its frontmatter is missing or broken.
  One broken ticket never fails a read of the others.
- `type` and `status` are `null` when missing or not a string.
- `assignee` is read as described under [Assignment](#assignment).
- `needs` is `[]` when missing, and `null` when present but not a list.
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

A ticket names who fills each of its roles, such as the worker or the acceptor, in `assignee`:
a map from role to value.
What roles mean, and what an unset role falls back to, belongs to skills or workflows.

- The allowed roles are listed under `roles` in the configuration, in the order `update` writes them.
  `update` and `query` refuse roles that are not listed, naming the role; without `roles`, no role is accepted.
- A value is any string, such as `session:ses_1` or `role:delegator`; tiny-ticket does not validate it.
- `update` writes `assignee` as a one-line flow map with quoted values, configured roles first:

  ```yaml
  assignee: { worker: "session:ses_1", acceptor: "role:delegator" }
  ```

- `update({ assignee })` merges per role: `{ worker: "session:ses_1" }` sets the worker,
  `{ worker: null }` clears it, and roles not named stay unchanged.
  When the last role is cleared, `assignee` is written as `null`.
  A stored map with comments inside it, or with values that are not strings, is refused rather than rewritten,
  so nothing written by hand is lost.
- Steal guard per role: to overwrite or clear a role that has a value, pass that role's current value in `steal`,
  such as `update({ ticket, assignee: { worker: "session:ses_2" }, steal: { worker: "session:ses_1" } })`.
  A missing or different value is refused, and the error names the role and its current value.
  Setting an empty role, or a role to its current value, needs no steal; the latter changes nothing.
  If any role is refused, nothing is written.
- `steal` without `assignee`, or with a role not named in `assignee`, is invalid.
- `query({ assignee })` filters by role value, such as `{ worker: ["session:ses_1"] }`; `null` in the list matches an unset role.
  All roles given must match.
- Tool outputs return `assignee` as the map, or `null` when no role is set.
- Reading is tolerant: a plain string `assignee`, the earlier single-assignee form, reads as `{ worker: "{string}" }`,
  and map entries whose values are not strings are ignored.
  tiny-ticket does not rewrite such a ticket until an `update` changes one of its roles.
- The check and the write are not atomic across processes: two callers racing for an unset role can both succeed,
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

`needs` links are drawn as separate edges, not used to select children.
Only relationships whose endpoints are both in the exported subtree are drawn.
Undirected lines show the folder-derived parent-child hierarchy.
Solid arrows point from the needed ticket to the ticket that needs it.
The status icon appears on its own line in each node and beside each list entry.

## Needs

A ticket stores `needs` as a list of full wikilinks to tickets whose output it needs, so Obsidian shows them as links.
A need does not gate starting the ticket.
Why a relation exists belongs in the body, not in the link.

```yaml
needs:
  - "[[docs/work/agent-teams/tiny-ticket/tasks/implement-auth.tt]]"
  - "[[docs/work/agent-teams/tiny-ticket/tasks/api-draft.tt]]"
```

`create` and `update` accept `needs` as an array of full wikilinks.
An update replaces the whole list; `[]` clears it and omitting it leaves the list unchanged.
Needed tickets can be in other folders, and a ticket can be needed by several others.

Results include `needs` entries with each needed ticket's `key` and `status`, one hop only.
A missing needed ticket has `null` status.
The `needing` and `needed` filters test link existence, not status.
Callers filter the statuses of needed tickets in Code Mode.
tiny-ticket gives statuses no meaning and never decides whether a need is met.
`check` reports the removed fields `dependencies`, `blocks`, and `blocked-by` as `unknown-field` errors.
