import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ticket, workspace } from "./harness.ts";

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
index: [objective, index]
statuses:
  idea: { mmd-class: [idea], icon: "⚫" }
  running: { mmd-class: [in_progress], icon: "🟠" }
  done: { mmd-class: [done, attention], icon: "⚠️" }
`,
    [`${ROOT}.md`]: ticket(`type: objective\nstatus: running\nneeds:\n  - "[[${API}]]"`, "# Ship the goal\n"),
    [`${API}.md`]: ticket("type: change\nstatus: done", "# Draft the API\n"),
    [`${CLI}.md`]: ticket(`type: change\nstatus: mystery\nneeds:\n  - "[[${API}]]"`, "# Build the CLI\n"),
    [`${OUTSIDE}.md`]: ticket("type: change\nstatus: idea", "# Unrelated\n"),
    ...extra,
  });
}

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
      "docs/warn/objective.tt.md": ticket("type: objective\nstatus: idea"),
      "docs/warn/index.tt.md": ticket("type: objective\nstatus: idea"),
    });
    const run = await tt(cwd, "check", "docs/warn/objective.tt");
    expect(run.code).toBe(0);
    expect(run.output).toContain("warning index-conflict");
  });
});
