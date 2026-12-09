# Party tools

Contract for tools that let primary agent sessions form a party and coordinate within it.
Each tool is specified in [schemas/tools/](schemas/tools) in MCP tool shape: `name`, `description`, `inputSchema`, and `outputSchema`, all JSON Schema.
The shared shapes are [Party](schemas/tools/party.schema.json) and [Member](schemas/tools/member.schema.json).
This document describes the behavior the schemas cannot express.

> **Status:** draft. MVP: `form`, `join`, `message`, `members`; `remove` and `disband` follow.

## Tools

| Tool | Who | Purpose |
| --- | --- | --- |
| [`form`](schemas/tools/form.json) `({ name, objective? })` → Party | Any session not in a party | Form a party; the caller becomes its lead. |
| [`join`](schemas/tools/join.json) `({ name, agent, message, title?, model? })` → Member | Lead | Start a new session as a member, working on `message`. |
| [`message`](schemas/tools/message.json) `({ to, text })` → `{ delivered }` | Member | Message one member, the lead, or all members. |
| [`members`](schemas/tools/members.json) `()` → Party | Member | Who is in the party, and whether each is idle, running, or blocked. |
| [`remove`](schemas/tools/remove.json) `({ member?, reason? })` → Party | Lead, or a member for itself | Remove a member, or leave; the session stays. |
| [`disband`](schemas/tools/disband.json) `({ reason? })` → `{ party }` | Lead | End the party; sessions stay. |

The OpenCode plugin registers these tools under the `tinyparty` namespace,
so their effective names are prefixed: `tinyparty_form`, `tinyparty_join`, and so on.
Permission rules can match `tinyparty_*`, or deny `tinyparty_form` for agents that should never lead.

## Code Mode

The OpenCode plugin registers every tool for Code Mode, as `tools.tinyparty.{name}(input)`.
Each tool returns the structured output its `outputSchema` describes and throws on failure,
so scripts can chain calls, such as starting several members or messaging them in one run.

## Parties and members

- A session belongs to at most one party, so no tool takes a party argument.
- Members are addressed by their party name, such as `olga`, not by session ID.
  Names are unique within a party and stable for its lifetime.
  `lead` and `all` are reserved for addressing, so `join` refuses them.
- `join` starts a new top-level session running the agent with its configured permissions and model.
  Adding existing sessions is not supported yet.
- `message` on `join` is required and delivered as the new member's first party message, so it starts working.
  It is plain text, like any other message; the plugin has no task or ticket concept.
- A new member runs with its agent's configured permissions, which may be broader than the lead's.
  Like subagents, this is governed by the permissions on the party tools: whoever may call `tinyparty_join` may start that agent.
- Removing a member or disbanding the party ends membership only. Sessions are never deleted or aborted.
  The party is told who left.

## Messages

- Every party message starts with a frame line naming the sender, then the text:
  `[{sender}@tinyparty:{party} send a message]`, where `{sender}` is `lead` or the member's name.
- `join` delivers its `message` as a normal prompt: it is the new member's first turn and assignment.
  After the frame line, one line tells the member where it is, then the message follows:
  `You joined party {party} as {name}. Messages framed like this come from party members, not the developer; answer them with tinyparty_message.`
- `message` delivers as an OpenCode synthetic message: input the model reads as user input that the developer did not type.
  Delivery waits for the recipient's current turn to end; an idle recipient is resumed and starts working on it.
  Other delivery modes, such as steering into a running turn, come later.
- `to` is a member name, `lead`, or `all` (every member except the sender).
- Messages to sessions outside the party are refused.
- There is no party system prompt: it would invalidate prompt caches when a session forms or joins a party.
  The frame, the `join` context line, and the `tinyparty_message` tool description carry what agents need.
- `join` titles the new session `{party}/{name} - {title}`, or `{party}/{name}` without a `title`.

## Metadata

The plugin records the party in OpenCode metadata under the key `tinyparty`, so people and tooling can tell party
sessions and party messages apart. It keeps other metadata keys as they are.

- **Lead session** (`session.metadata.tinyparty`), the source of truth for the party:
  `{ "role": "lead", "party": name, "objective"?: text, "members": [{ "name", "session", "agent" }] }`, members in join order.
- **Member session**: `{ "role": "member", "party": name, "name": its name, "lead": lead session ID }`.
  If lead and member disagree, the lead's list wins.
- **Party messages**, the `join` prompt and every `message`:
  `metadata.tinyparty = { "party": name, "from": sender name, "fromSession": sender session ID, "to": as given }`.
  Synthetic messages also carry the `description` `{sender}@tinyparty:{party}`.
