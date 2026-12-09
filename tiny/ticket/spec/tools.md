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
| [`update`](schemas/tools/update.json) `({ ticket, status })` → TicketSummary | Set a ticket's status; more fields may follow. |
| [`assign`](schemas/tools/assign.json) `({ ticket, identity, steal? })` → TicketSummary | Assign or unassign a ticket; refuses to take it from someone else without `steal`. |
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

```yaml
# .tiny-ticket.yaml
paths:
  - docs/work/**
```

- Settings used by single tools, such as `statuses`, are described with those tools.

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
  [examples/board](examples/board) shows both layouts, run from that folder: `api-draft.tt.md` blocks `file-model/change.tt.md`,
  which keeps its notes beside it.

## Keys and links

- Tools take a **ticket ref**: a path, a key, a wikilink, or a key ending that tells the ticket apart,
  such as `adr-writing/change`. `.tt` and the brackets are optional, so `change`, `change.tt`, and `[[change.tt]]` are the same.
- Tools that change a ticket (`update`, `assign`, `link`) need a ref that resolves to exactly one ticket.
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
  `update` changes only the given fields; `assign` changes only `assignee`; `link` changes only `dependencies` and `blocks`.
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
- `assign` refuses to change an assignee to a different identity or to `null` unless `steal` is set,
  and names the current assignee in the error. Assigning the current assignee again changes nothing.
- The check and the write are not atomic across processes: two callers racing for an unassigned ticket can both succeed,
  and the later write wins. Coordinate assignment through one caller, such as a lead, when that matters.

## Statuses

- Statuses are board columns. Any status can move to any other; tiny-ticket attaches no meaning to them.
- Configuration lists the statuses in board order under `statuses`, each with its Mermaid classes and an icon,
  used by `tt export`:

  ```yaml
  statuses:
    idea:      { mmd-class: [idea], icon: "⚫" }
    proposed:  { mmd-class: [ready, attention], icon: "ℹ️" }
    ready:     { mmd-class: [ready], icon: "🔵" }
    running:   { mmd-class: [in_progress], icon: "🟠" }
    escalated: { mmd-class: [in_progress, escalation], icon: "🆘" }
    done:      { mmd-class: [done, attention], icon: "⚠️" }
    accepted:  { mmd-class: [done, confirmed], icon: "✅" }
    withdrawn: { mmd-class: [cancelled], icon: "🚫" }
  ```

- `check` reports statuses not in the list. A ticket with an unlisted or unreadable status still reads normally;
  `tt export` shows it without classes and with the icon `❔`.
- What a status means, and which moves make sense, belongs to skills or tiny-flow workflows.

### Mermaid classes

Built in for now; `tt export` writes these definitions at the end of every diagram.
Progress classes style the node; attention classes style its border and come after, so they win.

```
classDef idea fill:#1A1A1A,stroke:#777D89,stroke-width:2px
classDef ready fill:#1E2D3C,stroke:#6495C4,stroke-width:2px
classDef in_progress fill:#352719,stroke:#FF850A,stroke-width:2px
classDef failed fill:#3A1A1E,stroke:#B83A48,stroke-width:2px
classDef done fill:#1B3029,stroke:#2D936C,stroke-width:2px
classDef cancelled fill:#111111,stroke:#555555,stroke-width:2px,stroke-dasharray:4 4,color:#888888
classDef attention stroke:#E0B000,stroke-width:6px
classDef escalation stroke:#B83A48,stroke-width:6px
classDef confirmed stroke:#2D936C,stroke-width:6px
```

## CLI

`tt` runs in the working directory and reads its configuration like the tools.

- `tt mcp`: serves the tools over MCP stdio.
- `tt check [ref...]`: validates tickets, all of them without refs.
  Prints one line per finding, `{path}: {severity} {rule}: {message}`, and exits non-zero if any finding is an error.
  A ref that matches no ticket is an error with rule `missing-ticket`, such as a file not named `*.tt.md`.
  Rules as in [check](schemas/tools/check.json): unreadable or invalid frontmatter (`frontmatter`: missing frontmatter,
  `type` or `status` not a string, `dependencies` or `blocks` not a list of ticket wikilinks),
  `unknown-status`, `unknown-type` (only when `types` is configured), `missing-link`, `ambiguous-link`, `cycle`,
  and `block-without-dependency` (a warning).
- `tt export --root=<ref> [--format=md]`: writes the dependency tree of one ticket; see Export.

## Export

`tt export --root=<ref>` renders the root ticket and every ticket it depends on, transitively,
into one Markdown file beside the root: the root's path with `.tt` replaced by `.tree`,
such as `docs/work/x/objective.tt.md` → `docs/work/x/objective.tree.md`. It overwrites that file and prints its path.
`md` is the only format so far.

The file has a `#` heading with the root's title, a Mermaid flowchart, and a nested list.
The diagram starts with Mermaid frontmatter selecting the ELK layout, then `flowchart RL`:

```
---
config:
  layout: elk
---
flowchart RL
```


- **Nodes**: one per ticket.
  Remove `.tt` from each key, then choose its shortest whole-segment path ending
  unique among the exported keys; use the full key if no ending is unique.
  Replace characters other than ASCII letters and digits with `_`,
  then collapse each run of underscores to one underscore.
  Prefix the result with `tt_` so it cannot be interpreted as Mermaid syntax.
  If resulting IDs collide, lengthen each colliding ending by one segment and repeat.
  If full paths still collide after normalization, number every member of that group
  in key order, starting at zero immediately after `tt_` with no additional separator.
  Skip numbered IDs already used or reserved by a natural ID.
  The label is the title (or key without a title), then the status icon on its own line: `id("Title<br/>🟠")`.
  Each node links to its file: `click id "{path relative to the tree file}"`.
- **Edges** point from the prerequisite to the dependent, as in a plan:
  `dep -.-> dependent` for a dependency only, `dep --> dependent` when `dep` also blocks `dependent`.
  Dependencies that resolve to no ticket are left out.
- **Classes**: after nodes and edges, one `class id1,id2 {class}` line per class in use,
  then the built-in `classDef` lines.
- **List**: the root, then its dependencies nested below it, in stored order:
  `- {icon} [{title}]({relative path})`. A ticket already listed appears again only as its item, without children.
- Cycles are followed once; `check` reports them.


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
