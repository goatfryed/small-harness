import { mkdir, open, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { renderTree } from "./render.ts";
import { matchesRef } from "./refs.ts";
import { validateTickets, type Finding } from "./validate.ts";
import { configuration, type Config } from "./config.ts";

export type ToolName = "query" | "update" | "assign" | "link" | "create" | "check";

export interface ToolOptions {
  /** Where the configuration is read; keys and paths are relative to it. */
  cwd: string;
}

export class NotImplementedError extends Error {
  override name = "NotImplementedError";
}

type Relation = { key: string };
export type Ticket = {
  key: string;
  wikilink: string;
  path: string;
  title: string | null;
  type: string | null;
  status: string | null;
  assignee: string | null;
  dependencies: Relation[] | null;
  dependents: Relation[];
  blocks: Relation[] | null;
  blockedBy: (Relation & { status: string | null })[];
};

function title(body: string): string | null {
  let fence: string | undefined;
  for (const line of body.split(/\r?\n/)) {
    if (fence) {
      const closing = /^ {0,3}(`+|~+)[ \t]*$/.exec(line)?.[1];
      if (closing && closing[0] === fence[0] && closing.length >= fence.length) fence = undefined;
      continue;
    }
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (opening && (opening[1]![0] !== "`" || !opening[2]!.includes("`"))) {
      fence = opening[1];
      continue;
    }
    const heading = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (heading) return heading[1]!;
  }
  return null;
}

function summary(path: string, text: string): Ticket {
  const match = /^---\r?\n([\s\S]*?)^---(?:\r?\n|$)([\s\S]*)$/m.exec(text);
  let data: Record<string, unknown> | null = {};
  if (match) {
    try {
      const parsed = Bun.YAML.parse(match[1]!);
      data = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown> : match[1]!.trim() === "" ? {} : null;
    } catch {
      data = null;
    }
  }
  function relations(field: string): Relation[] | null {
    if (!data) return null;
    if (!Object.hasOwn(data, field)) return [];
    const value = data[field];
    if (!Array.isArray(value)) return null;
    return value
      .filter((link): link is string => typeof link === "string" && /^\[\[[^\]]+\.tt\]\]$/.test(link))
      .map((link) => ({ key: link.slice(2, -2) }));
  }
  const key = path.slice(0, -3);
  return {
    key, wikilink: `[[${key}]]`, path,
    title: title(match ? match[2]! : text),
    type: typeof data?.type === "string" ? data.type : null,
    status: typeof data?.status === "string" ? data.status : null,
    assignee: typeof data?.assignee === "string" ? data.assignee : null,
    dependencies: relations("dependencies"), dependents: [],
    blocks: relations("blocks"), blockedBy: [],
  };
}

async function tickets(cwd: string, paths: Bun.Glob[]): Promise<Ticket[]> {
  const files = new Set<string>();
  for (const glob of paths) {
    for await (const path of glob.scan({ cwd, onlyFiles: true })) {
      if (path.endsWith(".tt.md")) files.add(path);
    }
  }
  const all = await Promise.all([...files].sort().map(async (path) =>
    summary(path, await Bun.file(join(cwd, path)).text())));
  const byKey = new Map(all.map((ticket) => [ticket.key, ticket]));
  for (const ticket of all) {
    for (const { key } of ticket.dependencies ?? []) {
      byKey.get(key)?.dependents.push({ key: ticket.key });
    }
    for (const { key } of ticket.blocks ?? []) {
      byKey.get(key)?.blockedBy.push({ key: ticket.key, status: ticket.status });
    }
  }
  return all;
}

function inputObject(input: unknown, allowed: string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Invalid tool input");
  return input as Record<string, unknown>;
}

async function query(input: unknown, cwd: string, paths: Bun.Glob[]): Promise<{ tickets: Ticket[] }> {
  const params = inputObject(input, ["ticket", "status", "type", "assignee", "blocked", "blocking"]);
  for (const field of ["ticket", "status", "type", "assignee"]) {
    const value = params[field];
    if (value !== undefined && (!Array.isArray(value) ||
      !value.every((item) => typeof item === "string" || (field === "assignee" && item === null)))) {
      throw new Error(`Invalid ${field}`);
    }
  }
  for (const field of ["blocked", "blocking"]) {
    if (params[field] !== undefined && typeof params[field] !== "boolean") throw new Error(`Invalid ${field}`);
  }
  const all = await tickets(cwd, paths);
  return { tickets: all.filter((ticket) =>
    (params.ticket === undefined || (params.ticket as string[]).some((ref) => matchesRef(ticket.key, ref))) &&
    (params.status === undefined || (ticket.status !== null && (params.status as string[]).includes(ticket.status))) &&
    (params.type === undefined || (ticket.type !== null && (params.type as string[]).includes(ticket.type))) &&
    (params.assignee === undefined || (params.assignee as (string | null)[]).includes(ticket.assignee)) &&
    (params.blocked === undefined || params.blocked === (ticket.blockedBy.length > 0)) &&
    (params.blocking === undefined || params.blocking === ((ticket.blocks?.length ?? 0) > 0))
  ) };
}

async function ticketDirectory(cwd: string, path: string): Promise<string> {
  const root = await realpath(cwd);
  let directory = root;
  for (const part of path.split("/").slice(0, -1)) {
    directory = join(directory, part);
    await mkdir(directory, { recursive: false }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    const resolved = await realpath(directory);
    const rel = relative(root, resolved);
    if (rel === ".." || rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || isAbsolute(rel)) {
      throw new Error("Ticket directory escapes working directory");
    }
    directory = resolved;
  }
  return directory;
}

async function create(input: unknown, cwd: string, paths: Bun.Glob[]): Promise<Ticket> {
  const params = inputObject(input, ["key", "type", "status", "body"]);
  if (typeof params.key !== "string" || typeof params.type !== "string" ||
      typeof params.status !== "string" || typeof params.body !== "string") {
    throw new Error("Invalid create input");
  }
  if (!params.key || isAbsolute(params.key) || params.key.endsWith(".md") ||
      params.key.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Invalid ticket key");
  }

  const key = params.key.endsWith(".tt") ? params.key : `${params.key}.tt`;
  const path = `${key}.md`;
  if (!paths.some((glob) => glob.match(path))) throw new Error(`Ticket is outside configured paths: ${path}`);

  const directory = await ticketDirectory(cwd, path);
  const text = `---\n${Bun.YAML.stringify({ type: params.type, status: params.status }, null, 2)}\n---\n${params.body}`;
  const file = await open(resolve(directory, path.split("/").at(-1)!), "wx");
  try {
    await file.writeFile(text);
  } finally {
    await file.close();
  }
  const all = await tickets(cwd, paths);
  return all.find((ticket) => ticket.key === key) ?? summary(path, text);
}

async function check(input: unknown, cwd: string, config: Config): Promise<{ findings: Finding[] }> {
  const params = inputObject(input, ["ticket"]);
  if (params.ticket !== undefined &&
      (!Array.isArray(params.ticket) || !params.ticket.every((ref) => typeof ref === "string"))) {
    throw new Error("Invalid ticket");
  }
  const refs = params.ticket as string[] | undefined;
  const all = await tickets(cwd, config.paths);
  const selected = all.filter((ticket) => !refs || refs.some((ref) => matchesRef(ticket.key, ref)));
  const texts = new Map(await Promise.all(selected.map(async (ticket) =>
    [ticket.path, await Bun.file(join(cwd, ticket.path)).text()] as const)));
  return validateTickets(all, texts, config, refs);
}

export async function exportTree(ref: string, options: ToolOptions): Promise<string> {
  const config = await configuration(options.cwd);
  const all = await tickets(options.cwd, config.paths);
  const normalized = ref.replace(/^\[\[|\]\]$/g, "").replace(/\.md$/, "").replace(/\.tt$/, "") + ".tt";
  const exact = all.find((ticket) => ticket.key === normalized);
  const matches = exact ? [exact] : all.filter((ticket) => matchesRef(ticket.key, ref));
  if (matches.length !== 1) {
    throw new Error(`Root ${ref} matches ${matches.length ? matches.map((t) => t.key).join(", ") : "no tickets"}`);
  }
  const root = matches[0]!;
  const output = root.path.replace(/\.tt\.md$/, ".tree.md");
  await writeFile(join(options.cwd, output), renderTree(root, all, config.statuses));
  return output;
}

/** Resolves to output matching the tool's `outputSchema`; a tool failure rejects with an `Error`. */
export async function runTool(name: ToolName, input: unknown, options: ToolOptions): Promise<unknown> {
  if (name !== "create" && name !== "query" && name !== "check") throw new NotImplementedError(`tool "${name}" is not implemented`);
  const config = await configuration(options.cwd);
  if (name === "check") return check(input, options.cwd, config);
  return name === "create" ? create(input, options.cwd, config.paths) : query(input, options.cwd, config.paths);
}
