// Tests call tools by name, as an MCP client would, so the same tests can later run against the CLI or the MCP server.
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { NotImplementedError, runTool, type ToolName } from "../../src/core/index.ts";

export function callTool(name: ToolName, input: unknown, options: { cwd: string }): Promise<any> {
  return runTool(name, input, options);
}

// "Not implemented" must not pass as an expected tool error.
export async function toolError(call: Promise<unknown>): Promise<Error> {
  try {
    await call;
  } catch (error) {
    if (error instanceof NotImplementedError) throw error;
    if (!(error instanceof Error)) throw new Error(`tool rejected with a non-Error: ${String(error)}`);
    return error;
  }
  throw new Error("expected the tool call to fail, but it succeeded");
}

export async function workspace(files: Record<string, string>): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "tiny-tickets-acceptance-"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(cwd, path)), { recursive: true });
    await writeFile(join(cwd, path), content);
  }
  return cwd;
}

export function read(cwd: string, path: string): Promise<string> {
  return readFile(join(cwd, path), "utf8");
}

export async function exists(cwd: string, path: string): Promise<boolean> {
  return Bun.file(join(cwd, path)).exists();
}

export function parseTicket(text: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`no frontmatter in:\n${text}`);
  return { frontmatter: Bun.YAML.parse(match[1]!) as Record<string, unknown>, body: match[2]! };
}

export function ticket(frontmatter: string, body = ""): string {
  return `---\n${frontmatter.trim()}\n---\n${body}`;
}

export const config = (paths: string[]) => `paths:\n${paths.map((p) => `  - "${p}"`).join("\n")}\n`;

const ajv = new Ajv2020({ strict: false, allErrors: true });
const schemaDir = join(import.meta.dir, "../../spec/schemas/tools");
ajv.addSchema(await Bun.file(join(schemaDir, "ticket-summary.schema.json")).json(), "ticket-summary.schema.json");

export async function outputErrors(name: ToolName, output: unknown): Promise<unknown[]> {
  const tool = await Bun.file(join(schemaDir, `${name}.json`)).json();
  const validate = ajv.compile(tool.outputSchema);
  return validate(output) ? [] : (validate.errors ?? []);
}

// Sorted: the contract defines no result order.
export const keys = (result: { tickets: { key: string }[] }) => result.tickets.map((t) => t.key).sort();
