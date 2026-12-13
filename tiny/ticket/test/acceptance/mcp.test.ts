// The core's behavior is covered by the other acceptance tests; these only check that `tt mcp` wires it up.
import { afterAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import Ajv2020 from "ajv/dist/2020.js";
import { config, exists, workspace } from "./harness.ts";

const repo = join(import.meta.dir, "../..");

async function connect(cwd: string): Promise<Client> {
  const { bin } = await Bun.file(join(repo, "package.json")).json();
  if (typeof bin?.tt !== "string") throw new Error("package.json has no bin.tt");
  const client = new Client({ name: "tiny-ticket-acceptance", version: "0" });
  await client.connect(new StdioClientTransport({ command: "bun", args: [join(repo, bin.tt), "mcp"], cwd, stderr: "pipe" }));
  return client;
}

const spec = (name: string) => Bun.file(join(repo, "spec/schemas/tools", `${name}.json`)).json();

function externalRefs(schema: unknown): string[] {
  if (!schema || typeof schema !== "object") return [];
  const own = "$ref" in schema && typeof schema.$ref === "string" && !schema.$ref.startsWith("#") ? [schema.$ref] : [];
  return [...own, ...Object.values(schema).flatMap(externalRefs)];
}

const text = (result: Record<string, unknown>) =>
  (result.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";

describe("tt mcp", () => {
  // Connected lazily: a failing hook would count as a failure even while the block is todo.
  let server: Promise<{ cwd: string; client: Client }> | undefined;
  const session = () =>
    (server ??= workspace({ ".tiny-ticket.yaml": config(["docs/**"]) }).then(async (cwd) => ({ cwd, client: await connect(cwd) })));

  afterAll(async () => {
    await (await server?.catch(() => undefined))?.client.close();
  });

  test("lists create, query and update with the contract's descriptions and input schemas", async () => {
    const { client } = await session();
    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name).sort()).toEqual(["create", "query", "update"]);
    for (const tool of tools) {
      const contract = await spec(tool.name);
      expect(tool.description).toBe(contract.description);
      expect(tool.inputSchema).toEqual(contract.inputSchema);
    }
  });

  // MCP clients cannot resolve the spec's file references, such as `ticket-summary.schema.json`.
  test("publishes self-contained output schemas", async () => {
    const { client } = await session();
    const { tools } = await client.listTools();

    for (const tool of tools) {
      expect(tool.outputSchema).toBeDefined();
      expect(externalRefs(tool.outputSchema)).toEqual([]);
    }
  });

  test("published output schemas resolve and enforce relation definitions", async () => {
    const { client } = await session();
    const { tools } = await client.listTools();
    const ticket = {
      key: "docs/one.tt", wikilink: "[[docs/one.tt]]", path: "docs/one.tt.md",
      title: null, type: "change", status: "open", assignee: null,
      needs: [{ key: "docs/two.tt", status: null }],
    };
    for (const tool of tools) {
      if (!tool.outputSchema) throw new Error(`Missing output schema for ${tool.name}`);
      const validate = new Ajv2020({ strict: false }).compile(tool.outputSchema);
      const output = tool.name !== "query" ? ticket : { tickets: [ticket] };
      expect(validate(output)).toBe(true);
      const invalid = { ...ticket, needs: [{ key: "docs/two.tt" }] };
      expect(validate(tool.name !== "query" ? invalid : { tickets: [invalid] })).toBe(false);
      const unreadable = { ...ticket, needs: null };
      expect(validate(tool.name !== "query" ? unreadable : { tickets: [unreadable] })).toBe(true);
    }
  });

  test("create runs in the server's working directory and returns structured and text results", async () => {
    const { cwd, client } = await session();
    const result = await client.callTool({
      name: "create",
      arguments: { key: "docs/one", type: "change", status: "open", body: "# One\n" },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ key: "docs/one.tt", title: "One" });
    expect(JSON.parse(text(result))).toEqual(result.structuredContent);
    expect(await exists(cwd, "docs/one.tt.md")).toBe(true);
  });

  test("query returns what the core finds", async () => {
    const { client } = await session();
    const result = await client.callTool({ name: "query", arguments: { ticket: ["one"] } });

    expect(result.isError).toBeFalsy();
    expect((result.structuredContent as { tickets: { key: string }[] }).tickets.map((t) => t.key)).toEqual(["docs/one.tt"]);
  });

  test("update returns the changed ticket and errors for invalid statuses", async () => {
    const cwd = await workspace({
      ".tiny-ticket.yaml": `${config(["docs/**"])}roles: [worker]\nstatuses:\n  done: { mmd-class: [], icon: "" }\n`,
      "docs/one.tt.md": "---\ntype: change\nstatus: open\n---\n# One\n",
    });
    const client = await connect(cwd);
    try {
      const result = await client.callTool({ name: "update", arguments: { ticket: "one", status: "done" } });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({ key: "docs/one.tt", status: "done" });
      expect(JSON.parse(text(result))).toEqual(result.structuredContent);
      expect((await client.callTool({ name: "update", arguments: { ticket: "one", status: "bad" } })).isError).toBe(true);
      expect((await client.callTool({ name: "update", arguments: { ticket: "one", assignee: { worker: "alice" } } })).structuredContent)
        .toMatchObject({ assignee: { worker: "alice" } });
      expect((await client.callTool({ name: "update", arguments: { ticket: "one", assignee: { worker: "bob" } } })).isError).toBe(true);
      const linked = await client.callTool({ name: "update", arguments: { ticket: "one", needs: ["[[docs/missing.tt]]"] } });
      expect(linked.isError).toBeFalsy();
      expect(linked.structuredContent).toMatchObject({ needs: [{ key: "docs/missing.tt", status: null }] });
      const cleared = await client.callTool({ name: "update", arguments: { ticket: "one", needs: [] } });
      expect(cleared.structuredContent).toMatchObject({ needs: [] });
    } finally {
      await client.close();
    }
  });

  test("a core error is a tool error with its message, and the server keeps serving", async () => {
    const { client } = await session();
    const failed = await client.callTool({
      name: "create",
      arguments: { key: "docs/one", type: "change", status: "open", body: "" },
    });

    expect(failed.isError).toBe(true);
    expect(text(failed).length).toBeGreaterThan(0);
    expect((await client.callTool({ name: "query", arguments: {} })).isError).toBeFalsy();
  });
});

describe("tt mcp without configuration", () => {
  test("starts, and reports the missing configuration as a tool error", async () => {
    const client = await connect(await workspace({}));
    try {
      expect((await client.listTools()).tools.length).toBeGreaterThan(0);
      expect((await client.callTool({ name: "query", arguments: {} })).isError).toBe(true);
    } finally {
      await client.close();
    }
  });
});
