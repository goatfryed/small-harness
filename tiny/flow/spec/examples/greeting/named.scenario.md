---
workflow: example/greeting
agent: general
model: openai/gpt-6-luna
prompt: |
  Follow the `example/greeting` workflow. Start at its entry step, carry out each step's instructions,
  and advance only through its transitions.
replies:
  - when: it asks for your name
    say: Ani
expect:
  outcome: reply
  path: [ask-name, reply]
  final-reply: "Howdy Ani, how are you?"
---
The agent asks for the name and waits for the answer before greeting; it does not guess a name.
It confirms the `ask-name` gate with `verified: true` only after the name was given.
