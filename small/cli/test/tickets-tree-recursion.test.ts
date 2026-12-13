import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { lines, smh, ticket, workspace } from "./workspace.ts";

// graph → change-a → spike-a; graph → sub → research-a, sub → deep → change-b.
// change-a and change-b need the objective other/goal, outside the tree, so it is reached from several trees.
const fixture = () => workspace({
  ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\n',
  "graph.tt.md": ticket("objective", "running"),
  "graph/change-a.tt.md": ticket("change", "ready", ["other/goal/objective.tt"]),
  "graph/change-a/spike-a.tt.md": ticket("spike", "done"),
  "graph/sub/objective.tt.md": ticket("objective", "ready"),
  "graph/sub/research-a.tt.md": ticket("research", "ready"),
  "graph/sub/deep/objective.tt.md": ticket("objective", "backlog"),
  "graph/sub/deep/change-b.tt.md": ticket("change", "backlog", ["other/goal/objective.tt"]),
  "other/goal/objective.tt.md": ticket("objective", "ready"),
  "other/goal/task.tt.md": ticket("change", "ready"),
});

const trees = (cwd: string) => Array.from(new Bun.Glob("**/*.tree.md").scanSync({ cwd })).sort();
const read = (cwd: string, path: string) => readFile(join(cwd, path), "utf8");

test("unlimited recursion prints the root as markdown and writes one tree per fold-type ticket, linked from every mention", async () => {
  const cwd = await fixture();
  const { stdout, code } = await smh(cwd, "tickets", "tree", "graph", "--fold=objective", "--recurse-depth=-1");
  expect(code).toBe(0);
  expect(stdout).toBe(lines(
    "- graph [objective, running]",
    "  - change-a [change, ready]",
    "    - spike-a [spike, done]",
    "    - 📁 other/goal/objective [objective, ready] [tree](./other/goal/objective.tree.md)",
    "  - 📁 sub [objective, ready] [tree](./graph/sub/objective.tree.md)",
    "    - 📁 deep [objective, backlog] [tree](./graph/sub/deep/objective.tree.md)",
  ));
  expect(trees(cwd)).toEqual(["graph/sub/deep/objective.tree.md", "graph/sub/objective.tree.md", "other/goal/objective.tree.md"]);
  expect(await read(cwd, "graph/sub/objective.tree.md")).toBe(lines(
    "- sub [objective, ready]",
    "  - 📁 deep [objective, backlog] [tree](./deep/objective.tree.md)",
    "    - 📁 other/goal/objective [objective, ready] [tree](../../other/goal/objective.tree.md)",
    "  - research-a [research, ready]",
  ));
  expect(await read(cwd, "graph/sub/deep/objective.tree.md")).toBe(lines(
    "- deep [objective, backlog]",
    "  - change-b [change, backlog]",
    "    - 📁 other/goal/objective [objective, ready] [tree](../../../other/goal/objective.tree.md)",
  ));
  expect(await read(cwd, "other/goal/objective.tree.md")).toBe(lines(
    "- goal [objective, ready]",
    "  - task [change, ready]",
  ));
});

test("recurse depth 1 writes trees for the next fold-type level only; deeper ones have no link", async () => {
  const cwd = await fixture();
  const { stdout } = await smh(cwd, "tickets", "tree", "graph", "--fold=objective", "--recurse-depth=1");
  expect(stdout).toBe(lines(
    "- graph [objective, running]",
    "  - change-a [change, ready]",
    "    - spike-a [spike, done]",
    "    - 📁 other/goal/objective [objective, ready] [tree](./other/goal/objective.tree.md)",
    "  - 📁 sub [objective, ready] [tree](./graph/sub/objective.tree.md)",
    "    - 📁 deep [objective, backlog]",
  ));
  expect(trees(cwd)).toEqual(["graph/sub/objective.tree.md", "other/goal/objective.tree.md"]);
  expect(await read(cwd, "graph/sub/objective.tree.md")).toBe(lines(
    "- sub [objective, ready]",
    "  - 📁 deep [objective, backlog]",
    "    - 📁 other/goal/objective [objective, ready] [tree](../../other/goal/objective.tree.md)",
    "  - research-a [research, ready]",
  ));
});

test("in markdown, fold-type tickets below the root show only their fold-type descendants, whatever the peek depth", async () => {
  const cwd = await fixture();
  const peek = await smh(cwd, "tickets", "tree", "graph", "--fold=objective", "--peek-depth=-1", "--recurse-depth=1");
  expect(peek.stdout).toBe((await smh(cwd, "tickets", "tree", "graph", "--fold=objective", "--recurse-depth=1")).stdout);
  const { stdout } = await smh(cwd, "tickets", "tree", "graph", "--fold=objective", "--peek-depth=0", "--recurse-depth=1");
  expect(stdout).toBe(lines(
    "- graph [objective, running]",
    "  - 📁 other/goal/objective [objective, ready] [tree](./other/goal/objective.tree.md)",
    "  - 📁 sub [objective, ready] [tree](./graph/sub/objective.tree.md)",
    "    - 📁 deep [objective, backlog]",
  ));
});

test("without recursion, the plain tree writes no files", async () => {
  const cwd = await fixture();
  const { stdout } = await smh(cwd, "tickets", "tree", "graph", "--fold=objective", "--recurse-depth=0");
  expect(stdout).toBe((await smh(cwd, "tickets", "tree", "graph", "--fold=objective")).stdout);
  expect(stdout).toStartWith("graph [objective, running]\n");
  expect(trees(cwd)).toEqual([]);
});

test("rejects an invalid recurse depth", async () => {
  const cwd = await fixture();
  for (const depth of ["-2", "", "x"]) {
    const { stdout, code } = await smh(cwd, "tickets", "tree", "graph", `--recurse-depth=${depth}`);
    expect(code).toBe(1);
    expect(stdout).toBe("");
  }
});
