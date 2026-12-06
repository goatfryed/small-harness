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

test("flow-print prompts the agent and the print tool returns the diagram", async () => {
  let command: { name: string; execute: (input: { sessionID: string; prompt: { text: string } }) => Promise<void> } | undefined;
  type Tool = { name: string; execute: (input: unknown, context: { sessionID: string }) => Promise<{ content: string }> };
  const tools: Tool[] = [];
  const messages: { sessionID: string; text: string }[] = [];
  let run: unknown;
  const context = {
    location: { directory: import.meta.dir },
    options: { workflows: { greeting: "../../spec/examples/greeting/workflow.yaml" } },
    storage: { get: async () => run, set: async () => {} },
    agent: { list: async () => ({ data: [] }) },
    session: {
      hook: async () => {},
      prompt: async (message: typeof messages[number]) => { messages.push(message); },
    },
    command: { transform: async (register: (editor: { add: (value: typeof command) => void }) => void) => {
      register({ add: (value) => { command = value; } });
    } },
    tool: { transform: async (register: (editor: { namespace: () => void; add: (value: Tool) => void }) => void) => {
      register({ namespace: () => {}, add: (value) => { tools.push(value); } });
    } },
  };
  await plugin.setup(context as unknown as Parameters<typeof plugin.setup>[0]);
  expect(command?.name).toBe("flow-print");
  const instruction = "End your response with the current workflow visualization: call agentflow_print and include its output in a mermaid code block.";
  await command!.execute({ sessionID: "s", prompt: { text: "" } });
  expect(messages[0]).toEqual({ sessionID: "s", text: instruction });
  await command!.execute({ sessionID: "s", prompt: { text: "  Summarize progress.\nKeep it short.  " } });
  expect(messages[1]).toEqual({ sessionID: "s", text: `  Summarize progress.\nKeep it short.  \n\n${instruction}` });
  const print = tools.find((tool) => tool.name === "print")!;
  expect(print).toBeDefined();
  await expect(print.execute({}, { sessionID: "s" })).rejects.toThrow("No workflow is running");
  run = { workflow: "greeting", current: "ask-name", settled: false, visits: { "ask-name": 1 }, history: [] };
  const diagram = await print.execute({}, { sessionID: "s" });
  expect(diagram.content).toContain("flowchart TB");
  expect(diagram.content).toContain("class step0 current");
  expect(diagram.content).not.toContain("```");
  run = { workflow: "greeting", current: "missing", settled: false, visits: {}, history: [] };
  await expect(print.execute({}, { sessionID: "s" })).rejects.toThrow("no step");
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
