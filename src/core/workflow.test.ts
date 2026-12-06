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
    type: subagent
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
    { name: "worker", type: "subagent", class: "subagent", model: "base", prompt: "workflow" },
    { name: "worker", type: "subagent", class: "autonomous", model: "local", prompt: "workflow" },
    { name: "@developer", type: "role", class: "human-in-the-loop", prompt: "ask" },
    { name: "@user", type: "role", class: "human-in-the-loop" },
    { name: "@requester", type: "role", class: "co-work" },
    { name: "@parent", type: "role", class: "co-work" },
    { name: "other", type: "role", class: "co-work" },
  ]);
});

test("rejects unknown collaborator keys and models on roles", () => {
  expect(() => parseWorkflow("name: Test\nsteps:\n  start:\n    collaboration:\n      - name: x\n        typo: x\n")).toThrow("unknown collaborator key");
  expect(() => parseWorkflow("name: Test\ncollaborators:\n  x:\n    typo: x\n")).toThrow("unknown collaborator key");
  expect(() => parseWorkflow("name: Test\nsteps:\n  start:\n    collaboration:\n      - name: x\n        model: x\n")).toThrow("not allowed on a role");
  expect(() => parseWorkflow("name: Test\ncollaborators:\n  x:\n    type: role\n    model: x\n")).toThrow("not allowed on a role");
});
