---
name: "Greeting"
description: |-
  Greet the requester by name.
  A minimal example: one step that needs an answer, and two outcomes.
generator-hash: 8bad035feb82
---

# Greeting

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

- On greeting requested: start with **Ask for the name** (`ask-name`).

Outcomes: `reply`, `salty`.

```mermaid
---
config:
    layout: elk
---
flowchart TB
    entry0(["greeting requested"]):::entry
    step0("Ask for the name")
    step1(["Reply"])
    step2(["Salty reply"])

    class step0 autonomous
    class step1 autonomous
    class step1 final
    class step2 autonomous
    class step2 final

    entry0 --> step0
    step0 -->|"declined"| step2
    step0 -->|"default"| step1

    classDef autonomous fill:#1B3029,stroke:#2D936C,stroke-width:2px
    classDef final stroke-width:6px,stroke-dasharray:7 4
    classDef entry fill:#1A1A1A,stroke:#777D89
```

## Steps

### Ask for the name (`ask-name`)

Ask the requester for their name.

#### Instructions

Ask the requester what their name is, then end your turn and wait for the answer.
Do not guess a name or use one from earlier context.

#### Verify

Check before taking a transition that requires it:

The requester told you their name in a reply to your question.

#### Next

- **`declined`** if the requester answered without sharing their name: continue with **Salty reply** (`salty`).
- **`default`** *otherwise*: continue with **Reply** (`reply`).
  Requires the step's **Verify**.

### Reply (`reply`)

Greet the requester by name.

This is a **final** step: entering it settles the workflow with outcome `reply`.

#### Instructions

Reply with exactly this line, with their name in place of {requester}:
Howdy {requester}, how are you?

### Salty reply (`salty`)

Bid the requester a curt good day.

This is a **final** step: entering it settles the workflow with outcome `salty`.

#### Instructions

Reply with exactly this line:
Well, good day to you too, sir!
