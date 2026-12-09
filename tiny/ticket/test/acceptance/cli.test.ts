import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { exists, read, ticket, workspace } from "./harness.ts";

const repo = join(import.meta.dir, "../..");

async function tt(cwd: string, ...args: string[]) {
  const { bin } = await Bun.file(join(repo, "package.json")).json();
  const proc = Bun.spawn(["bun", join(repo, bin.tt), ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, code, output: stdout + stderr };
}

const STATUSES = `statuses:
  idea:      { mmd-class: [idea], icon: "⚫" }
  proposed:  { mmd-class: [ready, attention], icon: "ℹ️" }
  ready:     { mmd-class: [ready], icon: "🔵" }
  running:   { mmd-class: [in_progress], icon: "🟠" }
  done:      { mmd-class: [done, attention], icon: "⚠️" }
`;
const config = `paths:\n  - "docs/**"\n${STATUSES}`;

// objective -> api (blocks objective), cli (dependency only) ; cli -> api (blocks cli)
const ROOT = "docs/goal/objective.tt";
const API = "docs/goal/tasks/api/change.tt";
const CLI = "docs/goal/tasks/cli/change.tt";
const OUTSIDE = "docs/other/unrelated.tt";

function board(extra: Record<string, string> = {}) {
  return workspace({
    ".tiny-ticket.yaml": config,
    [`${ROOT}.md`]: ticket(`type: objective\nstatus: running\ndependencies:\n  - "[[${API}]]"\n  - "[[${CLI}]]"`, "# Ship the goal\n"),
    [`${API}.md`]: ticket(`type: change\nstatus: done\nblocks:\n  - "[[${ROOT}]]"\n  - "[[${CLI}]]"`, "# Draft the API\n"),
    [`${CLI}.md`]: ticket(`type: change\nstatus: mystery\ndependencies:\n  - "[[${API}]]"`, "# Build the CLI\n"),
    [`${OUTSIDE}.md`]: ticket("type: change\nstatus: idea", "# Unrelated\n"),
    ...extra,
  });
}

const id = (key: string) => `tt_${({ [ROOT]: "objective", [API]: "api_change", [CLI]: "cli_change", [OUTSIDE]: "unrelated" })[key]!}`;
const mermaid = (text: string) => /```mermaid\n([\s\S]*?)\n```/.exec(text)?.[1] ?? "";

function expectGraphReferences(graph: string) {
  const lines = graph.split("\n");
  const declarations = lines.flatMap((line) => /^([A-Za-z0-9_-]+)\("/.exec(line)?.[1] ?? []);
  const ids = new Set(declarations);
  expect(ids.size).toBe(declarations.length);
  const references = lines.flatMap((line) => {
    const click = /^click ([A-Za-z0-9_-]+) "/.exec(line);
    if (click) return [click[1]!];
    const edge = /^([A-Za-z0-9_-]+) (?:-->|-\.->) ([A-Za-z0-9_-]+)$/.exec(line);
    if (edge) return [edge[1]!, edge[2]!];
    const classes = /^class ([A-Za-z0-9_,-]+) [A-Za-z0-9_-]+$/.exec(line);
    return classes ? classes[1]!.split(",") : [];
  });
  expect(references.length).toBeGreaterThan(0);
  for (const ref of references) expect(ids.has(ref)).toBe(true);
}

describe("tt export", () => {
  test("writes {root path with .tt replaced by .tree} and prints its path", async () => {
    const cwd = await board();

    const run = await tt(cwd, "export", `--root=${ROOT}.md`, "--format=md");

    expect(run.code).toBe(0);
    expect(run.stdout).toContain("docs/goal/objective.tree.md");
    expect(await exists(cwd, "docs/goal/objective.tree.md")).toBe(true);
  });

  test("accepts any ticket ref as root and defaults to md", async () => {
    const cwd = await board();

    expect((await tt(cwd, "export", "--root=objective")).code).toBe(0);
    expect(await exists(cwd, "docs/goal/objective.tree.md")).toBe(true);
  });

  test("starts with the root's title as heading, then a mermaid flowchart", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);

    const text = await read(cwd, "docs/goal/objective.tree.md");

    expect(text).toStartWith("# Ship the goal\n");
    expect(mermaid(text)).toStartWith("---\nconfig:\n  layout: elk\n---\nflowchart RL\n");
  });

  test("includes the root and its transitive dependencies, not unrelated tickets", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${CLI}`);

    const graph = mermaid(await read(cwd, "docs/goal/tasks/cli/change.tree.md"));

    expect(graph).toContain(`${id(CLI)}(`);
    expect(graph).toContain(`${id(API)}(`);
    expect(graph).not.toContain(id(ROOT));
    expect(graph).not.toContain(id(OUTSIDE));
  });

  test("uses shortest unique endings, normalizes paths and resolves collisions", async () => {
    const root = "docs/ids/root.tt";
    const keys = ["docs/ids/a/task.tt", "docs/ids/b/task.tt", "docs/ids/design-draft.tt",
      "docs/ids/a-b/x.tt", "docs/ids/a-b_x.tt", "docs/ids/a.b.tt", "docs/ids/a_b.tt",
      "docs/one/a/b.tt", "docs/two/a_b.tt", "docs/ids/c/b.tt", "docs/ids/docs_ids_a_b_2.tt"];
    const files: Record<string, string> = {
      [`${root}.md`]: ticket(`type: change\nstatus: idea\ndependencies:\n${keys.map((key) => `  - "[[${key}]]"`).join("\n")}`, "# Root\n"),
    };
    for (const key of keys) files[`${key}.md`] = ticket("type: change\nstatus: idea", `# ${key}\n`);
    const cwd = await board(files);
    expect((await tt(cwd, "export", `--root=${root}`)).code).toBe(0);
    const graph = mermaid(await read(cwd, "docs/ids/root.tree.md"));
    const lines = graph.split("\n");
    expectGraphReferences(graph);
    for (const [key, ending] of [
      [keys[0], "a_task"], [keys[1], "b_task"], [keys[2], "design_draft"],
      [keys[3], "x"], [keys[4], "a_b_x"],
      [keys[5], "0docs_ids_a_b"], [keys[6], "1docs_ids_a_b"],
      [keys[7], "one_a_b"], [keys[8], "two_a_b"], [keys[9], "c_b"], [keys[10], "docs_ids_a_b_2"],
    ]) {
      const node = `tt_${ending}`;
      expect(lines).toContain(`${node}("${key}<br/>⚫")`);
      expect(lines).toContain(`${node} -.-> tt_root`);
      expect(lines).toContain(`click ${node} "${key!.replace(/^docs\/ids\//, "").replace(/^docs\/(one|two)\//, "../$1/")}.md"`);
      expect(lines.find((line) => line.endsWith(" idea"))?.split(" ")[1]?.split(",")).toContain(node);
    }
  });

  test("numbers every fully colliding path in key order, without numbering distinct paths", async () => {
    const root = "root.tt";
    const keys = ["foo/bar---bar.tt", "foo/bar bar.tt", "baz/bar___bar.tt"];
    const files: Record<string, string> = {
      ".tiny-ticket.yaml": `paths: ["**"]\n${STATUSES}`,
      [`${root}.md`]: ticket(`type: change\nstatus: idea\ndependencies:\n${keys.map((key) => `  - "[[${key}]]"`).join("\n")}`, "# Root\n"),
    };
    for (const key of keys) files[`${key}.md`] = ticket("type: change\nstatus: idea", `# ${key}\n`);
    const cwd = await workspace(files);
    expect((await tt(cwd, "export", `--root=${root}`)).code).toBe(0);
    const graph = mermaid(await read(cwd, "root.tree.md"));
    const lines = graph.split("\n");
    expectGraphReferences(graph);
    expect(lines).toContain('tt_0foo_bar_bar("foo/bar bar.tt<br/>⚫")');
    expect(lines).toContain('tt_1foo_bar_bar("foo/bar---bar.tt<br/>⚫")');
    expect(lines).toContain('tt_baz_bar_bar("baz/bar___bar.tt<br/>⚫")');
  });

  test("skips numbered IDs reserved by natural IDs", async () => {
    const root = "root.tt";
    const keys = ["foo/bar---bar.tt", "foo/bar bar.tt", "z/0foo_bar_bar.tt"];
    const files: Record<string, string> = {
      ".tiny-ticket.yaml": `paths: ["**"]\n${STATUSES}`,
      [`${root}.md`]: ticket(`type: change\nstatus: idea\ndependencies:\n${keys.map((key) => `  - "[[${key}]]"`).join("\n")}`, "# Root\n"),
    };
    for (const key of keys) files[`${key}.md`] = ticket("type: change\nstatus: idea", `# ${key}\n`);
    const cwd = await workspace(files);
    expect((await tt(cwd, "export", `--root=${root}`)).code).toBe(0);
    const graph = mermaid(await read(cwd, "root.tree.md"));
    const lines = graph.split("\n");
    expectGraphReferences(graph);
    expect(lines).toContain('tt_1foo_bar_bar("foo/bar bar.tt<br/>⚫")');
    expect(lines).toContain('tt_2foo_bar_bar("foo/bar---bar.tt<br/>⚫")');
    expect(lines).toContain('tt_0foo_bar_bar("z/0foo_bar_bar.tt<br/>⚫")');
  });

  test("shortens against exported tickets only and handles one key ending in another", async () => {
    const root = "docs/root.tt";
    const keys = ["docs/task.tt", "archive/docs/task.tt", "docs/only.tt"];
    const files: Record<string, string> = {
      ".tiny-ticket.yaml": `paths: ["**"]\n${STATUSES}`,
      [`${root}.md`]: ticket(`type: change\nstatus: idea\ndependencies:\n${keys.map((key) => `  - "[[${key}]]"`).join("\n")}`, "# Root\n"),
      "archive/only.tt.md": ticket("type: change\nstatus: idea", "# Outside\n"),
    };
    for (const key of keys) files[`${key}.md`] = ticket("type: change\nstatus: idea", `# ${key}\n`);
    const cwd = await workspace(files);
    expect((await tt(cwd, "export", `--root=${root}`)).code).toBe(0);
    const graph = mermaid(await read(cwd, "docs/root.tree.md"));
    const lines = graph.split("\n");
    expectGraphReferences(graph);
    expect(lines).toContain('tt_docs_task("docs/task.tt<br/>⚫")');
    expect(lines).toContain('tt_archive_docs_task("archive/docs/task.tt<br/>⚫")');
    expect(lines).toContain('tt_only("docs/only.tt<br/>⚫")');
    expect(graph).not.toContain("Outside");
  });

  test("prefixes Mermaid syntax words and other IDs", async () => {
    const keywords = ["END", "graph", "subgraph", "class", "style", "click", "flowchart", "direction", "classDef", "linkStyle", "flowchart-elk", "interpolate", "_blank"];
    const root = "end.tt";
    const keys = [...keywords.map((word) => `docs/${word}.tt`), "docs/end.tt", "docs/end_node.tt"];
    const files: Record<string, string> = {
      ".tiny-ticket.yaml": `paths: ["**"]\n${STATUSES}`,
      [`${root}.md`]: ticket(`type: change\nstatus: idea\ndependencies:\n${keys.map((key) => `  - "[[${key}]]"`).join("\n")}`, "# Root\n"),
    };
    for (const key of keys) files[`${key}.md`] = ticket("type: change\nstatus: idea", `# ${key}\n`);
    const cwd = await workspace(files);
    expect((await tt(cwd, "export", `--root=${root}`)).code).toBe(0);
    const graph = mermaid(await read(cwd, "end.tree.md"));
    const lines = graph.split("\n");
    expectGraphReferences(graph);
    expect(lines).toContain('tt_end("Root<br/>⚫")');
    expect(lines).toContain('tt_docs_end("docs/end.tt<br/>⚫")');
    expect(lines).toContain('tt_end_node("docs/end_node.tt<br/>⚫")');
    for (const word of keywords) expect(lines).toContain(`tt_${word.replace(/[^A-Za-z0-9]+/g, "_")}("docs/${word}.tt<br/>⚫")`);
  });

  test("labels nodes with the title and the status icon on its own line, and links their files", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);

    const graph = mermaid(await read(cwd, "docs/goal/objective.tree.md"));

    expect(graph).toContain(`${id(ROOT)}("Ship the goal<br/>🟠")`);
    expect(graph).toContain(`${id(API)}("Draft the API<br/>⚠️")`);
    expect(graph).toContain(`click ${id(API)} "tasks/api/change.tt.md"`);
  });

  test("an unlisted status gets the icon ❔ and no class", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);

    const graph = mermaid(await read(cwd, "docs/goal/objective.tree.md"));

    expect(graph).toContain(`${id(CLI)}("Build the CLI<br/>❔")`);
    expect(graph.split("\n").filter((l) => /^\s*class\s/.test(l)).join("\n")).not.toContain(id(CLI));
  });

  test("edges run from prerequisite to dependent: solid with a block, dotted for a dependency only", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);

    const graph = mermaid(await read(cwd, "docs/goal/objective.tree.md"));

    expect(graph).toMatch(new RegExp(`${id(API)}\\s*-->\\s*${id(ROOT)}`));
    expect(graph).toMatch(new RegExp(`${id(CLI)}\\s*-\\.->\\s*${id(ROOT)}`));
    expect(graph).toMatch(new RegExp(`${id(API)}\\s*-->\\s*${id(CLI)}`));
  });

  test("assigns the configured classes after nodes and edges, then the built-in class definitions", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);

    const lines = mermaid(await read(cwd, "docs/goal/objective.tree.md")).split("\n").map((l) => l.trim());
    const classLines = lines.filter((l) => l.startsWith("class "));
    const lastEdge = Math.max(...lines.map((l, i) => (/-->|-\.->/.test(l) ? i : -1)));
    const firstClass = lines.findIndex((l) => l.startsWith("class "));
    const firstDef = lines.findIndex((l) => l.startsWith("classDef "));

    expect(classLines).toContain(`class ${id(ROOT)} in_progress`);
    expect(classLines.some((l) => l.startsWith("class ") && l.endsWith(" done") && l.includes(id(API)))).toBe(true);
    expect(classLines.some((l) => l.endsWith(" attention") && l.includes(id(API)))).toBe(true);
    expect(firstClass).toBeGreaterThan(lastEdge);
    expect(firstDef).toBeGreaterThan(Math.max(...lines.map((l, i) => (l.startsWith("class ") ? i : -1))));
    expect(lines.filter((l) => l.startsWith("classDef "))).toEqual([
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
  });

  test("lists the tree nested, root first, with icons and links; repeated tickets appear without children", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);

    const text = await read(cwd, "docs/goal/objective.tree.md");
    const list = text.slice(text.lastIndexOf("```") + 3).trim();

    expect(list).toBe(
      [
        "- 🟠 [Ship the goal](objective.tt.md)",
        "  - ⚠️ [Draft the API](tasks/api/change.tt.md)",
        "  - ❔ [Build the CLI](tasks/cli/change.tt.md)",
        "    - ⚠️ [Draft the API](tasks/api/change.tt.md)",
      ].join("\n"),
    );
  });

  test("follows cycles once", async () => {
    const A = "docs/cycle/a.tt";
    const B = "docs/cycle/b.tt";
    const cwd = await board({
      [`${A}.md`]: ticket(`type: change\nstatus: idea\ndependencies:\n  - "[[${B}]]"`, "# A\n"),
      [`${B}.md`]: ticket(`type: change\nstatus: idea\ndependencies:\n  - "[[${A}]]"`, "# B\n"),
    });

    const run = await tt(cwd, "export", `--root=${A}`);

    expect(run.code).toBe(0);
    const text = await read(cwd, "docs/cycle/a.tree.md");
    expect(text).toContain("- ⚫ [A](a.tt.md)\n  - ⚫ [B](b.tt.md)\n    - ⚫ [A](a.tt.md)");
  });

  test("fails for a root that matches no ticket, or several", async () => {
    const cwd = await board();

    const none = await tt(cwd, "export", "--root=nothing-here");
    expect(none.code).not.toBe(0);
    expect(none.stderr).toContain("nothing-here");

    const several = await tt(cwd, "export", "--root=change");
    expect(several.code).not.toBe(0);
    expect(several.stderr).toContain(API);
    expect(several.stderr).toContain(CLI);
  });
});

