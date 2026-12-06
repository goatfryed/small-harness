---
name: "Dicey dungeon"
description: |-
  Walk through a dungeon of dice rooms. In each room, roll a fresh die;
  the result picks the next door. Ends at the exit with the route you took.
  An example with conditional routes, loops, revisits, and gates.
generator-hash: 07a8382bf046
---

# Dicey dungeon

<!-- Generated from workflow.yaml. Edit the YAML and regenerate instead of editing this file. -->

Work through the steps by following their transitions:

1. Carry out the step's **Instructions**.
2. Choose the first transition under **Next** whose condition holds; otherwise take the default, the one without a condition.
3. Before you take it, check its gates against evidence, such as files, command output, or answers you received:
   the transition's own **Verify first** checks, and the step's **Verify** if the transition requires it.
   If your route applies but a check fails, stay in the step and fix it; if you cannot, report the blocker.
   Choose a different transition only if the facts behind your choice have changed.
4. Entering a **final** step settles the workflow, but your work is done only once you have carried out
   its **Instructions** and delivered the outcome, the step id. If it has transitions, you may continue from it.

Start:

- On enter the dungeon: start with **6 room** (`room-6`).

Outcomes: `exit`.

## Workflow instructions

These apply to every step.

Every roll is a fresh shell command run in the current room; never choose, reuse, or predict a result.
Keep your replies between rooms to one line: the room, the roll, and the door you take.

```mermaid
---
config:
    layout: elk
---
flowchart TB
    entry0(["enter the dungeon"]):::entry
    step0("6 room")
    step1("4 room")
    step2("3 room")
    step3(("Exit"))

    class step0 autonomous
    class step1 autonomous
    class step2 autonomous
    class step3 autonomous
    class step3 final

    entry0 --> step0
    step0 -->|"prime"| step2
    step0 -->|"six"| step3
    step0 -->|"default"| step1
    step1 -->|"one"| step2
    step1 -->|"two"| step1
    step1 -->|"three"| step0
    step1 -->|"four"| step3
    step2 -->|"one"| step0
    step2 -->|"two"| step1
    step2 -->|"three"| step3

    classDef autonomous fill:#1B3029,stroke:#2D936C,stroke-width:2px
    classDef final stroke-width:6px,stroke-dasharray:7 4
    classDef entry fill:#1A1A1A,stroke:#777D89
```

## Steps

### 6 room (`room-6`)

Roll a fresh six-sided die and take the matching door.

#### Instructions

Run `echo $((RANDOM % 6 + 1))` as a shell command and use its output as your roll.
Roll again on every visit; never reuse an earlier result.

#### Verify

Check before taking a transition that requires it:

You rolled a fresh die in this room with the command and are using that result.

#### Next

- **`prime`** if you rolled 2, 3, or 5: continue with **3 room** (`room-3`).
  Requires the step's **Verify**.
- **`six`** if you rolled 6: continue with **Exit** (`exit`).
  Requires the step's **Verify**.
- **`default`** *otherwise*: continue with **4 room** (`room-4`).
  Requires the step's **Verify**.

### 4 room (`room-4`)

Roll a fresh four-sided die and take the matching door.

#### Instructions

Run `echo $((RANDOM % 4 + 1))` as a shell command and use its output as your roll.
Roll again on every visit; never reuse an earlier result.

#### Verify

Check before taking a transition that requires it:

You rolled a fresh die in this room with the command and are using that result.

#### Next

- **`one`** if you rolled 1: continue with **3 room** (`room-3`).
  Requires the step's **Verify**.
- **`two`** if you rolled 2: continue with **4 room** (`room-4`).
  Requires the step's **Verify**.
- **`three`** if you rolled 3: continue with **6 room** (`room-6`).
  Requires the step's **Verify**.
- **`four`** if you rolled 4: continue with **Exit** (`exit`).
  Requires the step's **Verify**.

### 3 room (`room-3`)

Roll a fresh three-sided die and take the matching door.

#### Instructions

Run `echo $((RANDOM % 3 + 1))` as a shell command and use its output as your roll.
Roll again on every visit; never reuse an earlier result.

#### Verify

Check before taking a transition that requires it:

You rolled a fresh die in this room with the command and are using that result.

#### Next

- **`one`** if you rolled 1: continue with **6 room** (`room-6`).
  Requires the step's **Verify**.
- **`two`** if you rolled 2: continue with **4 room** (`room-4`).
  Requires the step's **Verify**.
- **`three`** if you rolled 3: continue with **Exit** (`exit`).
  Requires the step's **Verify**.

### Exit (`exit`)

Print your path through the dungeon.
Then, print your workflow run history.

This is a **final** step: entering it settles the workflow with outcome `exit`.

#### Instructions

If recorded workflow history is available, retrieve the full history of your traversal without filtering it.
Then reply with exactly these sections and nothing else:

## Path
One line: the rooms in order, including repeats, each with its roll, then `exit`.
Example: `6 room (4) → 4 room (2) → 4 room (4) → exit`

## Rolls
One line per roll, in order: the visit, the exact shell command you ran, and its raw output.
Example: `6 room, visit 1: echo $((RANDOM % 6 + 1)) → 4`

## History
The recorded history verbatim, in a `json` code block, or `not available` if there is no recorded history.
