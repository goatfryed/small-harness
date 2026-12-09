import { expect, test } from "bun:test";
import { callTool, outputErrors, ticket, workspace } from "./acceptance/harness.ts";

test("check output conforms to its tool schema", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": `paths: ["docs/**"]\nstatuses:\n  ready: { mmd-class: [ready], icon: "🔵" }\n`,
    "docs/a.tt.md": ticket("type: change\nstatus: unknown"),
  });
  const result = await callTool("check", {}, { cwd });
  expect(result.findings).toContainEqual(expect.objectContaining({ rule: "unknown-status" }));
  expect(await outputErrors("check", result)).toEqual([]);
});
