import { describe, expect, test } from "bun:test";
import { callTool, config, exists, outputErrors, parseTicket, read, ticket, toolError, workspace } from "./harness.ts";

const body = "# Define the file model\n\n## Abstract\n\nDecide how tickets map to files.\n";
const base = { type: "change", status: "refined", body };

async function board() {
  return workspace({ ".tiny-ticket.yaml": config(["docs/work/**"]) });
}

describe("create", () => {
  test("writes {key}.md with the frontmatter and the given body", async () => {
    const cwd = await board();

    await callTool("create", { ...base, key: "docs/work/tasks/file-model/change.tt" }, { cwd });

    const { frontmatter, body: written } = parseTicket(await read(cwd, "docs/work/tasks/file-model/change.tt.md"));
    expect(frontmatter).toMatchObject({ type: "change", status: "refined" });
    expect(written.trim()).toBe(body.trim());
  });

  test("writes readable block-style frontmatter", async () => {
    const cwd = await board();

    await callTool("create", { ...base, key: "docs/work/tasks/x" }, { cwd });

    expect(await read(cwd, "docs/work/tasks/x.tt.md")).toStartWith("---\ntype: change\nstatus: refined\n---\n");
  });

  test("quotes YAML-sensitive type and status values", async () => {
    const cwd = await board();
    await callTool("create", { ...base, type: "yes: no", status: "null", key: "docs/work/tasks/x" }, { cwd });
    const { frontmatter } = parseTicket(await read(cwd, "docs/work/tasks/x.tt.md"));
    expect(frontmatter).toMatchObject({ type: "yes: no", status: "null" });
  });

  test("creates missing folders", async () => {
    const cwd = await board();

    await callTool("create", { ...base, key: "docs/work/a/b/c/deep" }, { cwd });

    expect(await exists(cwd, "docs/work/a/b/c/deep.tt.md")).toBe(true);
  });

  test("adds .tt to the key if missing and returns the key as created", async () => {
    const cwd = await board();

    const created = await callTool("create", { ...base, key: "docs/work/tasks/api-draft" }, { cwd });

    expect(created.key).toBe("docs/work/tasks/api-draft.tt");
    expect(await exists(cwd, "docs/work/tasks/api-draft.tt.md")).toBe(true);
  });

  test("returns the ticket summary: key, wikilink, path, title, and empty relations", async () => {
    const cwd = await board();

    const created = await callTool("create", { ...base, key: "docs/work/tasks/file-model/change" }, { cwd });

    expect(await outputErrors("create", created)).toEqual([]);
    expect(created).toMatchObject({
      key: "docs/work/tasks/file-model/change.tt",
      wikilink: "[[docs/work/tasks/file-model/change.tt]]",
      path: "docs/work/tasks/file-model/change.tt.md",
      title: "Define the file model",
      type: "change",
      status: "refined",
      assignee: null,
      blockedBy: [],
    });
  });

  test("writes full blocker wikilinks and returns their current statuses", async () => {
    const cwd = await workspace({
      ".tiny-ticket.yaml": config(["docs/work/**"]),
      "docs/work/other/blocker.tt.md": ticket("type: change\nstatus: accepted"),
    });
    const blockedBy = ["[[docs/work/other/blocker.tt]]", "[[docs/work/missing.tt]]"];
    const created = await callTool("create", { ...base, key: "docs/work/tasks/x", blockedBy }, { cwd });
    expect(parseTicket(await read(cwd, "docs/work/tasks/x.tt.md")).frontmatter["blocked-by"]).toEqual(blockedBy);
    expect(created.blockedBy).toEqual([
      { key: "docs/work/other/blocker.tt", status: "accepted" },
      { key: "docs/work/missing.tt", status: null },
    ]);
    expect(await outputErrors("create", created)).toEqual([]);
  });

  test.each(["docs/work/blocker.tt", "[[docs/work/blocker]]", "[[docs/work/blocker.tt.md]]"])(
    "rejects a blocker that is not a full ticket wikilink: %s", async (blocker) => {
      const cwd = await board();
      await toolError(callTool("create", { ...base, key: "docs/work/tasks/x", blockedBy: [blocker] }, { cwd }));
      expect(await exists(cwd, "docs/work/tasks/x.tt.md")).toBe(false);
    },
  );

  test("returns no body parts", async () => {
    const cwd = await board();

    const created = await callTool("create", { ...base, key: "docs/work/tasks/x" }, { cwd });

    expect(created.toc).toBeUndefined();
    expect(created.sections).toBeUndefined();
  });

  test("the title is null when the body has no # heading", async () => {
    const cwd = await board();

    const created = await callTool("create", { ...base, key: "docs/work/tasks/x", body: "## Abstract\n\nNo title.\n" }, { cwd });

    expect(created.title).toBeNull();
  });

  test("fails if the file exists, and leaves it unchanged", async () => {
    const original = ticket("type: spike\nstatus: open", "# Original\n");
    const cwd = await workspace({ ".tiny-ticket.yaml": config(["docs/work/**"]), "docs/work/tasks/x.tt.md": original });

    await toolError(callTool("create", { ...base, key: "docs/work/tasks/x" }, { cwd }));
    expect(await read(cwd, "docs/work/tasks/x.tt.md")).toBe(original);
  });

  test("fails if the file would not match the configured paths, and writes nothing", async () => {
    const cwd = await board();

    await toolError(callTool("create", { ...base, key: "elsewhere/x" }, { cwd }));
    expect(await exists(cwd, "elsewhere/x.tt.md")).toBe(false);
  });

  test.each([
    ["an .md ending", "docs/work/tasks/x.md"],
    ["a .tt.md ending", "docs/work/tasks/x.tt.md"],
    ["an absolute path", "/docs/work/tasks/x"],
    ["a .. segment", "docs/work/../work/tasks/x"],
    ["a . segment", "docs/work/./tasks/x"],
    ["an empty segment", "docs/work//tasks/x"],
  ])("rejects a key with %s", async (_, key) => {
    const cwd = await board();

    await toolError(callTool("create", { ...base, key }, { cwd }));
  });

  test("MVP: requires status until statuses can be configured", async () => {
    const cwd = await board();

    await toolError(callTool("create", { key: "docs/work/tasks/x", type: "change", body }, { cwd }));
    expect(await exists(cwd, "docs/work/tasks/x.tt.md")).toBe(false);
  });

  test("a created ticket is found by query", async () => {
    const cwd = await board();

    const created = await callTool("create", { ...base, key: "docs/work/tasks/x" }, { cwd });
    const found = await callTool("query", { ticket: [created.key] }, { cwd });

    expect(found.tickets).toEqual([created]);
  });
});
