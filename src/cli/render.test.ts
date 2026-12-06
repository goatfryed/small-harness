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
test("renders collaboration without interpolating the prompt", () => {
  const source = "name: Collaboration\nsteps:\n  approve:\n    collaboration:\n      - name: worker\n        role: subagent\n        agent: worker-id\n        model: example/model\n        prompt: 'Review {artifact}.'\n";
  const markdown = renderMarkdown(parseWorkflow(source), source);
  expect(markdown).toContain("#### Collaborate with\n\n- subagent `worker-id` called `worker` with model `example/model` using message template");
  expect(markdown).toContain("  ```\n  Review {artifact}.\n  ```");
});

test("renders collaborator names and agents without diagram classes", () => {
  const source = `name: Collaboration
steps:
  start:
    collaboration:
      - coding/programmer
      - {name: "@probe", role: subagent}
      - "@developer"
      - {name: "@worker", role: subagent, agent: coding/change-worker}
      - {name: "@reviewer", role: subagent, class: co_work}
      - {name: same, agent: same}
`;
  const markdown = renderMarkdown(parseWorkflow(source), source);
  expect(markdown).toContain("- `coding/programmer`\n");
  expect(markdown).toContain("- subagent `@probe`\n");
  expect(markdown).toContain("- `@developer`\n");
  expect(markdown).toContain("- subagent `coding/change-worker` called `@worker`\n");
  expect(markdown).toContain("- subagent `@reviewer`\n");
  expect(markdown).toContain("- subagent `same`\n");
});

test("indents multiline message templates and uses a safe fence", () => {
  const source = "name: Test\nsteps:\n  start:\n    collaboration:\n      - name: '@user'\n        prompt: |\n          First line\n          ```\n          Last line\n";
  const markdown = renderMarkdown(parseWorkflow(source), source);
  expect(markdown).toContain("- `@user` using message template\n\n  ````\n  First line\n  ```\n  Last line\n  ````");
});

test("uses priority and final styles, with overrides only when used", () => {
  const source = `name: Styles
styles:
  autonomous: "fill:#fff"
  co_work: "fill:#123"
  unused: "fill:#456"
steps:
  start:
    entry: true
  delegated:
    collaboration:
      - name: worker
        role: subagent
  approval:
    collaboration: ["@developer", {name: worker, role: subagent}]
  custom:
    collaboration: [someone]
  end:
    final: true
`;
  const markdown = renderMarkdown(parseWorkflow(source), source);
  expect(markdown).toContain("class step1 subagent");
  expect(markdown).toContain("class step2 human_loop");
  expect(markdown).toContain('entry0(("start")):::entry');
  expect(markdown).toContain('step4(["end"])');
  expect(markdown).toContain("class step4 autonomous\n    class step4 final");
  expect(markdown).toContain("classDef autonomous fill:#fff");
  expect(markdown).toContain("classDef co_work fill:#123");
  expect(markdown).toContain("classDef final stroke-width:6px,stroke-dasharray:7 4");
  expect(markdown).not.toContain("classDef unused");
});
