import { expect, test } from "bun:test";
import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { NotImplementedError, runTool, type ToolName } from "../src/core/index.ts";
import { config, ticket, workspace } from "./acceptance/harness.ts";

test("null relations are unreadable and valid links retain a null blocker status", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": config(["docs/**"]),
    "docs/blocker.tt.md": ticket("blocked-by: null"),
    "docs/target.tt.md": ticket('type: change\nstatus: open\nblocked-by:\n  - "[[docs/blocker.tt]]"'),
  });
  const result = await runTool("query", {}, { cwd }) as { tickets: { key: string; blockedBy: unknown }[] };
  expect(result.tickets.find((t) => t.key === "docs/blocker.tt")?.blockedBy).toBeNull();
  expect(result.tickets.find((t) => t.key === "docs/target.tt")).toMatchObject({
    blockedBy: [{ key: "docs/blocker.tt", status: null }],
  });
});

test("create succeeds beside a ticket with broken YAML", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": config(["docs/**"]),
    "docs/broken.tt.md": "---\ntype: [unclosed\n---\n# Broken\n",
  });
  const result = await runTool("create", { key: "docs/new", type: "change", status: "open", body: "# New\n" }, { cwd });
  expect(result).toMatchObject({ key: "docs/new.tt", title: "New" });
});

test("empty frontmatter has missing fields and retains the body title", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": config(["docs/**"]),
    "docs/empty.tt.md": "---\n---\n# Title\n",
  });
  const result = await runTool("query", {}, { cwd }) as { tickets: unknown[] };
  expect(result.tickets[0]).toMatchObject({ title: "Title", type: null, blockedBy: [] });
});

test("create refuses a directory symlink outside the working directory", async () => {
  const cwd = await workspace({ ".tiny-ticket.yaml": config(["docs/**"]) });
  const outside = await workspace({});
  await mkdir(join(cwd, "docs"));
  await symlink(outside, join(cwd, "docs", "external"));
  await expect(runTool("create", { key: "docs/external/x", type: "change", status: "open", body: "" }, { cwd })).rejects.toThrow();
  expect(await Bun.file(join(outside, "x.tt.md")).exists()).toBe(false);
});

test("removed tools do not require configuration", async () => {
  await expect(runTool("link" as ToolName, {}, { cwd: "/nonexistent" })).rejects.toBeInstanceOf(NotImplementedError);
});
