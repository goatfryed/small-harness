# Scenarios

A scenario describes one run of an example workflow by an agent, and what a verifier checks afterwards.
Scenarios live next to their workflow and its documentation: `examples/{workflow}/{name}.scenario.md`.
When a workflow's scenarios grow or need fixtures or tools, move them into a subfolder.

For now, scenarios are run ad hoc: a verifier agent starts the agent under test as a subagent and reports what it observed.
The format is meant to grow into an automated runner later, which checks `expect` deterministically
and uses an LLM only for the judged part.

## Format

```md
---
workflow: example/greeting        # workflow id the agent under test should follow
agent: general                    # optional; subagent to run as the agent under test
model: openai/gpt-6-luna          # optional; providerID/modelID for the agent under test
prompt: |                         # the request the agent under test receives
  Follow the `example/greeting` workflow …
replies:                          # optional; how the verifier answers when the agent under test asks
  - when: it asks for your name
    say: Ani
expect:                           # facts to check after the run
  outcome: reply                  # final step the run settles in
  path: [ask-name, reply]         # steps in order, if deterministic
  final-reply: "Howdy Ani, how are you?"
---
What the verifier judges in addition, in prose.
```

All `expect` keys are optional. Add new keys as scenarios need them.

## Running a scenario as the verifier

1. Start the agent under test as a subagent with `agent` and `model`, and give it **only** `prompt`.
   Never pass `replies`, `expect`, or the judged part.
2. When it ends its turn with a question, answer in the same subagent session using the matching `replies` entry.
   If no entry matches, stop and report the question.
3. After it finishes, collect its replies and ask it to print the full history of its workflow traversal verbatim.
   Recorded history is bound to the executor's session; you cannot read its run directly.
   If there is no recorded history, ask for a retrospective account and label it as self-reported.
4. Check each `expect` key and the judged part against that evidence.
   Report each check as pass, fail, or not checkable, with the evidence.
   Report anything else notable, such as rejected transitions, escalations, or tool errors.
