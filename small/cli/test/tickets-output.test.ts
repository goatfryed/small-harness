import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const cli = join(import.meta.dir, "../src/cli.ts");

const ticket = (title: string, type: string, status: string, needs: string[] = []) =>
  `---\ntype: ${type}\nstatus: ${status}\n${needs.length ? `needs:\n${needs.map((n) => `  - "[[${n}]]"`).join("\n")}\n` : ""}---\n# ${title}\n`;

// top → task, a → task-a (needs shared), a → deep → spike, b → task-b (needs shared); shared is an objective outside top.
const files: Record<string, string> = {
  ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\nstatuses:\n  ready: { mmd-class: [ready], icon: "🔵" }\n  backlog: { mmd-class: [idea], icon: "⚫" }\n  running: { mmd-class: [in_progress], icon: "🟠" }\n',
  "top.tt.md": ticket("Top", "objective", "running"),
  "top/task.tt.md": ticket("Task", "change", "ready"),
  "top/a/objective.tt.md": ticket("A", "objective", "ready"),
  "top/a/task-a.tt.md": ticket("Task A", "change", "ready", ["shared.tt"]),
  "top/a/deep/objective.tt.md": ticket("Deep", "objective", "backlog"),
  "top/a/deep/spike.tt.md": ticket("Spike", "spike", "ready"),
  "top/b/objective.tt.md": ticket("B", "objective", "backlog"),
  "top/b/task-b.tt.md": ticket("Task B", "change", "ready", ["shared.tt"]),
  "shared.tt.md": ticket("Shared", "objective", "ready"),
  "shared/leaf.tt.md": ticket("Leaf", "research", "ready"),
};

/** A fresh temp workspace with the fixture; each test writes into its own. */
async function workspace(): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "smh-output-"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(cwd, path)), { recursive: true });
    await writeFile(join(cwd, path), content);
  }
  return cwd;
}