describe("tt check", () => {
  test("passes valid tickets with exit code 0", async () => {
    const cwd = await board();

    const run = await tt(cwd, "check", ROOT, API);

    expect(run.code).toBe(0);
  });

  test("reports an unlisted status as an error, one line per finding", async () => {
    const cwd = await board();

    const run = await tt(cwd, "check", CLI);

    expect(run.code).not.toBe(0);
    expect(run.output).toContain(`${CLI}.md: error unknown-status`);
  });

  test("reports invalid frontmatter", async () => {
    const cwd = await board({
      "docs/bad/no-frontmatter.tt.md": "# Just a body\n",
      "docs/bad/no-type.tt.md": ticket("status: idea", "# No type\n"),
      "docs/bad/plain-deps.tt.md": ticket("type: change\nstatus: idea\ndependencies:\n  - some-slug: relation", "# Plain\n"),
    });

    for (const path of ["docs/bad/no-frontmatter.tt.md", "docs/bad/no-type.tt.md", "docs/bad/plain-deps.tt.md"]) {
      const run = await tt(cwd, "check", path);
      expect(run.code).not.toBe(0);
      expect(run.output).toContain(`${path}: error frontmatter`);
    }
  });

  test("reports links to missing tickets", async () => {
    const cwd = await board({
      "docs/bad/dangling.tt.md": ticket(`type: change\nstatus: idea\ndependencies:\n  - "[[docs/nowhere.tt]]"`, "# Dangling\n"),
    });

    const run = await tt(cwd, "check", "docs/bad/dangling.tt.md");

    expect(run.code).not.toBe(0);
    expect(run.output).toContain("docs/bad/dangling.tt.md: error missing-link");
  });

  test("reports a ref that matches no ticket, such as a file not named *.tt.md", async () => {
    const cwd = await board({ "docs/plain/task.md": ticket("type: change\nstatus: idea", "# Plain\n") });

    const run = await tt(cwd, "check", "docs/plain/task.md");

    expect(run.code).not.toBe(0);
    expect(run.output).toContain("missing-ticket");
  });

  test("checks every ticket without refs", async () => {
    const cwd = await board();

    const run = await tt(cwd, "check");

    expect(run.code).not.toBe(0);
    expect(run.output).toContain(`${CLI}.md: error unknown-status`);
    expect(run.output).not.toContain(`${ROOT}.md:`);
  });
});
