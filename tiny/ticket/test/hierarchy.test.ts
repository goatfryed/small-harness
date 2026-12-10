import { expect, test } from "bun:test";
import { hierarchy } from "../src/core/hierarchy.ts";
import { runTool, type Ticket } from "../src/core/index.ts";
import { workspace } from "./acceptance/harness.ts";

const ticket = (key: string) => ({ key, path: `${key}.md` }) as Ticket;

test("derives nearest parent, index precedence, and conflicts", () => {
  const keys = [
    "index.tt", "foo.tt", "foo/index.tt", "foo/change.tt", "foo/bar.tt",
    "foo/deep/child.tt", "party/objective.tt", "party/tasks/mvp/task.tt",
    "party/tasks/mvp/detail.tt", "other/leaf.tt",
    "probe/change.tt", "probe/awesome-probe.tt",
  ];
  const { parents, conflicts } = hierarchy(keys.map(ticket), ["objective", "task", "change"]);
  expect(parents.get("foo.tt")).toBe("index.tt");
  expect(parents.get("foo/index.tt")).toBe("foo.tt");
  expect(parents.get("foo/bar.tt")).toBe("foo.tt");
  expect(parents.get("foo/deep/child.tt")).toBe("foo.tt");
  expect(parents.get("party/objective.tt")).toBe("index.tt");
  expect(parents.get("party/tasks/mvp/task.tt")).toBe("party/objective.tt");
  expect(parents.get("party/tasks/mvp/detail.tt")).toBe("party/tasks/mvp/task.tt");
  expect(parents.get("other/leaf.tt")).toBe("index.tt");
  expect(parents.get("probe/awesome-probe.tt")).toBe("probe/change.tt");
  expect(parents.has("index.tt")).toBe(false);
  expect(conflicts).toEqual([{ folder: "foo", candidates: ["foo.tt", "foo/index.tt", "foo/change.tt"].map(ticket) }]);
});

test("check reports conflicting indexes, including outside a filtered selection", async () => {
  const body = "---\ntype: change\nstatus: ready\n---\n# Title\n";
  const cwd = await workspace({
    ".tiny-ticket.yaml": 'paths: ["docs/**"]\nindex: [task, change]\nstatuses:\n  ready: { mmd-class: [], icon: "" }\n',
    "docs/foo.tt.md": body,
    "docs/foo/task.tt.md": body,
    "docs/foo/change.tt.md": body,
  });
  const result = await runTool("check", { ticket: ["docs/foo/task"] }, { cwd }) as { findings: { path: string; rule: string; message: string }[] };
  expect(result.findings).toHaveLength(1);
  expect(result.findings[0]).toMatchObject({ path: "docs/foo/task.tt.md", rule: "index-conflict" });
  expect(result.findings[0]!.message).toContain("docs/foo.tt");
});

test("rejects invalid index configuration", async () => {
  for (const index of ["index: 1", "index: [../bad]"]) {
    const cwd = await workspace({ ".tiny-ticket.yaml": `paths: ["docs/**"]\n${index}\n` });
    await expect(runTool("query", {}, { cwd })).rejects.toThrow("Invalid index configuration");
  }
});