async function graph(cwd: string, ...args: string[]) {
  const proc = Bun.spawn(["bun", cli, "tickets", "graph", "top", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, code };
}

const written = (cwd: string) => Array.from(new Bun.Glob("**/*.tree.md").scanSync({ cwd })).sort();
const read = (cwd: string, path: string) => readFile(join(cwd, path), "utf8");
const lines = (...rows: string[]) => rows.join("\n") + "\n";

// Plain trees of the fixture, as the recursion prints them.
const whole = lines(
  "top [objective, running]",
  "  a [objective, ready]",
  "    deep [objective, backlog]",
  "    task-a [change, ready]",
  "  b [objective, backlog]",
  "    task-b [change, ready]",
  "  task [change, ready]",
);
const rootTree = lines(
  "top [objective, running]",
  "  a [objective, ready]",
  "    deep [objective, backlog]",
  "  b [objective, backlog]",
  "  task [change, ready]",
);
const aTree = lines("a [objective, ready]", "  deep [objective, backlog]", "  task-a [change, ready]", "    shared [objective, ready]");
const bTree = lines("b [objective, backlog]", "  task-b [change, ready]", "    shared [objective, ready]");
const deepTree = lines("deep [objective, backlog]", "  spike [spike, ready]");
const sharedTree = lines("shared [objective, ready]", "  leaf [research, ready]");

const TOP = "top.tree.md";
const A = "top/a/objective.tree.md";
const B = "top/b/objective.tree.md";
const DEEP = "top/a/deep/objective.tree.md";
const SHARED = "shared.tree.md";
const listing = (...paths: string[]) => paths.map((path) => path + "\n").join("");

const plain = [
  ["none", "default", [], whole],
  ["none", "0", ["--recurse-depth=0"], whole],
  ["none", "1", ["--recurse-depth=1"], whole],
  ["objective", "default", ["--fold=objective"], rootTree + aTree + bTree + deepTree + sharedTree],
  ["objective", "0", ["--fold=objective", "--recurse-depth=0"], rootTree],
  ["objective", "1", ["--fold=objective", "--recurse-depth=1"], rootTree + aTree + bTree],
] as const;

describe("output plain", () => {
  test.each(plain)(
    "fold %s, recurse-depth %s prints the selected trees to stdout, no files",
    async (_fold, _depth, args, expected) => {
      const cwd = await workspace();
      const { stdout, code } = await graph(cwd, "--output=plain", ...args);
      expect(code).toBe(0);
      expect(stdout).toBe(expected);
      expect(written(cwd)).toEqual([]);
    },
  );

  test("omitting --output prints the same as --output=plain", async () => {
    const cwd = await workspace();
    expect((await graph(cwd, "--fold=objective")).stdout).toBe((await graph(cwd, "--output=plain", "--fold=objective")).stdout);
  });
});

describe("output md", () => {
  const md = [
    ["none", "default", [], [TOP]],
    ["none", "0", ["--recurse-depth=0"], [TOP]],
    ["none", "1", ["--recurse-depth=1"], [TOP]],
    ["objective", "default", ["--fold=objective"], [TOP, A, B, DEEP, SHARED]],
    ["objective", "0", ["--fold=objective", "--recurse-depth=0"], [TOP]],
    ["objective", "1", ["--fold=objective", "--recurse-depth=1"], [TOP, A, B]],
  ] as const;

  test.each(md)(
    "fold %s, recurse-depth %s lists the written files on stdout",
    async (_fold, _depth, args, paths) => {
      const cwd = await workspace();
      const { stdout, code } = await graph(cwd, "--output=md", ...args);
      expect(code).toBe(0);
      expect(stdout).toBe(listing(...paths));
    },
  );

  test.each(md)(
    "fold %s, recurse-depth %s writes exactly the listed files, each next to its ticket",
    async (_fold, _depth, args, paths) => {
      const cwd = await workspace();
      await graph(cwd, "--output=md", ...args);
      expect(written(cwd)).toEqual([...paths].sort());
    },
  );

  test("without fold the one file holds the whole tree, with no folder icon or tree link", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--depth=-1");
    const text = await read(cwd, TOP);
    for (const title of ["Top", "A", "Deep", "Spike", "Task A", "Shared", "B", "Task B", "Task"]) expect(text).toContain(`[${title}](`);
    expect(text).not.toContain("📁");
    expect(text).not.toContain("[tree](");
    expect(text).not.toContain("Leaf");
  });

  test("a file holds the mermaid graph", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective");
    const text = await read(cwd, A);
    expect(text).toStartWith("# A\n\n```mermaid\n");
    expect(text).toContain("flowchart RL");
    expect(text).toContain("tt_a_objective --- tt_task_a");
    expect(text).toContain("tt_shared --> tt_task_a");
    expect(text).toContain("class tt_a_objective,tt_task_a,tt_shared ready");
  });

  test("a file holds the table with links relative to its folder", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective");
    expect((await read(cwd, A)).split("```\n\n")[1]).toBe(lines(
      "- 🔵 [A](objective.tt.md)",
      "  - ⚫ 📁 [Deep](deep/objective.tt.md) [tree](./deep/objective.tree.md)",
      "  - 🔵 [Task A](task-a.tt.md)",
      "    - 🔵 📁 [Shared](../../shared.tt.md) [tree](../../shared.tree.md)",
    ));
  });

  test("folded tickets show a folder icon in the graph", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective");
    const text = await read(cwd, TOP);
    expect(text).toContain('tt_a_objective("📁 A<br/>🔵")');
    expect(text).toContain('tt_top("Top<br/>🟠")');
  });

  test("the root of a file has no folder icon", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective");
    expect(await read(cwd, A)).not.toContain("📁 A");
  });

  test("a folded ticket links its own tree file", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective");
    const text = await read(cwd, TOP);
    expect(text).toContain("- 🔵 📁 [A](top/a/objective.tt.md) [tree](./top/a/objective.tree.md)");
    expect(text).toContain("- ⚫ 📁 [B](top/b/objective.tt.md) [tree](./top/b/objective.tree.md)");
  });

  test("a folded ticket without a selected tree has no link", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective", "--recurse-depth=1");
    const text = await read(cwd, A);
    expect(text).toContain("📁 [Deep](deep/objective.tt.md)\n");
    expect(text).not.toContain("[tree](./deep/");
  });

  test("a ticket needed from two trees has one file", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective");
    expect(written(cwd).filter((path) => path === SHARED)).toHaveLength(1);
    expect(await read(cwd, B)).toContain("[tree](../../shared.tree.md)");
  });

  test("the folder tree file holds the folder's own tickets", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective");
    expect((await read(cwd, SHARED)).split("```\n\n")[1]).toBe(lines("- 🔵 [Shared](shared.tt.md)", "  - 🔵 [Leaf](shared/leaf.tt.md)"));
  });

  test("--depth limits the tickets in every file", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective", "--depth=1");
    expect(await read(cwd, TOP)).not.toContain("[Deep]");
    expect(await read(cwd, A)).not.toContain("[Shared]");
    expect(await read(cwd, A)).toContain("[Deep]");
  });

  test("--peek-depth shows tickets behind folds in every file", async () => {
    const cwd = await workspace();
    await graph(cwd, "--output=md", "--fold=objective", "--peek-depth=1");
    expect(await read(cwd, TOP)).toContain("[Task A](top/a/task-a.tt.md)");
    expect(await read(cwd, TOP)).not.toContain("[Task A](top/a/task-a.tt.md)\n    ");
    expect(await read(cwd, TOP)).not.toContain("[Spike]");
  });

  test("an existing file is overwritten", async () => {
    const cwd = await workspace();
    await writeFile(join(cwd, TOP), "stale\n");
    await graph(cwd, "--output=md");
    expect(await read(cwd, TOP)).not.toContain("stale");
  });
});

describe("output option", () => {
  test("rejects mermaid as a value", async () => {
    const cwd = await workspace();
    const { stdout, code } = await graph(cwd, "--output=mermaid");
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(written(cwd)).toEqual([]);
  });

  test("help describes the output option", async () => {
    const proc = Bun.spawn(["bun", cli, "tickets", "graph", "--help"], { stdout: "pipe" });
    expect(await new Response(proc.stdout).text()).toContain("--output=plain|md");
  });
});

describe("output md write errors", () => {
  /** A workspace where a directory occupies the file path of the A tree, so writing it fails. */
  async function blocked() {
    const cwd = await workspace();
    await mkdir(join(cwd, A), { recursive: true });
    return cwd;
  }

  test("an unwritable target leaves the other files written", async () => {
    const cwd = await blocked();
    await graph(cwd, "--output=md", "--fold=objective");
    expect(written(cwd).filter((path) => path !== A)).toEqual([TOP, B, DEEP, SHARED].sort());
  });

  test("an unwritable target is named on stderr", async () => {
    const { stderr } = await graph(await blocked(), "--output=md", "--fold=objective");
    expect(stderr).toContain(A);
  });

  test("an unwritable target exits non-zero", async () => {
    const { code } = await graph(await blocked(), "--output=md", "--fold=objective");
    expect(code).not.toBe(0);
  });

  test("an unwritable target is left out of the stdout listing", async () => {
    const { stdout } = await graph(await blocked(), "--output=md", "--fold=objective");
    expect(stdout).toBe(listing(TOP, B, DEEP, SHARED));
  });
});
