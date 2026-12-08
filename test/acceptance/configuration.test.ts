import { describe, expect, test } from "bun:test";
import { callTool, config, keys, ticket, toolError, workspace } from "./harness.ts";

const one = ticket("type: change\nstatus: open", "# One\n");

describe.todo("configuration", () => {
  test.each([".tiny-tickets.yaml", "tiny-tickets.config.yaml", ".config/tiny-tickets.yaml"])(
    "is read from %s in the working directory",
    async (name) => {
      const cwd = await workspace({ [name]: config(["docs/**"]), "docs/one.tt.md": one });

      expect(keys(await callTool("query", {}, { cwd }))).toEqual(["docs/one.tt"]);
    },
  );

  test("paths in .config/tiny-tickets.yaml are relative to the working directory, not to .config", async () => {
    const cwd = await workspace({
      ".config/tiny-tickets.yaml": config(["docs/**"]),
      "docs/one.tt.md": one,
      ".config/docs/two.tt.md": one,
    });

    expect(keys(await callTool("query", {}, { cwd }))).toEqual(["docs/one.tt"]);
  });

  test("a missing configuration is an error", async () => {
    const cwd = await workspace({ "docs/one.tt.md": one });

    await toolError(callTool("query", {}, { cwd }));
    await toolError(callTool("create", { key: "docs/two", type: "change", status: "open", body: "" }, { cwd }));
  });

  test("parent directories are not searched", async () => {
    const root = await workspace({ ".tiny-tickets.yaml": config(["**"]), "sub/one.tt.md": one });

    await toolError(callTool("query", {}, { cwd: `${root}/sub` }));
  });

  test("several configuration files are an error naming them", async () => {
    const cwd = await workspace({
      ".tiny-tickets.yaml": config(["docs/**"]),
      ".config/tiny-tickets.yaml": config(["docs/**"]),
      "docs/one.tt.md": one,
    });

    const error = await toolError(callTool("query", {}, { cwd }));
    expect(error.message).toContain(".tiny-tickets.yaml");
    expect(error.message).toContain(".config/tiny-tickets.yaml");
  });
});
