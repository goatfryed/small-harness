import { expect, test } from "bun:test";
import { Engine, type Run } from "./engine.ts";
import { parseWorkflow } from "./workflow.ts";

const workflow = parseWorkflow(`
name: Review loop
instructions: Keep drafts short.
steps:
  draft:
    entry: request
    summary: Draft a response.
    instructions: Write a draft.
    verify: The draft answers the request.
    transitions:
      review: review
  review:
    summary: Review the draft.
    instructions: Review it.
    transitions:
      revise:
        to: draft
        when: the review found blockers
      default: done
  done:
    final: true
    summary: Report the result.
`);

/** An engine over a store that returns copies, like OpenCode's JSON storage. */
function engine() {
  const data = new Map<string, string>();
  return new Engine(
    {
      get: async (key) => (data.has(key) ? JSON.parse(data.get(key)!) : undefined),
      set: async (key, value: Run) => void data.set(key, JSON.stringify(value)),
    },
    async () => workflow,
  );
}

test("runs a workflow from its entry step to a final step", async () => {
  const flow = engine();

  const first = await flow.start("s1", "review-loop");
  expect(first).toMatchObject({
    workflow: { id: "review-loop", name: "Review loop", instructions: "Keep drafts short." },
    step: { id: "draft", active: true, instructions: "Write a draft.", visits: 1 },
  });

  const review = await flow.transition("s1", { transition: "review", verified: true, evidenceAbstract: "draft.md written" });
  expect(review).toMatchObject({ id: "review", active: true, instructions: "Review it." });

  const done = await flow.transition("s1", { transition: "default" });
  expect(done).toMatchObject({ id: "done", active: true, final: true });

  expect((await flow.history("s1")).entries).toEqual([
    { type: "transition", from: "draft", transition: "review", to: "review", verified: true, evidenceAbstract: "draft.md written" },
    { type: "transition", from: "review", transition: "default", to: "done" },
  ]);
});

test("gives instructions only on the first visit, and on request", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");
  await flow.transition("s1", { transition: "review", verified: true });

  const again = await flow.transition("s1", { transition: "revise" });
  expect(again).toMatchObject({ id: "draft", visits: 2 });
  expect(again.instructions).toBeUndefined();
  expect(again.instructionsHint).toContain("`workflow_current`");

  const current = await flow.current("s1");
  expect(current).toMatchObject({ workflow: { instructions: "Keep drafts short." }, step: { id: "draft", instructions: "Write a draft." } });
});

test("looks ahead from any step without moving or giving instructions", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");

  const ahead = await flow.steps("s1", { from: "review", lookahead: 1 });
  expect(ahead.map((step) => [step.id, step.active])).toEqual([
    ["review", false],
    ["draft", true],
    ["done", false],
  ]);
  expect(ahead.every((step) => step.instructions === undefined)).toBe(true);
  expect(ahead.filter((step) => step.instructionsHint).map((step) => step.id)).toEqual(["draft"]);

  const all = await flow.steps("s1");
  expect(all.map((step) => step.id)).toEqual(["draft", "review", "done"]);
});

test("stops looking ahead once no new steps are reachable", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");

  const ahead = await flow.steps("s1", { from: "draft", lookahead: Number.MAX_SAFE_INTEGER });
  expect(ahead.map((step) => step.id)).toEqual(["draft", "review", "done"]);
});

test("records escalations in the history", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");

  const step = await flow.escalate("s1", "The request is ambiguous.");
  expect(step).toMatchObject({ id: "draft", active: true });
  expect((await flow.history("s1")).entries).toEqual([
    { type: "escalation", step: "draft", escalationAbstract: "The request is ambiguous." },
  ]);
});

test("starts anew only when the run is settled or escalated", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");
  await expect(flow.start("s1", "review-loop")).rejects.toThrow('still active at step "draft"');

  await flow.escalate("s1", "Blocked.");
  expect(await flow.start("s1", "review-loop")).toMatchObject({ step: { id: "draft", visits: 1 } });

  await flow.escalate("s1", "Blocked again.");
  await flow.transition("s1", { transition: "review", verified: true });
  await expect(flow.start("s1", "review-loop")).rejects.toThrow('still active at step "review"');

  await flow.transition("s1", { transition: "default" });
  expect(await flow.start("s1", "review-loop")).toMatchObject({ step: { id: "draft" } });
});

test("keeps every change when calls on a session arrive at once", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");

  await Promise.all([
    flow.escalate("s1", "First question."),
    flow.transition("s1", { transition: "review", verified: true }),
    flow.escalate("s1", "Second question."),
  ]);

  expect((await flow.current("s1")).step.id).toBe("review");
  expect((await flow.history("s1")).entries.map((entry) => entry.type)).toEqual(["escalation", "transition", "escalation"]);
});
