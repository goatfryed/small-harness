import { expect, test } from "bun:test";
import { Engine, type Run } from "./engine.ts";
import { parseWorkflow } from "./workflow.ts";
import Ajv2020 from "ajv/dist/2020.js";
import stepInfoSchema from "../../spec/schemas/tools/step-info.schema.json";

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

test("prints the current step and last ten numbered entries across loops", async () => {
  let version = parseWorkflow(`
name: Loop
steps:
  a:
    entry: true
    transitions: {next: b}
  b:
    collaboration: [{name: worker, role: subagent}]
    transitions: {next: a, finish: done}
  done:
    final: true
`);
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => { data.set(key, JSON.stringify(value)); },
  }, async () => version);
  await expect(flow.print("missing")).rejects.toThrow("No workflow is running");
  await flow.start("s", "loop");
  expect(await flow.print("s")).toContain('step0("a<br>1")');
  expect(await flow.print("s")).toContain('entry0(["start<br>0"]):::entry');
  await flow.escalate("s", "Blocked.");
  expect(await flow.print("s")).toContain('step0("a<br>1")');
  for (let i = 0; i < 9; i++) await flow.transition("s", { transition: "next" });
  expect(await flow.print("s")).toContain('entry0(["start<br>0"]):::entry');
  await flow.transition("s", { transition: "next" });
  expect(await flow.print("s")).toContain('entry0(["start"]):::entry');
  version = parseWorkflow(`
name: Changed
steps:
  a:
    entry: true
    transitions: {next: b}
  b:
    collaboration: [{name: worker, role: subagent}]
    transitions: {next: a, finish: done}
  done:
    final: true
`);
  await flow.history("s");
  await flow.transition("s", { transition: "next" });
  const diagram = await flow.print("s");
  expect(diagram).toContain('step0("a<br>3,5,7,9,11")');
  expect(diagram).toContain('step1("b<br>4,6,8,10,12")');
  expect(diagram).toContain("class step1 subagent\n    class step1 current");
  expect(diagram).toContain("classDef current fill:#30243B,stroke:#A78BCA,stroke-width:2px");
  expect(diagram).not.toContain("<br>1,");
  await flow.transition("s", { transition: "finish" });
  const settled = await flow.print("s");
  expect(settled).toContain('step2(["done<br>13"])');
  expect(settled).toContain("class step2 autonomous\n    class step2 current\n    class step2 final");
  expect(settled.indexOf("classDef current")).toBeLessThan(settled.indexOf("classDef final"));
});

test("numbers only the chosen entry, and leaves older runs without an entry unnumbered", async () => {
  const definition = parseWorkflow(`
name: Entries
steps:
  first:
    entry: first trigger
  second:
    entry: second trigger
`);
  let stored: Run | undefined;
  const flow = new Engine({ get: async () => stored, set: async (_key, value) => { stored = structuredClone(value); } }, async () => definition);
  await flow.start("s", "entries", "second");
  expect(stored?.entry).toBe("second");
  const diagram = await flow.print("s");
  expect(diagram).toContain('entry0(["first trigger"]):::entry');
  expect(diagram).toContain('entry1(["second trigger<br>0"]):::entry');
  delete stored!.entry;
  const oldDiagram = await flow.print("s");
  expect(oldDiagram).toContain('entry1(["second trigger"]):::entry');
  expect(oldDiagram).not.toContain("<br>0");
});

test("returns resolved collaboration in step information", async () => {
  const delegated = parseWorkflow("name: Delegate\nsteps:\n  ask:\n    entry: true\n    collaboration:\n      - name: '@developer'\n        prompt: 'Review {item}.'\n");
  const flow = new Engine({ get: async () => undefined, set: async () => {} }, async () => delegated);
  expect((await flow.start("s", "delegate")).step.collaboration).toEqual([
    { name: "@developer", class: "human_loop", prompt: "Review {item}." },
  ]);
});

