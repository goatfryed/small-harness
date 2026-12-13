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

test("peeks with limited depth", async () => {
  const { stdout, code } = await smh("tickets", "graph", "graph", "--fold=objective", "--peek-depth=1");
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

test("peek depth defaults to 2", async () => {
  const explicit = await smh("tickets", "graph", "graph", "--fold=objective", "--peek-depth=2");
  expect((await smh("tickets", "graph", "graph", "--fold=objective")).stdout).toBe(explicit.stdout);
});

test("peeks into sub-objectives", async () => {
  const { stdout } = await smh("tickets", "graph", "graph", "--fold=objective", "--peek-depth=2");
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

test("peek depth 0 folds the root", async () => {
  const { stdout } = await smh("tickets", "graph", "graph", "--fold=objective", "--peek-depth=0");
  expect(stdout).toBe(lines(
    "graph [objective, running]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
  ));
});

test("peek depth -1 treats descendant depth unlimited", async () => {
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
  expect((await smh("tickets", "graph", "graph", "--fold=objective", "--peek-depth=-1")).stdout).toBe(all);
});

test("no fold types show all tickets", async () => {
  const unlimited = await smh("tickets", "graph", "graph", "--fold=objective", "--peek-depth=-1");
  expect((await smh("tickets", "graph", "graph", "--peek-depth=0")).stdout).toBe(unlimited.stdout);
});

test("fold accepts comma lists", async () => {
  const expected = lines(
    "graph [objective, running]",
    "  change-a [change, ready]",
    "    spike-a [spike, done]",
    "    outside/lib [change, done]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
    "      change-b [change, backlog]",
    "    research-a [research, ready]",
  );
  expect((await smh("tickets", "graph", "graph", "--fold=objective,change")).stdout).toBe(expected);
});

test("fold accepts repeated options", async () => {
  const comma = await smh("tickets", "graph", "graph", "--fold=objective,change");
  expect((await smh("tickets", "graph", "graph", "--fold=objective", "--fold=change")).stdout).toBe(comma.stdout);
});

test("hides other task types behind folded types", async () => {
  const { stdout } = await smh("tickets", "graph", "graph", "--fold=objective", "--peek-depth=1");
  expect(stdout).not.toContain("research-a");
  expect(stdout).toContain("deep [objective, backlog]");
});

test("shows fold-type descendants through hidden tickets", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\n',
    "root.tt.md": ticket("objective", "running"),
    "root/sub/objective.tt.md": ticket("objective", "ready"),
    "root/sub/research.tt.md": ticket("research", "ready"),
    "root/sub/research/deep/objective.tt.md": ticket("objective", "backlog"),
  });
  const { stdout, code } = await run(cwd, "tickets", "graph", "root", "--fold=objective", "--peek-depth=1");
  expect(code).toBe(0);
  expect(stdout).toBe(lines(
    "root [objective, running]",
    "  sub [objective, ready]",
    "    deep [objective, backlog]",
  ));
});

test("help describes graph options", async () => {
  const { stdout, code } = await smh("tickets", "graph", "--help");
  expect(code).toBe(0);
  expect(stdout).toContain("--peek-depth");
});

test("rejects invalid usage", async () => {
  for (const args of [["tickets", "graph"], ["tickets", "graph", "graph", "--peek-depth=-2"], ["tickets", "graph", "graph", "--depth=1"], ["tickets", "graph", "graph", "--peek-depth="], ["tickets", "graph", "missing"]]) {
    const { stdout, stderr, code } = await smh(...args);
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).not.toBe("");
  }
});
