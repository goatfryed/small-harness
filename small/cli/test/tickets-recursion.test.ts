import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const cli = join(import.meta.dir, "../src/cli.ts");

const ticket = (type: string, status: string, needs: string[] = []) =>
  `---\ntype: ${type}\nstatus: ${status}\n${needs.length ? `needs:\n${needs.map((n) => `  - "[[${n}]]"`).join("\n")}\n` : ""}---\n# ${type}\n`;

// top → task, a → task-a (needs shared), a → deep → spike, b → task-b (needs shared).
// shared is an objective outside top's folder, needed below both a and b, so two trees reach it.
const files: Record<string, string> = {
  ".tiny-ticket.yaml": 'paths:\n  - "**"\nindex: [objective]\n',
  "top.tt.md": ticket("objective", "running"),
  "top/task.tt.md": ticket("change", "ready"),
  "top/a/objective.tt.md": ticket("objective", "ready"),
  "top/a/task-a.tt.md": ticket("change", "ready", ["shared.tt"]),
  "top/a/deep/objective.tt.md": ticket("objective", "backlog"),
  "top/a/deep/spike.tt.md": ticket("spike", "ready"),
  "top/b/objective.tt.md": ticket("objective", "backlog"),
  "top/b/task-b.tt.md": ticket("change", "ready", ["shared.tt"]),
  "shared.tt.md": ticket("objective", "ready"),
  "shared/leaf.tt.md": ticket("research", "ready"),
};
const cwd = await mkdtemp(join(tmpdir(), "smh-recursion-"));
for (const [path, content] of Object.entries(files)) {
  await mkdir(dirname(join(cwd, path)), { recursive: true });
  await writeFile(join(cwd, path), content);
}

async function graph(...args: string[]) {
  const proc = Bun.spawn(["bun", cli, "tickets", "graph", "top", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return { stdout, code };
}

const lines = (...rows: string[]) => rows.join("\n") + "\n";
const rootTree = lines(
  "top [objective, running]",
  "  a [objective, ready]",
  "    deep [objective, backlog]",
  "  b [objective, backlog]",
  "  task [change, ready]",
);
const aTree = lines(
  "a [objective, ready]",
  "  deep [objective, backlog]",
  "  task-a [change, ready]",
  "    shared [objective, ready]",
);
const bTree = lines("b [objective, backlog]", "  task-b [change, ready]", "    shared [objective, ready]");
const deepTree = lines("deep [objective, backlog]", "  spike [spike, ready]");
const sharedTree = lines("shared [objective, ready]", "  leaf [research, ready]");

test("recurse depth 0 prints only the root tree", async () => {
  expect((await graph("--fold=objective", "--recurse-depth=0")).stdout).toBe(rootTree);
});

test("recurse depth 1 prints the root tree and the fold-type tickets below it", async () => {
  const { stdout, code } = await graph("--fold=objective", "--recurse-depth=1");
  expect(code).toBe(0);
  expect(stdout).toBe(rootTree + aTree + bTree);
});

test("recurse depth defaults to unlimited", async () => {
  const unlimited = rootTree + aTree + bTree + deepTree + sharedTree;
  expect((await graph("--fold=objective")).stdout).toBe(unlimited);
  expect((await graph("--fold=objective", "--recurse-depth=-1")).stdout).toBe(unlimited);
});

test("recursion without fold prints only the root tree", async () => {
  const plain = (await graph("--recurse-depth=0")).stdout;
  expect((await graph()).stdout).toBe(plain);
  expect((await graph("--recurse-depth=1")).stdout).toBe(plain);
});

test("recursion applies depth to each printed tree", async () => {
  const { stdout } = await graph("--fold=objective", "--depth=1", "--recurse-depth=1");
  expect(stdout).toBe(lines(
    "top [objective, running]",
    "  a [objective, ready]",
    "  b [objective, backlog]",
    "  task [change, ready]",
  ) + lines(
    "a [objective, ready]",
    "  deep [objective, backlog]",
    "  task-a [change, ready]",
  ) + lines("b [objective, backlog]", "  task-b [change, ready]"));
});

test("recursion prints a ticket reached from two trees once", async () => {
  const { stdout } = await graph("--fold=objective", "--recurse-depth=-1");
  expect(stdout.split("\n").filter((row) => row === "shared [objective, ready]")).toHaveLength(1);
});

test("help describes recurse depth", async () => {
  const proc = Bun.spawn(["bun", cli, "tickets", "graph", "--help"], { stdout: "pipe" });
  expect(await new Response(proc.stdout).text()).toContain("--recurse-depth");
});

test("rejects invalid recurse depth", async () => {
  const { stdout, code } = await graph("--recurse-depth=-2");
  expect(code).toBe(1);
  expect(stdout).toBe("");
});
