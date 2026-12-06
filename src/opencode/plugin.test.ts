import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import plugin, { addReminder, contained } from "./plugin.ts";

test("isolates reminder errors from the session context", async () => {
  const context = { sessionID: "s", system: [] as { type: "text"; text: string }[] };
  const original = console.error;
  const messages: unknown[][] = [];
  console.error = (...args) => void messages.push(args);
  try {
    await addReminder({ reminder: async () => { throw new Error("storage failed"); } }, context);
    expect(context.system).toEqual([]);
    expect(messages[0]?.[0]).toContain("[agentflow]");
  } finally {
    console.error = original;
  }
});

test("flow-print posts a diagram or no-run message without resuming", async () => {
  let command: { name: string; execute: (input: { sessionID: string }) => Promise<void> } | undefined;
  const messages: { sessionID: string; text: string; resume: boolean }[] = [];
  let run: unknown;
  const context = {
    location: { directory: import.meta.dir },
    options: { workflows: { greeting: "../../spec/examples/greeting/workflow.yaml" } },
    storage: { get: async () => run, set: async () => {} },
    agent: { list: async () => ({ data: [] }) },
    session: {
      hook: async () => {},
      synthetic: async (message: typeof messages[number]) => { messages.push(message); },
    },
    command: { transform: async (register: (editor: { add: (value: typeof command) => void }) => void) => {
      register({ add: (value) => { command = value; } });
    } },
    tool: { transform: async () => {} },
  };
  await plugin.setup(context as unknown as Parameters<typeof plugin.setup>[0]);
  expect(command?.name).toBe("flow-print");
  await command!.execute({ sessionID: "s" });
  expect(messages[0]).toEqual({ sessionID: "s", text: "No workflow run in this session.", resume: false });
  run = { workflow: "greeting", current: "ask-name", settled: false, visits: { "ask-name": 1 }, history: [] };
  await command!.execute({ sessionID: "s" });
  expect(messages[1]?.text).toStartWith("```mermaid\n");
  expect(messages[1]?.text).toContain("class step0 current");
  expect(messages[1]?.text).toEndWith("\n```");
  expect(messages[1]?.resume).toBe(false);
  run = { workflow: "greeting", current: "missing", settled: false, visits: {}, history: [] };
  await expect(command!.execute({ sessionID: "s" })).rejects.toThrow("no step");
  expect(messages).toHaveLength(2);
});

test("unregistered workflows cannot escape through symlinks", async () => {
  const dir = await mkdtemp("/tmp/opencode/agentflow-");
  try {
    const root = join(dir, "root");
    await mkdir(root);
    await writeFile(join(root, "inside.yaml"), "");
    await writeFile(join(dir, "outside.yaml"), "");
    await symlink(join(dir, "outside.yaml"), join(root, "escape.yaml"));
    expect(await contained(root, join(root, "inside.yaml"))).toBe(true);
    expect(await contained(root, join(root, "escape.yaml"))).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
