import { expect, test } from "bun:test";
import type { Ticket } from "@small-harness/tiny-ticket/core";
import { renderMermaid, type Statuses } from "../src/tickets/mermaid.ts";
import { selectTree } from "../src/tickets/tree.ts";

/** Renders the full tree from `root`, as `smh tickets tree --output=mermaid --peek-depth=-1` does. */
function renderTree(root: Ticket, all: Ticket[], statuses: Statuses, index: string[] = []): string {
  return renderMermaid(selectTree(root, all, index, { fold: [], peekDepth: -1 }), statuses);
}

function ticket(key: string, needs: string[] | null = [], options: {
  title?: string; status?: string;
} = {}): Ticket {
  return {
    key, path: `${key}.md`, wikilink: `[[${key}]]`,
    title: options.title ?? key, type: "change", status: options.status ?? "idea", assignee: null,
    needs: needs?.map((key) => ({ key, status: null })) ?? null,
  };
}

const statuses = {
  idea: { "mmd-class": ["idea"], icon: "⚫" },
  done: { "mmd-class": ["done", "attention"], icon: "⚠️" },
};

function renderKeys(keys: string[]): string {
  const root = ticket("root.tt", keys);
  return renderTree(root, [root, ...keys.map((key) => ticket(key))], statuses, ["root"]);
}

test("renders ELK and right-to-left flowchart", () => {
  const root = ticket("root.tt");
  const graph = renderTree(root, [root], statuses);
  expect(graph).toMatch(/layout:\s*elk\b/);
  expect(graph).toMatch(/\bflowchart\s+RL\b/);
});

test("defines assigned classes after progress and attention assignments", () => {
  const classes = ["attention", "done", "escalation", "idea", "confirmed", "ready", "in_progress", "failed", "cancelled"];
  const root = ticket("root.tt");
  const graph = renderTree(root, [root], { idea: { "mmd-class": classes, icon: "⚫" } });
  const lines = graph.split("\n");
  const assignments = classes.map((name) => lines.indexOf(`class tt_root ${name}`));
  for (const [index, name] of classes.entries()) {
    const definition = lines.findIndex((line) => line.startsWith(`classDef ${name} `));
    expect(assignments[index]).toBeGreaterThanOrEqual(0);
    expect(definition).toBeGreaterThan(Math.max(...assignments));
  }
  for (const progress of ["idea", "ready", "in_progress", "failed", "done", "cancelled"]) {
    for (const attention of ["attention", "escalation", "confirmed"]) {
      expect(lines.indexOf(`class tt_root ${progress}`)).toBeLessThan(lines.indexOf(`class tt_root ${attention}`));
    }
  }
});

test("numbers normalized full-path collisions in key order", () => {
  const graph = renderKeys(["foo/bar---bar.tt", "foo/bar bar.tt", "baz/bar___bar.tt"]);
  const lines = graph.split("\n");
  expect(lines).toContain('tt_0foo_bar_bar("foo/bar bar.tt<br/>⚫")');
  expect(lines).toContain('tt_1foo_bar_bar("foo/bar---bar.tt<br/>⚫")');
  expect(lines).toContain('tt_baz_bar_bar("baz/bar___bar.tt<br/>⚫")');
});

test("lengthens normalized collisions and preserves distinct natural IDs", () => {
  const graph = renderKeys([
    "docs/ids/a/task.tt", "docs/ids/b/task.tt", "docs/ids/design-draft.tt",
    "docs/ids/a-b/x.tt", "docs/ids/a-b_x.tt", "docs/ids/a.b.tt", "docs/ids/a_b.tt",
    "docs/one/a/b.tt", "docs/two/a_b.tt", "docs/ids/c/b.tt", "docs/ids/docs_ids_a_b_2.tt",
  ]);
  const lines = graph.split("\n");
  for (const [key, id] of [
    ["docs/ids/a/task.tt", "tt_a_task"], ["docs/ids/b/task.tt", "tt_b_task"],
    ["docs/ids/design-draft.tt", "tt_design_draft"], ["docs/ids/a-b/x.tt", "tt_x"],
    ["docs/ids/a-b_x.tt", "tt_a_b_x"], ["docs/ids/a.b.tt", "tt_0docs_ids_a_b"],
    ["docs/ids/a_b.tt", "tt_1docs_ids_a_b"], ["docs/one/a/b.tt", "tt_one_a_b"],
    ["docs/two/a_b.tt", "tt_two_a_b"], ["docs/ids/c/b.tt", "tt_c_b"],
    ["docs/ids/docs_ids_a_b_2.tt", "tt_docs_ids_a_b_2"],
  ]) {
    expect(lines).toContain(`${id}("${key}<br/>⚫")`);
    expect(lines).toContain(`${id} --> tt_root`);
    expect(lines).toContain(`click ${id} "${key}.md"`);
    expect(lines.find((line) => line.endsWith(" idea"))?.split(" ")[1]?.split(",")).toContain(id!);
  }
});

test("reserves natural IDs even when their keys sort later", () => {
  const graph = renderKeys(["foo/bar---bar.tt", "foo/bar bar.tt", "z/0foo_bar_bar.tt"]);
  expect(graph.split("\n")).toContain('tt_1foo_bar_bar("foo/bar bar.tt<br/>⚫")');
  expect(graph.split("\n")).toContain('tt_2foo_bar_bar("foo/bar---bar.tt<br/>⚫")');
  expect(graph.split("\n")).toContain('tt_0foo_bar_bar("z/0foo_bar_bar.tt<br/>⚫")');
});

