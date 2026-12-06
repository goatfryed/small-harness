import { expect, test } from "bun:test";
import { parseWorkflow } from "./workflow.ts";

const source = `
name: Review loop
steps:
  draft:
    label: Draft
    entry: request
    summary: Draft a response.
    instructions: |
      Read the request.
      Write a draft.
    transitions:
      review: review
  review:
    label: Review
    summary: Review the draft.
    verify: The review found no blockers.
    transitions:
      revise:
        to: draft
        when: the review found blockers
      default: done
  done:
    final: true
`;

test("parses markers, step text, and transition shorthands", () => {
  const [draft, review, done] = parseWorkflow(source).steps;

  expect(draft).toMatchObject({ entry: { label: "request" }, final: false, instructions: "Read the request.\nWrite a draft." });
  expect(review?.transitions).toEqual([
    { id: "revise", to: "draft", when: "the review found blockers", verify: undefined, requireStepVerified: false },
    { id: "default", to: "done", requireStepVerified: true },
  ]);
  expect(done).toMatchObject({ entry: undefined, final: true });
});

test("validates Mermaid style definitions", () => {
  for (const value of ['"fill:red;stroke:blue"', '"fill:`red`"', '"fill:red\\nstroke:blue"']) {
    expect(() => parseWorkflow(`name: Test\nstyles:\n  custom: ${value}\n`)).toThrow("styles.custom");
  }
});

test("resolves collaboration defaults and field precedence", () => {
  const workflow = parseWorkflow(`
name: Test
collaborators:
  worker:
    role: subagent
    model: base
    prompt: workflow
  "@developer":
    prompt: ask
steps:
  start:
    collaboration:
      - worker
      - name: worker
        model: local
        class: autonomous
      - "@developer"
      - "@user"
      - "@requester"
      - "@parent"
      - other
`);
  expect(workflow.steps[0]?.collaboration).toEqual([
    { name: "worker", role: "subagent", class: "subagent", model: "base", prompt: "workflow" },
    { name: "worker", role: "subagent", class: "autonomous", model: "local", prompt: "workflow" },
    { name: "@developer", class: "human_loop", prompt: "ask" },
    { name: "@user", class: "human_loop" },
    { name: "@requester", class: "co_work" },
    { name: "@parent", class: "co_work" },
    { name: "other", class: "co_work" },
  ]);
});

test("rejects unknown collaborator keys and models on roles", () => {
  expect(() => parseWorkflow("name: Test\nsteps:\n  start:\n    collaboration:\n      - name: x\n        typo: x\n")).toThrow("unknown collaborator key");
  expect(() => parseWorkflow("name: Test\ncollaborators:\n  x:\n    typo: x\n")).toThrow("unknown collaborator key");
  for (const field of ["agent", "model"]) {
    expect(() => parseWorkflow(`name: Test\ncollaborators:\n  x:\n    ${field}: x\nsteps:\n  start:\n    collaboration: [x]\n`)).toThrow("require role subagent");
  }
});

test("resolves catalog and partial workflow fields after merging", () => {
  const workflow = parseWorkflow(`
name: Test
collaborators:
  named:
    model: example/model
steps:
  start:
    collaboration:
      - catalog
      - name: catalog
        role: subagent
        agent: other
      - name: catalog
        role: subagent
      - name: named
        role: subagent
`, { agents: new Set(["catalog"]) });
  expect(workflow.steps[0]?.collaboration).toEqual([
    { name: "catalog", role: "subagent", agent: "catalog", class: "subagent" },
    { name: "catalog", role: "subagent", agent: "other", class: "subagent" },
    { name: "catalog", role: "subagent", class: "subagent" },
    { name: "named", role: "subagent", model: "example/model", class: "subagent" },
  ]);
});
