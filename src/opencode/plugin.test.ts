import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { addReminder, contained } from "./plugin.ts";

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
