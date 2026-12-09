# Party tools

Contract for tools that let primary agent sessions form a party and coordinate within it.
Each tool is specified in [schemas/tools/](schemas/tools) in MCP tool shape: `name`, `description`, `inputSchema`, and `outputSchema`, all JSON Schema.
The shared shapes are [Party](schemas/tools/party.schema.json) and [Member](schemas/tools/member.schema.json).
This document describes the behavior the schemas cannot express.

> **Status:** draft.

## Tools

| Tool | Who | Purpose |
| --- | --- | --- |
| [`form`](schemas/tools/form.json) `({ name, objective? })` → Party | Any session not in a party | Form a party; the caller becomes its lead. |
| [`join`](schemas/tools/join.json) `({ name, agent, message, model? })` → Member | Lead | Start a new session as a member, working on `message`. |
| [`message`](schemas/tools/message.json) `({ to, text, mode? })` → `{ delivered }` | Member | Message one member, the lead, or all members. |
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
- `join` starts a new top-level session running the agent with its configured permissions and model.
  Adding existing sessions is not supported yet.
- `message` on `join` is required and delivered as the new member's first party message, so it starts working.
  It is plain text, like any other message; the plugin has no task or ticket concept.
- A new member runs with its agent's configured permissions, which may be broader than the lead's.
  Like subagents, this is governed by the permissions on the party tools: whoever may call `tinyparty_join` may start that agent.
- Removing a member or disbanding the party ends membership only. Sessions are never deleted or aborted.
  The party is told who left.

## Messages

- Delivered as a user turn framed `[party {party} from {member}]`, followed by the text.
  A system reminder tells party members what the frame means and how to reply.
- `to` is a member name, `lead`, or `all` (every member except the sender).
- `mode` follows OpenCode delivery semantics:
  `queue` (default) after the target's current turn, waking it if idle;
  `steer` at its next model call; `interrupt` aborts its run first; `park` without waking it.
- Messages to sessions outside the party are refused.
