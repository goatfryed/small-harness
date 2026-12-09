import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { duplicateCollaborators, Engine, parseWorkflow } from "../core/index.ts";
import { renderMarkdown } from "./render.ts";
import { validate } from "./validate.ts";

const source = `name: Test
steps:
  start:
    entry: true
    collaboration:
      - worker
      - {name: worker, role: subagent, prompt: Second}
      - other
      - {name: worker, agent: specialist, prompt: Third}
  another:
    collaboration: [worker, other, other]
`;

test("reports duplicates while preserving each resolved collaborator", async () => {
  const workflow = parseWorkflow(source);
  const duplicates = [
    'steps.start.collaboration: duplicate collaborator "worker"',
    'steps.another.collaboration: duplicate collaborator "other"',
  ];
  expect(duplicateCollaborators(workflow)).toEqual(duplicates);
  expect(validate(source)).toEqual(duplicates);
  const flow = new Engine({ get: async () => undefined, set: async () => {} }, async () => workflow);
  expect((await flow.start("s", "test")).step.collaboration).toEqual([
    { name: "worker", class: "co_work" },
    { name: "worker", role: "subagent", class: "subagent", prompt: "Second" },
    { name: "other", class: "co_work" },
    { name: "worker", role: "subagent", agent: "specialist", class: "subagent", prompt: "Third" },
  ]);
  const markdown = renderMarkdown(workflow, source);
  expect(markdown.indexOf("- `worker`")).toBeLessThan(markdown.indexOf("- subagent `worker`"));
  expect(markdown.indexOf("- subagent `worker`")).toBeLessThan(markdown.indexOf("- `other`"));
  expect(markdown).toContain("- subagent `specialist` called `worker` using message template");
});

test("export warns without changing output or check behavior", async () => {
  const root = await mkdtemp("/tmp/opencode/agentflow-duplicates-");
  try {
    const path = join(root, "workflow.yaml");
    await writeFile(path, source);
    const cli = join(import.meta.dir, "cli.ts");
    const run = async (...args: string[]) => {
      const process = Bun.spawn(["bun", cli, ...args, path], { stdout: "pipe", stderr: "pipe" });
      const [exit, stderr] = await Promise.all([process.exited, new Response(process.stderr).text(), new Response(process.stdout).text()]);
      return { exit, stderr };
    };
    const validation = await run("validate");
    expect(validation.exit).toBe(1);
    expect(validation.stderr).toContain('steps.start.collaboration: duplicate collaborator "worker"');
    const exported = await run("export");
    expect(exported.exit).toBe(0);
    expect(exported.stderr.match(/warning:/g)).toHaveLength(2);
    expect(await Bun.file(join(root, "workflow.md")).text()).toBe(renderMarkdown(parseWorkflow(source), source));
    const checked = await run("export", "--check");
    expect(checked.exit).toBe(0);
    expect(checked.stderr).toBe("");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
