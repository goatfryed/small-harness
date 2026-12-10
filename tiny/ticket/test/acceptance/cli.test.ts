import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { exists, read, ticket, workspace } from "./harness.ts";

const repo = join(import.meta.dir, "../..");

async function tt(cwd: string, ...args: string[]) {
  const { bin } = await Bun.file(join(repo, "package.json")).json();
  const proc = Bun.spawn(["bun", join(repo, bin.tt), ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
  ]);
  return { stdout, stderr, code, output: stdout + stderr };
}

const ROOT = "docs/goal/objective.tt";
const API = "docs/goal/tasks/api/change.tt";
const CLI = "docs/goal/tasks/cli/change.tt";
const OUTSIDE = "docs/other/unrelated.tt";

function board(extra: Record<string, string> = {}) {
  return workspace({
    ".tiny-ticket.yaml": `paths: ["docs/**"]
index: [objective]
statuses:
  idea: { mmd-class: [idea], icon: "⚫" }
  running: { mmd-class: [in_progress], icon: "🟠" }
  done: { mmd-class: [done, attention], icon: "⚠️" }
`,
    [`${ROOT}.md`]: ticket(`type: objective\nstatus: running\ndependencies:\n  - "[[${API}]]"\n  - "[[${CLI}]]"`, "# Ship the goal\n"),
    [`${API}.md`]: ticket(`type: change\nstatus: done\nblocks:\n  - "[[${ROOT}]]"\n  - "[[${CLI}]]"`, "# Draft the API\n"),
    [`${CLI}.md`]: ticket(`type: change\nstatus: mystery\ndependencies:\n  - "[[${API}]]"`, "# Build the CLI\n"),
    [`${OUTSIDE}.md`]: ticket("type: change\nstatus: idea", "# Unrelated\n"),
    ...extra,
  });
}

describe("tt export", () => {
  test("writes and announces the sibling tree for a root ref", async () => {
    const cwd = await board();
    const run = await tt(cwd, "export", "--root=objective", "--format=md");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("docs/goal/objective.tree.md");
    expect(await exists(cwd, "docs/goal/objective.tree.md")).toBe(true);
  });

  test("exports only the selected root and its hierarchy, not outside dependencies", async () => {
    const cwd = await board({
      "docs/chain/root.tt.md": ticket(`type: change\nstatus: idea\ndependencies: ["[[${CLI}]]"]`, "# Chain root\n"),
    });
    expect((await tt(cwd, "export", "--root=docs/chain/root")).code).toBe(0);
    const text = await read(cwd, "docs/chain/root.tree.md");
    expect(text).toContain("Chain root");
    expect(text).not.toContain("Build the CLI");
    expect(text).not.toContain("Draft the API");
    expect(text).not.toContain("Ship the goal");
    expect(text).not.toContain("Unrelated");
  });

  test("writes a linked nested list of hierarchy children", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);
    const text = await read(cwd, "docs/goal/objective.tree.md");
    expect(text).toContain("- 🟠 [Ship the goal](objective.tt.md)");
    expect(text).toContain("  - ⚠️ [Draft the API](tasks/api/change.tt.md)");
    expect(text).toContain("  - ❔ [Build the CLI](tasks/cli/change.tt.md)");
  });

  test.each([
    ["blocked", "tt_api_change --> tt_objective"],
    ["ordinary", "tt_cli_change -.-> tt_objective"],
    ["hierarchy", "tt_objective --- tt_api_change"],
  ])("renders a %s dependency edge", async (_kind, edge) => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);
    expect(await read(cwd, "docs/goal/objective.tree.md")).toContain(edge);
  });

  test("applies configured status styling", async () => {
    const cwd = await board();
    await tt(cwd, "export", `--root=${ROOT}`);
    const text = await read(cwd, "docs/goal/objective.tree.md");
    expect(text).toContain('tt_api_change("Draft the API<br/>⚠️")');
    expect(text).toContain("class tt_api_change done");
  });

  test("reports a missing root", async () => {
    const cwd = await board();
    const run = await tt(cwd, "export", "--root=nothing-here");
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain("nothing-here");
  });

  test("reports ambiguous root candidates", async () => {
    const cwd = await board();
    const run = await tt(cwd, "export", "--root=change");
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain(API);
    expect(run.stderr).toContain(CLI);
  });
});

describe("tt check", () => {
  test("checks only selected tickets and succeeds without errors", async () => {
    const cwd = await board();
    const run = await tt(cwd, "check", ROOT, API);
    expect(run.code).toBe(0);
    expect(run.output).not.toContain(CLI);
  });

  test("reports an error and exits nonzero", async () => {
    const cwd = await board();
    const run = await tt(cwd, "check", CLI);
    expect(run.code).not.toBe(0);
    expect(run.output).toContain(`${CLI}.md: error unknown-status`);
  });

  test("checks all tickets when no refs are given", async () => {
    const cwd = await board();
    const run = await tt(cwd, "check");
    expect(run.code).not.toBe(0);
    expect(run.output).toContain(`${CLI}.md: error unknown-status`);
    expect(run.output).not.toContain(`${ROOT}.md:`);
  });

  test("reports a missing ticket ref", async () => {
    const cwd = await board();
    const run = await tt(cwd, "check", "docs/plain/task.md");
    expect(run.code).not.toBe(0);
    expect(run.output).toContain("missing-ticket");
  });

  test("warnings do not cause failure", async () => {
    const cwd = await board({
      "docs/warn/a.tt.md": ticket('type: change\nstatus: idea\nblocks: ["[[docs/warn/b.tt]]"]'),
      "docs/warn/b.tt.md": ticket("type: change\nstatus: idea"),
    });
    const run = await tt(cwd, "check", "docs/warn/a.tt");
    expect(run.code).toBe(0);
    expect(run.output).toContain("warning block-without-dependency");
  });
});
