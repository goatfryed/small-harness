import { expect, test } from "bun:test";
import { callTool, outputErrors, ticket, workspace } from "./acceptance/harness.ts";

test("check reports cycles, ambiguous links and blocks without dependencies", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": `paths: ["docs/**"]\nstatuses:\n  ready: { mmd-class: [ready], icon: "🔵" }\ntypes: [change]\n`,
    "docs/a.tt.md": ticket('type: change\nstatus: ready\ndependencies: ["[[docs/b.tt]]"]\nblocks: ["[[docs/c.tt]]"]'),
    "docs/b.tt.md": ticket('type: change\nstatus: ready\ndependencies: ["[[docs/a.tt]]"]'),
    "docs/c.tt.md": ticket('type: other\nstatus: ready\ndependencies: ["[[same.tt]]"]'),
    "docs/x/same.tt.md": ticket("type: change\nstatus: ready"),
    "docs/y/same.tt.md": ticket("type: change\nstatus: ready"),
  });
  const result = await callTool("check", {}, { cwd });
  expect(await outputErrors("check", result)).toEqual([]);
  expect(result.findings).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: "docs/a.tt.md", rule: "cycle", severity: "error" }),
    expect.objectContaining({ path: "docs/b.tt.md", rule: "cycle", severity: "error" }),
    expect.objectContaining({ path: "docs/a.tt.md", rule: "block-without-dependency", severity: "warning" }),
    expect.objectContaining({ path: "docs/c.tt.md", rule: "unknown-type", severity: "error" }),
    expect.objectContaining({ path: "docs/c.tt.md", rule: "ambiguous-link", severity: "error" }),
  ]));
});
