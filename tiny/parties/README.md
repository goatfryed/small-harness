# tiny-parties

Package `@small-harness/tiny-parties-opencode`, formerly opencode-party-plugin.

Parties of primary agent sessions for OpenCode.
A party forms around an objective, its members talk within the party, and it disbands when done.

> **Status:** draft. Nothing is implemented; the tool contract is being shaped.

## Concepts

- **Party:** a named group of sessions with one lead, formed for an objective.
- **Member:** a primary (top-level) session in the party, running its own agent
  with that agent's configured permissions. No permission ceiling is inherited from the lead.
- **Lead:** the member that formed the party. Only the lead adds and removes others, and disbands.
- **Messages** reach members only within the party: to one member, to the lead, or to all.

Out of scope: child sessions (use subagents), task tracking (pass ticket references in messages).

## Documentation

- [Tool contract](spec/tools.md): the party tools and their behavior.