test("discloses collaborator details with instructions and names otherwise", async () => {
  const definition = parseWorkflow(`
name: Collaboration
steps:
  start:
    entry: true
    instructions: Start.
    collaboration:
      - name: worker
        role: subagent
        prompt: Private prompt.
    transitions:
      next: next
  next:
    collaboration: ["@developer"]
    transitions:
      start: start
  empty:
    collaboration: []
`);
  const data = new Map<string, Run>();
  const flow = new Engine({ get: async (key) => data.get(key), set: async (key, value) => { data.set(key, value); } }, async () => definition);
  const details: NonNullable<typeof definition.steps[number]["collaboration"]> = [{ name: "worker", role: "subagent", class: "subagent", prompt: "Private prompt." }];
  const checkSchema = new Ajv2020({ strict: false }).compile(stepInfoSchema);
  const first = (await flow.start("s", "test")).step;
  expect(first.collaboration).toEqual(details);
  expect(checkSchema(first)).toBe(true);
  const overview = await flow.steps("s");
  if (!Array.isArray(overview)) throw new Error("unexpected migration");
  expect(overview.map((step) => step.collaboration)).toEqual([["worker"], ["@developer"], []]);
  expect(overview.every((step) => checkSchema(step))).toBe(true);
  expect(await flow.transition("s", { transition: "next" })).toMatchObject({
    collaboration: [{ name: "@developer", class: "human_loop" }],
  });
  expect(await flow.transition("s", { transition: "start" })).toMatchObject({ collaboration: ["worker"] });
  expect((await flow.current("s")).step.collaboration).toEqual(details);
  expect((await flow.escalate("s", "Blocked.")).step).toMatchObject({ collaboration: ["worker"] });
});

test("gives instructions only on the first visit, and on request", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");
  await flow.transition("s1", { transition: "review", verified: true });

  const again = await flow.transition("s1", { transition: "revise" });
  if ("workflow" in again) throw new Error("unexpected migration");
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
  if (!Array.isArray(ahead)) throw new Error("unexpected migration");
  expect(ahead.map((step) => [step.id, step.active])).toEqual([
    ["review", false],
    ["draft", true],
    ["done", false],
  ]);
  expect(ahead.every((step) => step.instructions === undefined)).toBe(true);
  expect(ahead.filter((step) => step.instructionsHint).map((step) => step.id)).toEqual(["draft"]);

  const all = await flow.steps("s1");
  if (!Array.isArray(all)) throw new Error("unexpected migration");
  expect(all.map((step) => step.id)).toEqual(["draft", "review", "done"]);
});

test("stops looking ahead once no new steps are reachable", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");

  const ahead = await flow.steps("s1", { from: "draft", lookahead: Number.MAX_SAFE_INTEGER });
  if (!Array.isArray(ahead)) throw new Error("unexpected migration");
  expect(ahead.map((step) => step.id)).toEqual(["draft", "review", "done"]);
});

test("migrates before acting, and permits escalation when the current step is removed", async () => {
  let version = workflow;
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => void data.set(key, JSON.stringify(value)),
  }, async () => version);
  await flow.start("s", "review-loop");
  version = parseWorkflow("name: Changed\nsteps:\n  draft:\n    entry: true\n    instructions: Read again.\n    transitions:\n      done: done\n  done:\n    final: true\n");
  expect(await flow.transition("s", { transition: "review" })).toMatchObject({
    notice: expect.stringContaining("retry"), step: { id: "draft", instructions: "Read again.", visits: 1 },
  });
  expect((await flow.history("s")).entries).toEqual([
    { type: "migration", step: "draft", fromHash: workflow.hash!, toHash: version.hash! },
  ]);
  version = parseWorkflow("name: Removed\nsteps:\n  done:\n    entry: true\n");
  await expect(flow.current("s")).rejects.toThrow("escalate");
  expect(await flow.escalate("s", "Step removed.")).toEqual({ step: { id: "draft" } });
  expect((await flow.history("s", "draft")).entries).toHaveLength(2);
  expect(await flow.start("s", "review-loop")).toMatchObject({ step: { id: "done" } });
});

test("ignores comments and formatting but migrates on instruction changes", async () => {
  const source = "name: Test\nsteps:\n  draft:\n    entry: true\n    instructions: Original.\n";
  let version = parseWorkflow(source);
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => void data.set(key, JSON.stringify(value)),
  }, async () => version);
  await flow.start("s", "test");
  version = parseWorkflow(`# comment\n${source}\n`);
  expect((await flow.current("s")).notice).toBeUndefined();
  expect((await flow.history("s")).entries).toEqual([]);
  version = parseWorkflow(source.replace("Original.", "Changed."));
  expect((await flow.current("s")).notice).toContain("Workflow changed");
  expect((await flow.history("s")).entries[0]?.type).toBe("migration");
});

test("hashless runs adopt the current hash silently", async () => {
  let stored: Run = { workflow: "test", current: "draft", settled: false, visits: { draft: 1 }, history: [] };
  const flow = new Engine({ get: async () => structuredClone(stored), set: async (_key, value) => { stored = structuredClone(value); } }, async () => workflow);
  expect((await flow.current("s")).notice).toBeUndefined();
  expect(stored.hash).toBe(workflow.hash);
  expect(stored.history).toEqual([]);
});

