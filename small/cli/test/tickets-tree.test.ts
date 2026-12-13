import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const cli = join(import.meta.dir, "../src/cli.ts");

async function workspace(files: Record<string, string>): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "smh-tree-"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(cwd, path)), { recursive: true });
    await writeFile(join(cwd, path), content);
  }
  return cwd;
}

const ticket = (type: string, status: string, needs: string[] = []) =>
  `---\ntype: ${type}\nstatus: ${status}\n${needs.length ? `needs:\n${needs.map((n) => `  - "[[${n}]]"`).join("\n")}\n` : ""}---\n# ${type}\n`;

// graph → change-a → spike-a; graph → sub → research-a, sub → deep → change-b.
// change-a needs outside/lib (shown as a leaf, without part); research-a needs change-a and outside/lib (both already shown).
const graph = await workspace({
  ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\n',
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

async function run(cwd: string, ...args: string[]) {
  const proc = Bun.spawn(["bun", cli, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
  ]);
  return { stdout, stderr, code };
}

const smh = (...args: string[]) => run(graph, ...args);

const lines = (...rows: string[]) => rows.join("\n") + "\n";

// These tests check one tree; recursion has its own tests.
const g = (...args: string[]) => smh("tickets", "graph", "graph", "--recurse-depth=0", ...args);

const everything = lines(
  "graph [objective, running]",
  "  change-a [change, ready]",
  "    spike-a [spike, done]",
  "    outside/lib [change, done]",
  "  sub [objective, ready]",
  "    deep [objective, backlog]",
  "      change-b [change, backlog]",
  "    research-a [research, ready]",
);

test("depth cuts off descendants below it", async () => {
  const { stdout, code } = await g("--depth=1");
  expect(code).toBe(0);
  expect(stdout).toBe(lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "  sub [objective, ready]",
  ));
});

test("depth defaults to 2", async () => {
  expect((await g()).stdout).toBe((await g("--depth=2")).stdout);
});

test("depth 2 shows a task's research independent of fold", async () => {
  const expected = lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    spike-a [spike, done]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
    "    research-a [research, ready]",
  );
  expect((await g("--depth=2")).stdout).toBe(expected);
  expect((await g("--depth=2", "--fold=research")).stdout).toBe(expected);
});

test("depth 0 shows only the root", async () => {
  expect((await g("--depth=0")).stdout).toBe(lines("graph [objective, running]"));
});

test("depth -1 shows descendants unlimited", async () => {
  expect((await g("--depth=-1")).stdout).toBe(everything);
});

test("fold hides other types behind fold types", async () => {
  const { stdout } = await g("--depth=2", "--fold=objective");
  expect(stdout).toBe(lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    spike-a [spike, done]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
  ));
});

test("fold hides other types at any depth", async () => {
  const { stdout } = await g("--depth=-1", "--fold=objective");
  expect(stdout).not.toContain("research-a");
  expect(stdout).not.toContain("change-b");
  expect(stdout).toContain("deep [objective, backlog]");
});

test("fold keeps fold types visible within depth", async () => {
  const { stdout } = await g("--depth=1", "--fold=objective");
  expect(stdout).toContain("sub [objective, ready]");
  expect(stdout).not.toContain("deep");
});

test("fold never folds the root", async () => {
  const { stdout } = await g("--depth=1", "--fold=objective");
  expect(stdout).toContain("change-a [change, ready]");
});

test("fold keeps fold-type descendants behind hidden tickets", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\n',
    "root.tt.md": ticket("objective", "running"),
    "root/sub/objective.tt.md": ticket("objective", "ready"),
    "root/sub/research.tt.md": ticket("research", "ready"),
    "root/sub/research/deep/objective.tt.md": ticket("objective", "backlog"),
  });
  const { stdout, code } = await run(cwd, "tickets", "graph", "root", "--recurse-depth=0", "--fold=objective", "--depth=3");
  expect(code).toBe(0);
  expect(stdout).toBe(lines(
    "root [objective, running]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
  ));
});

test("fold accepts comma lists", async () => {
  const { stdout } = await g("--depth=-1", "--fold=objective,change");
  expect(stdout).toBe(lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
    "      change-b [change, backlog]",
  ));
});

test("fold accepts repeated options", async () => {
  const comma = await g("--depth=-1", "--fold=objective,change");
  expect((await g("--depth=-1", "--fold=objective", "--fold=change")).stdout).toBe(comma.stdout);
});

test("help describes depth", async () => {
  const { stdout, code } = await smh("tickets", "graph", "--help");
  expect(code).toBe(0);
  expect(stdout).toContain("--depth");
});

test("peek 0 hides other types behind folds", async () => {
  const { stdout } = await g("--depth=-1", "--fold=objective", "--peek-depth=0");
  expect(stdout).not.toContain("research-a");
  expect(stdout).toBe((await g("--depth=-1", "--fold=objective")).stdout);
});

test("peek 1 shows one level behind folds", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\n',
    "root.tt.md": ticket("objective", "running"),
    "root/sub/objective.tt.md": ticket("objective", "ready"),
    "root/sub/change.tt.md": ticket("change", "ready"),
    "root/sub/change/spike.tt.md": ticket("spike", "ready"),
  });
  const { stdout } = await run(cwd, "tickets", "graph", "root", "--recurse-depth=0", "--fold=objective", "--depth=-1", "--peek-depth=1");
  expect(stdout).toBe(lines(
    "root [objective, running]",
    "  sub [objective, ready]",
    "    change [change, ready]",
  ));
});

test("peek restarts at a nested fold type", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\n',
    "root.tt.md": ticket("objective", "running"),
    "root/sub/objective.tt.md": ticket("objective", "ready"),
    "root/sub/change.tt.md": ticket("change", "ready"),
    "root/sub/change/deep/objective.tt.md": ticket("objective", "backlog"),
    "root/sub/change/deep/spike.tt.md": ticket("spike", "ready"),
  });
  const { stdout } = await run(cwd, "tickets", "graph", "root", "--recurse-depth=0", "--fold=objective", "--depth=-1", "--peek-depth=1");
  expect(stdout).toBe(lines(
    "root [objective, running]",
    "  sub [objective, ready]",
    "    change [change, ready]",
    "      deep [objective, backlog]",
    "        spike [spike, ready]",
  ));
});

test("peek -1 shows all behind folds", async () => {
  expect((await g("--depth=-1", "--fold=objective", "--peek-depth=-1")).stdout).toBe(everything);
});

test("peek still obeys depth", async () => {
  const { stdout } = await g("--depth=2", "--fold=objective", "--peek-depth=-1");
  expect(stdout).toContain("research-a");
  expect(stdout).not.toContain("change-b");
});

test("help describes peek depth", async () => {
  expect((await smh("tickets", "graph", "--help")).stdout).toContain("--peek-depth");
});

test("rejects invalid peek depth", async () => {
  const { stdout, code } = await g("--peek-depth=-2");
  expect(code).toBe(1);
  expect(stdout).toBe("");
});

test("rejects invalid usage", async () => {
  for (const args of [["tickets", "graph"], ["tickets", "graph", "graph", "--depth=-2"], ["tickets", "graph", "graph", "--depth="], ["tickets", "graph", "missing"]]) {
    const { stdout, stderr, code } = await smh(...args);
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).not.toBe("");
  }
});
