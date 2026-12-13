import { expect, test } from "bun:test";
import { callTool, read, toolError, workspace } from "./harness.ts";

const config = 'paths: ["docs/**"]\nstatuses:\n  done: { mmd-class: [], icon: "" }\n';

test("assignment guards, idempotency, stealing and unassignment", async () => {
  const original = '---\ntype: change\nstatus: open\nassignee: "alice" # keep\nother: value\n---\n# Body\n';
  const cwd = await workspace({ ".tiny-ticket.yaml": config, "docs/a.tt.md": original });
  const update = (args: object) => callTool("update", { ticket: "a", ...args }, { cwd });
  expect((await toolError(update({ assignee: "bob" }))).message).toContain("alice");
  expect((await toolError(update({ assignee: null }))).message).toContain("alice");
  await toolError(update({ status: "done", assignee: "bob" }));
  expect(await read(cwd, "docs/a.tt.md")).toBe(original);
  expect(await update({ assignee: "alice" })).toMatchObject({ assignee: "alice" });
  expect(await read(cwd, "docs/a.tt.md")).toBe(original);
  expect(await update({ status: "done", assignee: "bob", steal: true })).toMatchObject({ status: "done", assignee: "bob" });
  expect(await read(cwd, "docs/a.tt.md")).toBe(original.replace("status: open", 'status: "done"').replace('"alice"', '"bob"'));
  expect(await update({ assignee: null, steal: true })).toMatchObject({ assignee: null });
  expect(await update({ assignee: "subagent:build@gpt-6-luna" })).toMatchObject({ assignee: "subagent:build@gpt-6-luna" });
});

test("input validation and opaque empty identity", async () => {
  const cwd = await workspace({ ".tiny-ticket.yaml": config, "docs/a.tt.md": "---\ntype: change\n---\n# Body\n" });
  const update = (args: object) => callTool("update", { ticket: "a", ...args }, { cwd });
  for (const input of [{}, { steal: true }, { status: "done", steal: false }, { assignee: 1 }, { assignee: null, steal: "yes" }]) {
    await toolError(update(input));
  }
  expect(await update({ assignee: "" })).toMatchObject({ assignee: "" });
  expect(await read(cwd, "docs/a.tt.md")).toContain('assignee: ""');
});
