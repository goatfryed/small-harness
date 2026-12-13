import { expect, test } from "bun:test";
import { lines, smh as run, ticket, workspace } from "./workspace.ts";

// graph → change-a → spike-a; graph → sub → research-a, sub → deep → change-b.
// change-a needs outside/lib (shown as a leaf, without part); research-a needs change-a and outside/lib (both already shown).
const graph = await workspace({
  ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\nstatuses:\n  running: { mmd-class: [in_progress], icon: "🟠" }\n  done: { mmd-class: [done, attention], icon: "⚠️" }\n',
  "graph.tt.md": ticket("objective", "running"),
  "graph/change-a.tt.md": ticket("change", "ready", ["outside/lib.tt"]),
  "graph/change-a/spike-a.tt.md": ticket("spike", "done"),
  "graph/sub/objective.tt.md": ticket("objective", "ready"),
  "graph/sub/research-a.tt.md": ticket("research", "ready", ["graph/change-a.tt", "outside/lib.tt"]),
  "graph/sub/deep/objective.tt.md": ticket("objective", "backlog"),
  "graph/sub/deep/change-b.tt.md": ticket("change", "backlog"),
  "outside/lib.tt.md": ticket("change", "done"),
  "outside/lib/part.tt.md": ticket("spike", "ready"),
});

const smh = (...args: string[]) => run(graph, ...args);

test("peek depth 1 shows the root's tickets and only the fold-type tickets of sub-objectives", async () => {
  const { stdout, code } = await smh("tickets", "tree", "graph", "--fold=objective", "--peek-depth=1");
  expect(code).toBe(0);
  expect(stdout).toBe(lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    spike-a [spike, done]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
  ));
});

test("peek depth defaults to 1", async () => {
  const explicit = await smh("tickets", "tree", "graph", "--fold=objective", "--peek-depth=1");
  expect((await smh("tickets", "tree", "graph", "--fold=objective")).stdout).toBe(explicit.stdout);
});

test("peek depth 2 shows the sub-objective's tickets", async () => {
  const { stdout } = await smh("tickets", "tree", "graph", "--fold=objective", "--peek-depth=2");
  expect(stdout).toBe(lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    spike-a [spike, done]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
    "    research-a [research, ready]",
  ));
});

test("peek depth 0 shows only fold-type descendants, even of the root", async () => {
  const { stdout } = await smh("tickets", "tree", "graph", "--fold=objective", "--peek-depth=0");
  expect(stdout).toBe(lines(
    "graph [objective, running]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
  ));
});

test("peek depth -1 and no fold types show every ticket", async () => {
  const all = lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    spike-a [spike, done]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
    "      change-b [change, backlog]",
    "    research-a [research, ready]",
  );
  expect((await smh("tickets", "tree", "graph", "--fold=objective", "--peek-depth=-1")).stdout).toBe(all);
  expect((await smh("tickets", "tree", "graph", "--peek-depth=0")).stdout).toBe(all);
});

test("fold takes repeated options and comma lists", async () => {
  const expected = lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
    "      change-b [change, backlog]",
  );
  expect((await smh("tickets", "tree", "graph", "--fold=objective,change")).stdout).toBe(expected);
  expect((await smh("tickets", "tree", "graph", "--fold=objective", "--fold=change")).stdout).toBe(expected);
});

test("rejects invalid usage", async () => {
  for (const args of [
    ["tickets", "tree"], ["tickets", "tree", "graph", "--peek-depth=-2"], ["tickets", "tree", "graph", "--depth=1"],
    ["tickets", "tree", "graph", "--peek-depth="], ["tickets", "tree", "missing"],
    ["tickets", "tree", "graph", "--output=json"], ["tickets", "tree", "graph", "--output=mermaid", "--recurse-depth=1"],
  ]) {
    const { stdout, stderr, code } = await smh(...args);
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).not.toBe("");
  }
});

test("output mermaid prints the same tree as a Mermaid flowchart and linked list, with status styling", async () => {
  const { stdout, code } = await smh("tickets", "tree", "graph", "--fold=objective", "--output=mermaid");
  expect(code).toBe(0);
  const rows = stdout.split("\n");
  expect(rows.filter((row) => row.startsWith("classDef "))).toHaveLength(9);
  expect(rows.filter((row) => !row.startsWith("classDef ")).join("\n")).toBe(lines(
    "# objective",
    "",
    "```mermaid",
    "---", "config:", "  layout: elk", "---",
    "flowchart RL",
    'tt_graph("objective<br/>🟠")', 'click tt_graph "graph.tt.md"',
    'tt_change_a("change<br/>❔")', 'click tt_change_a "graph/change-a.tt.md"',
    'tt_spike_a("spike<br/>⚠️")', 'click tt_spike_a "graph/change-a/spike-a.tt.md"',
    'tt_lib("change<br/>⚠️")', 'click tt_lib "outside/lib.tt.md"',
    'tt_sub_objective("objective<br/>❔")', 'click tt_sub_objective "graph/sub/objective.tt.md"',
    'tt_deep_objective("objective<br/>❔")', 'click tt_deep_objective "graph/sub/deep/objective.tt.md"',
    "tt_graph --- tt_change_a",
    "tt_change_a --- tt_spike_a",
    "tt_graph --- tt_sub_objective",
    "tt_sub_objective --- tt_deep_objective",
    "tt_lib --> tt_change_a",
    "class tt_graph in_progress",
    "class tt_spike_a,tt_lib done",
    "class tt_spike_a,tt_lib attention",
    "```",
    "",
    "- 🟠 [objective](graph.tt.md)",
    "  - ❔ [change](graph/change-a.tt.md)",
    "    - ⚠️ [spike](graph/change-a/spike-a.tt.md)",
    "    - ⚠️ [change](outside/lib.tt.md)",
    "  - ❔ [objective](graph/sub/objective.tt.md)",
    "    - ❔ [objective](graph/sub/deep/objective.tt.md)",
  ));
});

test("output defaults to plain", async () => {
  const plain = await smh("tickets", "tree", "graph", "--fold=objective", "--output=plain");
  expect(plain.stdout).toStartWith("graph [objective, running]\n");
  expect((await smh("tickets", "tree", "graph", "--fold=objective")).stdout).toBe(plain.stdout);
});
