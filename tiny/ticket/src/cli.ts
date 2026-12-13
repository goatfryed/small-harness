#!/usr/bin/env bun
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, ToolSchema } from "@modelcontextprotocol/sdk/types.js";
import { exportTree, runTool } from "./core/index.ts";

const [command, ...args] = process.argv.slice(2);
if (command !== "mcp") {
  try {
    if (command === "check") {
      const { findings } = await runTool("check", args.length ? { ticket: args } : {}, { cwd: process.cwd() }) as {
        findings: { path: string; severity: string; rule: string; message: string }[];
      };
      for (const finding of findings) console.log(`${finding.path}: ${finding.severity} ${finding.rule}: ${finding.message}`);
      process.exit(findings.some((finding) => finding.severity === "error") ? 1 : 0);
    }
    if (command === "export") {
      const root = args.find((arg) => arg.startsWith("--root="))?.slice(7);
      const format = args.find((arg) => arg.startsWith("--format="))?.slice(9) ?? "md";
      if (!root || format !== "md" || args.some((arg) => !arg.startsWith("--root=") && !arg.startsWith("--format="))) throw new Error("Usage: tt export --root=<ref> [--format=md]");
      console.log(await exportTree(root, { cwd: process.cwd() }));
      process.exit(0);
    }
    throw new Error("Usage: tt mcp | check [ref...] | export --root=<ref> [--format=md]");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exit(1);
}
if (args.length) {
  console.error("Usage: tt mcp");
  process.exit(1);
}

const schemaDir = new URL("../spec/schemas/tools/", import.meta.url);
const summary = await Bun.file(new URL("ticket-summary.schema.json", schemaDir)).json();
const { $defs, ...inlineSummary } = summary;
function resolveSummary(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(resolveSummary);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value);
  const result: Record<string, unknown> = {};
  for (const [key, item] of entries) {
    if (key === "$ref" && item === "ticket-summary.schema.json") Object.assign(result, inlineSummary);
    else if (key === "$ref" && typeof item === "string" && !item.startsWith("#")) {
      throw new Error(`Unsupported schema reference: ${item}`);
    } else result[key] = resolveSummary(item);
  }
  return result;
}
const names = ["create", "query", "update"] as const;
const tools = await Promise.all(names.map(async (name) => {
  const tool = await Bun.file(new URL(`${name}.json`, schemaDir)).json();
  const outputSchema = { ...(resolveSummary(tool.outputSchema) as object), $defs };
  return ToolSchema.parse({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, outputSchema });
}));

const server = new Server({ name: "tiny-ticket", version: "0.1.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  if (params.name !== "create" && params.name !== "query" && params.name !== "update") {
    return { isError: true, content: [{ type: "text", text: `Unknown tool: ${params.name}` }] };
  }
  try {
    const output = await runTool(params.name, params.arguments ?? {}, { cwd: process.cwd() }) as Record<string, unknown>;
    return { structuredContent: output, content: [{ type: "text", text: JSON.stringify(output) }] };
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] };
  }
});
await server.connect(new StdioServerTransport());
