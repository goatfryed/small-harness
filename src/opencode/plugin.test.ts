import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contained } from "./plugin.ts";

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