test("uses whole-segment endings and ignores unexported tickets", () => {
  const root = ticket("docs/root.tt", ["docs/task.tt", "docs/sub/task.tt", "docs/only.tt"]);
  const all = [root, ...["docs/task.tt", "docs/sub/task.tt", "docs/only.tt", "archive/only.tt"].map((key) => ticket(key))];
  const lines = renderTree(root, all, statuses, ["root"]).split("\n");
  expect(lines).toContain('tt_docs_task("docs/task.tt<br/>⚫")');
  expect(lines).toContain('tt_sub_task("docs/sub/task.tt<br/>⚫")');
  expect(lines).toContain('tt_only("docs/only.tt<br/>⚫")');
});

test("prefixes syntax words and normalizes punctuation", () => {
  const words = ["end", "graph", "subgraph", "class", "style", "click", "flowchart", "direction", "classDef", "linkStyle", "flowchart-elk", "interpolate", "_blank"];
  const graph = renderKeys(words.map((word) => `docs/${word}.tt`));
  for (const word of words) {
    expect(graph.split("\n")).toContain(`tt_${word.replace(/[^A-Za-z0-9]+/g, "_")}("docs/${word}.tt<br/>⚫")`);
  }
});

test("uses the same unique IDs in declarations, clicks, edges and classes", () => {
  const graph = renderKeys(["a/task.tt", "b/task.tt"]);
  const lines = graph.split("\n");
  const declarations = lines.flatMap((line) => /^([A-Za-z0-9_]+)\("/.exec(line)?.[1] ?? []);
  const ids = new Set(declarations);
  expect(ids.size).toBe(3);
  expect(ids.size).toBe(declarations.length);
  expect(lines).toContain("tt_a_task --> tt_root");
  expect(lines).toContain("tt_b_task --> tt_root");
  expect(lines).toContain('click tt_a_task "a/task.tt.md"');
  expect(lines).toContain('click tt_b_task "b/task.tt.md"');
  expect(lines).toContain("class tt_root,tt_a_task,tt_b_task idea");
});

test("escapes quotes in Mermaid labels", () => {
  const root = ticket("root.tt", [], { title: 'Say "hello"' });
  expect(renderTree(root, [root], statuses)).toContain('tt_root("Say &quot;hello&quot;<br/>⚫")');
});

test("unknown statuses use the fallback icon without a class", () => {
  const root = ticket("root.tt", [], { status: "unknown" });
  const graph = renderTree(root, [root], statuses);
  expect(graph).toContain('tt_root("root.tt<br/>❔")');
  expect(graph.split("\n").some((line) => line.startsWith("class "))).toBe(false);
});

test("lists hierarchy once and renders needs edges only within the tree", () => {
  const root = ticket("root.tt", ["a.tt", "outside/x.tt"]);
  const a = ticket("a.tt", ["root.tt"]);
  const group = ticket("group.tt", ["group/b.tt"]);
  const b = ticket("group/b.tt", ["a.tt"]);
  const outside = ticket("outside/x.tt");
  const outsideRoot = ticket("outside.tt");
  const text = renderTree(root, [root, a, group, b, outsideRoot, outside], statuses, ["root"]);
  expect(text.slice(text.lastIndexOf("```") + 3).trim()).toBe([
    "- ⚫ [root.tt](root.tt.md)", "  - ⚫ [a.tt](a.tt.md)", "  - ⚫ [group.tt](group.tt.md)",
    "    - ⚫ [group/b.tt](group/b.tt.md)", "  - ⚫ [outside.tt](outside.tt.md)",
    "    - ⚫ [outside/x.tt](outside/x.tt.md)",
  ].join("\n"));
  expect(text).toContain("tt_a --> tt_root");
  expect(text).toContain("tt_root --- tt_a");
  expect(text).toContain("tt_root --- tt_group");
  expect(text).toContain("tt_group --- tt_b");
  expect(text).not.toContain("tt_root --- tt_b");
  expect(text).toContain("tt_root --> tt_a");
  expect(text).toContain("tt_a --> tt_b");
  expect(text).toContain("tt_b --> tt_group");
  expect(text.split("\n").filter((line) => line === "tt_a --> tt_b")).toHaveLength(1);
  const subtree = renderTree(group, [root, a, group, b, outsideRoot, outside], statuses, ["root"]);
  // A needed ticket outside the subtree shows as a leaf with its needs arrow, but no folder line.
  expect(subtree).not.toContain("tt_root");
  expect(subtree).toContain("tt_group --- tt_b");
  expect(subtree).toContain("tt_b --> tt_group");
  expect(subtree).toContain("tt_a --> tt_b");
  expect(subtree).not.toContain("--- tt_a");
  expect(subtree).toEndWith("    - ⚫ [a.tt](a.tt.md)\n");
});

test("resolves needs links by exact key and ignores missing links", () => {
  const root = ticket("docs/index.tt");
  const a = ticket("docs/a.tt", ["docs/b.tt", "missing.tt", "duplicate.tt"]);
  const b = ticket("docs/b.tt", null);
  const c = ticket("docs/c.tt", ["docs/b.tt"]);
  const duplicates = [ticket("docs/one/duplicate.tt"), ticket("docs/two/duplicate.tt"), ticket("docs/other/docs/b.tt")];
  const graph = renderTree(root, [root, a, b, c, ...duplicates], statuses);
  expect(graph).toContain("tt_docs_b --> tt_a");
  expect(graph).toContain("tt_docs_b --> tt_c");
  expect(graph.split("\n").filter((line) => line.endsWith("--> tt_a"))).toEqual(["tt_docs_b --> tt_a"]);
});
