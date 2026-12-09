# OpenCode session API for tiny-party

What the OpenCode V2 plugin API offers for parties, read from `@opencode/plugin` 2.4.x and `@opencode/client` 2.5.0 types
on 2026-12-09. Nothing here is tried against a running OpenCode yet.

| Party need | API |
| --- | --- |
| Start a member as a top-level session | `session.create({ agent, model?, title?, metadata?, location? })`; no `parentID` means not a child |
| Member's own permissions | `session.create` takes `permissions`; leaving it out should keep the agent's configured rules |
| First message, member starts working | `session.prompt({ sessionID, text, delivery?: "steer" \| "queue", resume? })` |
| Party message from another session | `session.synthetic({ sessionID, text, description?, metadata?, delivery?, resume? })` |
| Membership stored on sessions | `session.update({ sessionID, metadata })`; read back through `session.get`, as `SessionInfo.metadata` |
| Which session calls a tool | tool context: `sessionID` and `agent` |
| Wait for a member to go idle | `session.wait` (experimental) |
| End a member | `session.interrupt`, `session.update({ archived: true })`, `session.remove` |

Session metadata is a JSON object (`SessionMetadata`), so the party record fits in it directly.
