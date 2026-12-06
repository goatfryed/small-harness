import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

test("CLI discovers the nearest catalog for nested workflows and warns without failing", async () => {
  const root = await mkdtemp("/tmp/opencode/agentflow-catalog-");
  try {
    const agents = join(root, ".opencode/agents/team");
    const nested = join(root, "workflows/nested");
    await mkdir(agents, { recursive: true });
    await mkdir(nested, { recursive: true });
    await writeFile(join(agents, "worker.md"), "# Worker");
    const path = join(nested, "workflow.yaml");
    await writeFile(path, "name: Test\ncollaborators:\n  named:\n    model: example/model\nsteps:\n  start:\n    entry: true\n    collaboration: [team/worker, unknown, '@developer', {name: named, role: subagent}]\n");
    const cli = join(import.meta.dir, "cli.ts");
    const validation = Bun.spawn(["bun", cli, "validate", path], { stdout: "pipe", stderr: "pipe" });
    const [exit, out, err] = await Promise.all([validation.exited, new Response(validation.stdout).text(), new Response(validation.stderr).text()]);
    expect(exit).toBe(0);
    expect(out).toContain("is valid");
    expect(err).toContain('"unknown"');
    expect(err).not.toContain("team/worker");
    expect(err).not.toContain("@developer");
    const exported = Bun.spawn(["bun", cli, "export", path], { stdout: "pipe", stderr: "pipe" });
    expect(await exported.exited).toBe(0);
    const markdown = await Bun.file(join(nested, "workflow.md")).text();
    expect(markdown).toContain("`team/worker` (subagent, subagent), agent: `team/worker`");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
