import { expect, test } from "bun:test";
import type { Ticket } from "../src/core/index.ts";
import { renderTree } from "../src/core/render.ts";

function ticket(key: string, dependencies: string[] = [], options: {
  title?: string; status?: string; blocks?: string[];
} = {}): Ticket {
  return {
    key, path: `${key}.md`, wikilink: `[[${key}]]`,
    title: options.title ?? key, type: "change", status: options.status ?? "idea", assignee: null,
    dependencies: dependencies.map((key) => ({ key })), dependents: [],
    blocks: (options.blocks ?? []).map((key) => ({ key })), blockedBy: [],
  };
}

const statuses = {
  idea: { "mmd-class": ["idea"], icon: "⚫" },
  done: { "mmd-class": ["done", "attention"], icon: "⚠️" },
};

function renderKeys(keys: string[]): string {
  const root = ticket("root.tt", keys);
  return renderTree(root, [root, ...keys.map((key) => ticket(key))], statuses);
}

test("renders ELK and right-to-left flowchart", () => {
  const root = ticket("root.tt");
  expect(renderTree(root, [root], statuses)).toContain("```mermaid\n---\nconfig:\n  layout: elk\n---\nflowchart RL\n");
});

test("uses the built-in palette after class assignments", () => {
  const root = ticket("root.tt", [], { status: "done" });
  const graph = renderTree(root, [root], statuses);
  const lines = graph.split("\n");
  expect(lines.filter((line) => line.startsWith("classDef "))).toEqual([
    "classDef idea fill:#1A1A1A,stroke:#777D89,stroke-width:2px",
    "classDef ready fill:#1E2D3C,stroke:#6495C4,stroke-width:2px",
    "classDef in_progress fill:#352719,stroke:#FF850A,stroke-width:2px",
    "classDef failed fill:#3A1A1E,stroke:#B83A48,stroke-width:2px",
    "classDef done fill:#1B3029,stroke:#2D936C,stroke-width:2px",
    "classDef cancelled fill:#111111,stroke:#555555,stroke-width:2px,stroke-dasharray:4 4,color:#888888",
    "classDef attention stroke:#E0B000,stroke-width:6px",
    "classDef escalation stroke:#B83A48,stroke-width:6px",
    "classDef confirmed stroke:#2D936C,stroke-width:6px",
  ]);
  expect(lines.indexOf("class tt_root done")).toBeLessThan(lines.indexOf("class tt_root attention"));
  expect(lines.indexOf("class tt_root attention")).toBeLessThan(lines.findIndex((line) => line.startsWith("classDef ")));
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
    expect(lines).toContain(`${id} -.-> tt_root`);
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
  const root = ticket("root.tt", ["docs/task.tt", "archive/docs/task.tt", "docs/only.tt"]);
  const all = [root, ...["docs/task.tt", "archive/docs/task.tt", "docs/only.tt", "archive/only.tt"].map((key) => ticket(key))];
  const lines = renderTree(root, all, statuses).split("\n");
  expect(lines).toContain('tt_docs_task("docs/task.tt<br/>⚫")');
  expect(lines).toContain('tt_archive_docs_task("archive/docs/task.tt<br/>⚫")');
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
  expect(lines).toContain("tt_a_task -.-> tt_root");
  expect(lines).toContain("tt_b_task -.-> tt_root");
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

test("lists repeated and cyclic tickets once more without children", () => {
  const root = ticket("root.tt", ["a.tt", "b.tt"]);
  const a = ticket("a.tt", ["root.tt"]);
  const b = ticket("b.tt", ["a.tt"]);
  const text = renderTree(root, [root, a, b], statuses);
  expect(text.slice(text.lastIndexOf("```") + 3).trim()).toBe([
    "- ⚫ [root.tt](root.tt.md)", "  - ⚫ [a.tt](a.tt.md)",
    "    - ⚫ [root.tt](root.tt.md)", "  - ⚫ [b.tt](b.tt.md)", "    - ⚫ [a.tt](a.tt.md)",
  ].join("\n"));
});
