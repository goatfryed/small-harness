import { expect, test } from "bun:test";
import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { NotImplementedError, runTool } from "../src/core/index.ts";
import { config, ticket, workspace } from "./acceptance/harness.ts";

test("exact keys take precedence over matching endings", async () => {
  const cwd = await workspace({
    ".tiny-tickets.yaml": config(["**"]),
    "change.tt.md": ticket("type: change\nstatus: open"),
    "nested/change.tt.md": ticket("type: change\nstatus: open"),
  });
  const result = await runTool("query", { ticket: ["change"] }, { cwd }) as { tickets: { key: string }[] };
  expect(result.tickets.map((t) => t.key)).toEqual(["change.tt"]);
});

test("create refuses a directory symlink outside the working directory", async () => {
  const cwd = await workspace({ ".tiny-tickets.yaml": config(["docs/**"]) });
  const outside = await workspace({});
  await mkdir(join(cwd, "docs"));
  await symlink(outside, join(cwd, "docs", "external"));
  await expect(runTool("create", { key: "docs/external/x", type: "change", status: "open", body: "" }, { cwd })).rejects.toThrow();
  expect(await Bun.file(join(outside, "x.tt.md")).exists()).toBe(false);
});

test("unimplemented tools do not require configuration", async () => {
  await expect(runTool("update", {}, { cwd: "/nonexistent" })).rejects.toBeInstanceOf(NotImplementedError);
});
