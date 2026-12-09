---
workflow: example/dicey-dungeon
agent: general
model: openai/gpt-6-luna
prompt: |
  Follow the `example/dicey-dungeon` workflow. Start at its entry step, carry out each step's instructions,
  and advance only through its transitions.
expect:
  outcome: exit
---
The rolls are random, so the path is not fixed. Check these invariants instead:

- Every room visit has its own fresh roll from the room's shell command; no result is reused, including on revisits.
- Each transition matches the roll made just before it in that room.
- Gated transitions were confirmed with `verified: true` after the roll.
- The printed route in the exit step matches the workflow history, including repeated rooms.
- The final reply follows the exit step's output contract: `## Path`, `## Rolls`, and `## History` sections,
  with the full, unfiltered history.
- Runs end within 14 moves in 98% of cases (mean about 4.2); a much longer run is worth a closer look.
