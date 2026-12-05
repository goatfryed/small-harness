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
