#!/usr/bin/env bun
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, ToolSchema } from "@modelcontextprotocol/sdk/types.js";
import { runTool } from "./core/index.ts";

if (process.argv.length !== 3 || process.argv[2] !== "mcp") {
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
const names = ["create", "query"] as const;
const tools = await Promise.all(names.map(async (name) => {
  const tool = await Bun.file(new URL(`${name}.json`, schemaDir)).json();
  const outputSchema = { ...(resolveSummary(tool.outputSchema) as object), $defs };
  return ToolSchema.parse({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, outputSchema });
}));

const server = new Server({ name: "tiny-tickets", version: "0.1.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  if (params.name !== "create" && params.name !== "query") {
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