test("history migrates normally and migration updates final status", async () => {
  let version = workflow;
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => void data.set(key, JSON.stringify(value)),
  }, async () => version);
  await flow.start("s", "test");
  version = parseWorkflow("name: Changed\nsteps:\n  draft:\n    entry: true\n    final: true\n");
  expect(await flow.history("s")).toMatchObject({
    workflow: "test", entries: [{ type: "migration", step: "draft" }],
  });
  expect(await flow.reminder("s")).toBeUndefined();
  expect(await flow.start("s", "test")).toMatchObject({ step: { id: "draft", final: true } });
});

test("steps interrupts on migration and a retried transition proceeds", async () => {
  let version = workflow;
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => void data.set(key, JSON.stringify(value)),
  }, async () => version);
  await flow.start("s", "test");
  version = parseWorkflow("name: Changed\nsteps:\n  draft:\n    entry: true\n    instructions: Updated.\n    transitions:\n      done: done\n  done:\n    final: true\n");
  expect(await flow.steps("s")).toMatchObject({ notice: expect.stringContaining("retry"), step: { id: "draft", instructions: "Updated." } });
  expect(await flow.transition("s", { transition: "done" })).toMatchObject({ id: "done", final: true });
  expect((await flow.history("s")).entries.map((entry) => entry.type)).toEqual(["migration", "transition"]);
});

test("retries the interrupted transition after a migration notice", async () => {
  let version = workflow;
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => void data.set(key, JSON.stringify(value)),
  }, async () => version);
  await flow.start("s", "test");
  version = parseWorkflow("name: Changed\nsteps:\n  draft:\n    entry: true\n    transitions:\n      done: done\n  done:\n    final: true\n");
  expect(await flow.transition("s", { transition: "done" })).toMatchObject({ notice: expect.stringContaining("retry") });
  expect(await flow.transition("s", { transition: "done" })).toMatchObject({ id: "done", final: true });
});

test("records escalations in the history", async () => {
  const flow = engine();
  await flow.start("s1", "review-loop");

  const step = await flow.escalate("s1", "The request is ambiguous.");
  expect(step).toMatchObject({ step: { id: "draft", active: true } });
  expect((await flow.history("s1")).entries).toEqual([
    { type: "escalation", step: "draft", escalationAbstract: "The request is ambiguous." },
  ]);
});

test("records an escalation even when it detects a workflow change", async () => {
  let version = workflow;
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => void data.set(key, JSON.stringify(value)),
  }, async () => version);
  await flow.start("s", "test");
  version = parseWorkflow("name: Changed\nsteps:\n  draft:\n    entry: true\n    instructions: Updated.\n");
  expect(await flow.escalate("s", "Blocked.")).toMatchObject({
    step: { id: "draft" }, notice: expect.stringContaining("Workflow changed"),
  });
  expect((await flow.history("s")).entries.map((entry) => entry.type)).toEqual(["migration", "escalation"]);
  expect(await flow.start("s", "test")).toMatchObject({ step: { id: "draft" } });
});

test("reminds active sessions how to restore instructions", async () => {
  const flow = engine();
  expect(await flow.reminder("s1")).toBeUndefined();
  await flow.start("s1", "review-loop");
  expect(await flow.reminder("s1")).toContain('Workflow "review-loop" is active in step "draft"');
  expect(await flow.reminder("s1")).toContain("`workflow_current`");
  await flow.escalate("s1", "Blocked.");
  expect(await flow.reminder("s1")).toContain("waiting for an answer");
  await flow.transition("s1", { transition: "review", verified: true });
  await flow.transition("s1", { transition: "default" });
  expect(await flow.reminder("s1")).toBeUndefined();
});

test("reminds the agent to escalate a removed step and falls back on load failure", async () => {
  let version = workflow;
  let fail = false;
  const data = new Map<string, string>();
  const flow = new Engine({
    get: async (key) => data.has(key) ? JSON.parse(data.get(key)!) : undefined,
    set: async (key, value) => void data.set(key, JSON.stringify(value)),
  }, async () => {
    if (fail) throw new Error("unavailable");
    return version;
  }, { tool: (name) => `agentflow_${name}` });
  await flow.start("s", "test");
  version = parseWorkflow("name: Changed\nsteps:\n  done:\n    entry: true\n");
  expect(await flow.reminder("s")).toContain("`agentflow_escalate`");
  await flow.escalate("s", "Step removed.");
  expect(await flow.reminder("s")).toContain("waiting for an answer");
  expect(await flow.reminder("s")).not.toContain("`agentflow_escalate`");
  fail = true;
  expect(await flow.reminder("s")).toContain("`agentflow_workflow_current`");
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
