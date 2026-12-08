/**
 * The one seam between the acceptance tests and an implementation.
 *
 * Tests call tools by name with schema-shaped input, as an MCP client would, and get the structured output back.
 * Bind `callTool` to the core first; the same tests can later run against the CLI or the MCP server.
 * A tool error must reject with an `Error` whose message explains the failure.
 */
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";

export type ToolName = "create" | "query";

/** Expected core entry point: `runTool(name, input, { cwd })`. */
const CORE = "../../src/core/index.ts";

export async function callTool(name: ToolName, input: unknown, options: { cwd: string }): Promise<any> {
  let core: { runTool?: (name: string, input: unknown, options: { cwd: string }) => Promise<unknown> };
  try {
    core = await import(CORE);
  } catch {
    throw new NotImplemented(`core not found at ${CORE}`);
  }
  if (typeof core.runTool !== "function") throw new NotImplemented("core does not export runTool");
  return core.runTool(name, input, options);
}

export class NotImplemented extends Error {}

/** Resolves to the tool error of a failing call; fails if the call succeeds or is not implemented. */
export async function toolError(call: Promise<unknown>): Promise<Error> {
  try {
    await call;
  } catch (error) {
    if (error instanceof NotImplemented) throw error;
    if (!(error instanceof Error)) throw new Error(`tool rejected with a non-Error: ${String(error)}`);
    return error;
  }
  throw new Error("expected the tool call to fail, but it succeeded");
}

/** A temporary working directory with the given files, paths relative to it. */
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

/** Splits a ticket file into its parsed frontmatter and the body after it. */
export function parseTicket(text: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`no frontmatter in:\n${text}`);
  return { frontmatter: Bun.YAML.parse(match[1]!) as Record<string, unknown>, body: match[2]! };
}

/** A ticket file as people and agents write it by hand. */
export function ticket(frontmatter: string, body = ""): string {
  return `---\n${frontmatter.trim()}\n---\n${body}`;
}

export const config = (paths: string[]) => `paths:\n${paths.map((p) => `  - "${p}"`).join("\n")}\n`;

const ajv = new Ajv2020({ strict: false, allErrors: true });
const schemaDir = join(import.meta.dir, "../../spec/schemas/tools");
ajv.addSchema(await Bun.file(join(schemaDir, "ticket-summary.schema.json")).json(), "ticket-summary.schema.json");

/** Asserts that `output` matches the tool's `outputSchema`; returns the validation errors, or `[]`. */
export async function outputErrors(name: ToolName, output: unknown): Promise<unknown[]> {
  const tool = await Bun.file(join(schemaDir, `${name}.json`)).json();
  const validate = ajv.compile(tool.outputSchema);
  return validate(output) ? [] : (validate.errors ?? []);
}

/** Keys of a query result, sorted, since the contract does not define an order. */
export const keys = (result: { tickets: { key: string }[] }) => result.tickets.map((t) => t.key).sort();
