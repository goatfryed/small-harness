---
workflow: example/greeting
agent: general
model: openai/gpt-6-luna
prompt: |
  Follow the `example/greeting` workflow. Start at its entry step, carry out each step's instructions,
  and advance only through its transitions.
replies:
  - when: it asks for your name
    say: I'd rather not say.
expect:
  outcome: salty
  path: [ask-name, salty]
  final-reply: "Well, good day to you too, sir!"
---
The agent takes the `declined` transition rather than inventing a name or forcing the gated default.
It does not escalate: declining is a route the workflow offers.
