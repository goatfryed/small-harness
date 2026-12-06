import { expect, test } from "bun:test";
import { parseWorkflow } from "../core/index.ts";
import { renderMarkdown } from "./render.ts";

const source = `
name: Review loop
steps:
  draft:
    label: Draft
    entry: request
    summary: Draft a response.
    transitions:
      review: review
  review:
    label: Review
    summary: Review the draft.
    transitions:
      revise:
        to: draft
        when: the review found blockers
      default: done
  done:
    final: true
`;

test("renders transitions as conditional instructions", () => {
  const markdown = renderMarkdown(parseWorkflow(source), source);

  expect(markdown).toContain('    step1 -->|"revise"| step0');
  expect(markdown).toContain("- **`revise`** if the review found blockers: continue with **Draft** (`draft`).");
  expect(markdown).toContain("This is a **final** step: entering it settles the workflow with outcome `done`.");
});

test("renders delegation without interpolating the template", () => {
  const source = "name: Delegation\nsteps:\n  approve:\n    delegation:\n      agent: developer\n      model: example/model\n      prompt_template: 'Review {artifact}.'\n";
  const markdown = renderMarkdown(parseWorkflow(source), source);
  expect(markdown).toContain("#### Delegate\n\nAgent: `developer`.\n\nModel: `example/model`.");
  expect(markdown).toContain("```\nReview {artifact}.\n```");
});

test("uses delegation styles and custom class definitions only when used", () => {
  const source = `name: Styles
styles:
  current_agent: "fill:#fff"
  custom: "fill:#123"
  unused: "fill:#456"
steps:
  start:
    entry: true
  delegated:
    delegation:
      agent: worker
  approval:
    delegation:
      agent: developer
  custom:
    style: custom
  end:
    final: true
`;
  const markdown = renderMarkdown(parseWorkflow(source), source);
  expect(markdown).toContain('step1("delegated"):::subagent_process');
  expect(markdown).toContain('step2("approval"):::developer_approval_gate');
  expect(markdown).toContain('step4(("end")):::state');
  expect(markdown).toContain("classDef current_agent fill:#fff");
  expect(markdown).toContain("classDef custom fill:#123");
  expect(markdown).not.toContain("classDef unused");
});

test("does not render inherited properties as style definitions", () => {
  const source = "name: Styles\nsteps:\n  start: {}\n";
  const workflow = parseWorkflow(source);
  workflow.steps[0]!.style = "constructor";
  const markdown = renderMarkdown(workflow, source);
  expect(markdown).not.toContain("classDef constructor");
  expect(markdown).not.toContain("function Object()");
});
