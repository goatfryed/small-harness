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
