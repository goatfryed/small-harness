---
type: change
status: running
assignee: { worker: "session:ses_abc123" }
needs:
  - "[[api-draft.tt]]"
---
# Define the file model

## Abstract

Decide how tickets map to files and how `create` names them.
Builds on the tool contract from [[api-draft.tt]].

## Requirements

- One Markdown file per ticket, marked by the `.tt.md` suffix.

## References

- [Issue #12](https://github.com/org/tiny-ticket/issues/12)
- [[file-model/notes]]: trial results
