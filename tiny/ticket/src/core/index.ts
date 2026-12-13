import { mkdir, open, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { renderTree } from "./render.ts";
import { isFullWikilink, matchesRef } from "./refs.ts";
import { validateTickets, type Finding } from "./validate.ts";
import { configuration, type Config } from "./config.ts";
import { isAlias, isMap, isScalar, isSeq, parseDocument, visit } from "yaml";

export type ToolName = "query" | "update" | "create" | "check";

export interface ToolOptions {
  /** Where the configuration is read; keys and paths are relative to it. */
  cwd: string;
}

export class NotImplementedError extends Error {
  override name = "NotImplementedError";
}

export type Ticket = {
  key: string;
  wikilink: string;
  path: string;
  title: string | null;
  type: string | null;
  status: string | null;
  assignee: Roles | null;
  needs: { key: string; status: string | null }[] | null;
};

/** Role name to an opaque value, such as `{ worker: "session:ses_1" }`. */
export type Roles = Record<string, string>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Reads `assignee` tolerantly: a legacy string is the worker; entries that are not strings are ignored. */
function readRoles(value: unknown): Roles | null {
  if (typeof value === "string") return { worker: value };
  if (!isRecord(value)) return null;
  const entries = Object.entries(value).filter(([, item]) => typeof item === "string");
  return entries.length ? Object.fromEntries(entries) as Roles : null;
}

function roleOf(roles: Roles | null, role: string): string | null {
  return roles && Object.hasOwn(roles, role) ? roles[role]! : null;
}

function checkRoles(names: string[], config: Config): void {
  const unknown = names.find((role) => !config.roles.includes(role));
  if (unknown !== undefined) throw new Error(`Unknown role: ${unknown}`);
}

/** One-line flow map with quoted values; configured roles first, in configured order. */
function flowRoles(roles: Roles, config: Config): string {
  const order = (role: string) => {
    const index = config.roles.indexOf(role);
    return index < 0 ? config.roles.length : index;
  };
  const names = Object.keys(roles).sort((a, b) => order(a) - order(b));
  if (!names.length) return "null";
  const key = (name: string) => /^[A-Za-z_][\w-]*$/.test(name) &&
    !/^(null|true|false|yes|no|on|off|y|n)$/i.test(name) ? name : JSON.stringify(name);
  return `{ ${names.map((name) => `${key(name)}: ${JSON.stringify(roles[name])}`).join(", ")} }`;
}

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
  function needs(): Ticket["needs"] {
    if (!data) return null;
    if (!Object.hasOwn(data, "needs")) return [];
    const value = data.needs;
    if (!Array.isArray(value)) return null;
    return value
      .filter(isFullWikilink)
      .map((link) => ({ key: link.slice(2, -2), status: null }));
  }
  const key = path.slice(0, -3);
  return {
    key, wikilink: `[[${key}]]`, path,
    title: title(match ? match[2]! : text),
    type: typeof data?.type === "string" ? data.type : null,
    status: typeof data?.status === "string" ? data.status : null,
    assignee: readRoles(data?.assignee),
    needs: needs(),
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
    for (const need of ticket.needs ?? []) need.status = byKey.get(need.key)?.status ?? null;
  }
  return all;
}

function resolveTicket(all: Ticket[], ref: string, label: string): Ticket {
  const normalized = ref.replace(/^\[\[|\]\]$/g, "").replace(/\.md$/, "").replace(/\.tt$/, "") + ".tt";
  const exact = all.find((ticket) => ticket.key === normalized);
  const matches = exact ? [exact] : all.filter((ticket) => matchesRef(ticket.key, ref));
  if (matches.length !== 1) {
    throw new Error(`${label} ${ref} matches ${matches.length ? matches.map((t) => t.key).join(", ") : "no tickets"}`);
  }
  return matches[0]!;
}

function inputObject(input: unknown, allowed: string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Invalid tool input");
  return input as Record<string, unknown>;
}

async function query(input: unknown, cwd: string, config: Config): Promise<{ tickets: Ticket[] }> {
  const params = inputObject(input, ["ticket", "status", "type", "assignee", "needing", "needed"]);
  for (const field of ["ticket", "status", "type"]) {
    const value = params[field];
    if (value !== undefined && (!Array.isArray(value) || !value.every((item) => typeof item === "string"))) {
      throw new Error(`Invalid ${field}`);
    }
  }
  const assignee = params.assignee;
  if (assignee !== undefined) {
    if (!isRecord(assignee) || !Object.values(assignee).every((values) =>
      Array.isArray(values) && values.every((item) => typeof item === "string" || item === null))) {
      throw new Error("Invalid assignee");
    }
    checkRoles(Object.keys(assignee), config);
  }
  for (const field of ["needing", "needed"]) {
    if (params[field] !== undefined && typeof params[field] !== "boolean") throw new Error(`Invalid ${field}`);
  }
  const all = await tickets(cwd, config.paths);
  return { tickets: all.filter((ticket) =>
    (params.ticket === undefined || (params.ticket as string[]).some((ref) => matchesRef(ticket.key, ref))) &&
    (params.status === undefined || (ticket.status !== null && (params.status as string[]).includes(ticket.status))) &&
    (params.type === undefined || (ticket.type !== null && (params.type as string[]).includes(ticket.type))) &&
    (assignee === undefined || Object.entries(assignee as Record<string, (string | null)[]>)
      .every(([role, values]) => values.includes(roleOf(ticket.assignee, role)))) &&
    (params.needing === undefined || params.needing === ((ticket.needs?.length ?? 0) > 0)) &&
    (params.needed === undefined || params.needed === all.some((other) => other.needs?.some(({ key }) => key === ticket.key)))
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
  const params = inputObject(input, ["key", "type", "status", "body", "needs"]);
  if (typeof params.key !== "string" || typeof params.type !== "string" ||
      typeof params.status !== "string" || typeof params.body !== "string") {
    throw new Error("Invalid create input");
  }
  if (params.needs !== undefined && !validLinks(params.needs)) throw new Error("Invalid needs");
  if (!params.key || isAbsolute(params.key) || params.key.endsWith(".md") ||
      params.key.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Invalid ticket key");
  }

  const key = params.key.endsWith(".tt") ? params.key : `${params.key}.tt`;
  const path = `${key}.md`;
  if (!paths.some((glob) => glob.match(path))) throw new Error(`Ticket is outside configured paths: ${path}`);

  const directory = await ticketDirectory(cwd, path);
  const data = { type: params.type, status: params.status, ...(params.needs === undefined ? {} : { needs: params.needs }) };
  const text = `---\n${Bun.YAML.stringify(data, null, 2)}\n---\n${params.body}`;
  const file = await open(resolve(directory, path.split("/").at(-1)!), "wx");
  try {
    await file.writeFile(text);
  } finally {
    await file.close();
  }
  const all = await tickets(cwd, paths);
  return all.find((ticket) => ticket.key === key) ?? summary(path, text);
}

function validLinks(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isFullWikilink);
}

async function update(input: unknown, cwd: string, config: Config): Promise<Ticket> {
  const params = inputObject(input, ["ticket", "status", "assignee", "steal", "needs"]);
  const hasStatus = Object.hasOwn(params, "status");
  const hasAssignee = Object.hasOwn(params, "assignee");
  const hasNeeds = Object.hasOwn(params, "needs");
  const hasSteal = Object.hasOwn(params, "steal");
  const assignee = params.assignee as Record<string, string | null>;
  const steal = params.steal as Record<string, string> | undefined;
  if (typeof params.ticket !== "string" || (!hasStatus && !hasAssignee && !hasNeeds) ||
      (hasStatus && typeof params.status !== "string") ||
      (hasNeeds && !validLinks(params.needs)) ||
      (hasAssignee && (!isRecord(assignee) || !Object.keys(assignee).length ||
        !Object.values(assignee).every((value) => value === null || typeof value === "string"))) ||
      (hasSteal && (!hasAssignee || !isRecord(steal) ||
        !Object.entries(steal).every(([role, value]) => typeof value === "string" && Object.hasOwn(assignee, role))))) {
    throw new Error("Invalid update input");
  }
  const ref = params.ticket.startsWith("[[") && params.ticket.endsWith("]]")
    ? params.ticket.slice(2, -2) : params.ticket;
  if (/[*?[]/.test(ref)) throw new Error("Invalid update input");
  if (hasStatus && !Object.hasOwn(config.statuses, params.status as string)) throw new Error(`Unknown status: ${params.status}`);
  if (hasAssignee) checkRoles(Object.keys(assignee), config);

  const ticket = resolveTicket(await tickets(cwd, config.paths), params.ticket, "Ticket");
  const roles: Roles = { ...ticket.assignee };
  let rolesChanged = false;
  for (const [role, value] of hasAssignee ? Object.entries(assignee) : []) {
    const held = roleOf(ticket.assignee, role);
    if (value === held) continue;
    if (held !== null && roleOf(steal ?? null, role) !== held) {
      const current = JSON.stringify(held);
      throw new Error(`Role ${role} is held by ${current}; pass steal: { ${role}: ${current} } to replace it`);
    }
    if (value === null) delete roles[role];
    else roles[role] = value;
    rolesChanged = true;
  }
  const fields: [string, string][] = [];
  if (hasStatus) fields.push(["status", JSON.stringify(params.status)]);
  if (rolesChanged) fields.push(["assignee", flowRoles(roles, config)]);
  if (hasNeeds) fields.push(["needs", JSON.stringify(params.needs)]);
  if (!fields.length) return ticket;
  const path = join(cwd, ticket.path);
  const text = await Bun.file(path).text();
  const frontmatter = /^---\r?\n([\s\S]*?)^---(?:\r?\n|$)/m.exec(text);
  if (!frontmatter || frontmatter.index !== 0) throw new Error("Ticket has no valid frontmatter");
  let source = frontmatter[1]!;
  for (const [field, value] of fields) {
    const doc = parseDocument(source);
    if (doc.errors.length || (doc.contents && !isMap(doc.contents))) throw new Error("Invalid ticket frontmatter");
    const map = isMap(doc.contents) ? doc.contents : null;
    const pair = map?.items.find((item) => item.key && "value" in item.key && item.key.value === field);
    if (pair?.value && !isScalar(pair.value) && !isAlias(pair.value) &&
        !(field === "needs" && isSeq(pair.value)) && !(field === "assignee" && isMap(pair.value))) {
      throw new Error(`Cannot safely update non-scalar ${field}`);
    }
    // Entries tolerant reading ignores would be lost on rewrite.
    if (isMap(pair?.value) && !pair.value.items.every((item) =>
      isScalar(item.value) && (item.value.value === null || typeof item.value.value === "string"))) {
      throw new Error(`Cannot safely update ${field} with entries that are not strings`);
    }
    if (pair?.value && (isScalar(pair.value) || isSeq(pair.value) || isMap(pair.value)) && pair.value.anchor) {
      const anchor = pair.value.anchor;
      let referenced = false;
      visit(doc, (_key, node) => {
        if (isAlias(node) && node.source === anchor) referenced = true;
      });
      if (referenced) throw new Error(`Cannot safely update referenced ${field} anchor`);
    }
    if (isMap(pair?.value) && !pair.value.flow && pair.value.range && pair.key && "range" in pair.key && pair.key.range) {
      // A block map becomes one line: replace from the end of the key through the end of the map.
      const start = pair.key.range[1];
      const end = pair.value.range[1];
      const original = source.slice(start, end);
      if (/(^|\s)#/.test(original)) throw new Error(`Cannot safely update commented ${field} map`);
      source = source.slice(0, start) + `: ${value}` +
        (original.endsWith("\n") ? (original.endsWith("\r\n") ? "\r\n" : "\n") : "") + source.slice(end);
    } else if (pair?.value && "range" in pair.value && pair.value.range) {
      const [start, end] = pair.value.range;
      const original = source.slice(start, end);
      if ((isSeq(pair.value) || isMap(pair.value)) && /(^|\s)#/.test(original)) {
        throw new Error(`Cannot safely update commented ${field}`);
      }
      const blockComment = /^[|>][^\r\n]*?(\s+#[^\r\n]*)/.exec(original)?.[1] ?? "";
      source = source.slice(0, start) + (start === end ? " " : "") + value +
        blockComment +
        (original.endsWith("\n") ? (original.endsWith("\r\n") ? "\r\n" : "\n") : "") + source.slice(end);
    } else if (map?.flow && map.range) {
      const pos = map.range[1] - 1;
      const prefix = source.slice(0, pos);
      const last = map.items.at(-1);
      const lastNode = last?.value ?? last?.key;
      const tail = lastNode && "range" in lastNode && lastNode.range
        ? source.slice(lastNode.range[1], pos).replace(/#[^\r\n]*/g, "") : "";
      source = prefix + (map.items.length && !/,/.test(tail) ? ", " : " ") + `${field}: ${value}` + source.slice(pos);
    } else {
      source += `${field}: ${value}${text.startsWith("---\r\n") ? "\r\n" : "\n"}`;
    }
  }
  const offset = frontmatter.index + frontmatter[0].indexOf("\n") + 1;
  await writeFile(path, text.slice(0, offset) + source + text.slice(offset + frontmatter[1]!.length));
  return (await tickets(cwd, config.paths)).find((item) => item.key === ticket.key)!;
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

export { hierarchy } from "./hierarchy.ts";

/** Loads all configured tickets and resolves `root` among them, for views built on the core. */
export async function loadTickets(root: string, options: ToolOptions): Promise<{
  root: Ticket;
  tickets: Ticket[];
  index: string[];
}> {
  const config = await configuration(options.cwd);
  const all = await tickets(options.cwd, config.paths);
  return { root: resolveTicket(all, root, "Root"), tickets: all, index: config.index };
}

export async function exportTree(ref: string, options: ToolOptions): Promise<string> {
  const config = await configuration(options.cwd);
  const all = await tickets(options.cwd, config.paths);
  const root = resolveTicket(all, ref, "Root");
  const output = root.path.replace(/\.tt\.md$/, ".tree.md");
  await writeFile(join(options.cwd, output), renderTree(root, all, config.statuses, config.index));
  return output;
}

/** Resolves to output matching the tool's `outputSchema`; a tool failure rejects with an `Error`. */
export async function runTool(name: ToolName, input: unknown, options: ToolOptions): Promise<unknown> {
  if (name !== "create" && name !== "query" && name !== "check" && name !== "update") throw new NotImplementedError(`tool "${name}" is not implemented`);
  const config = await configuration(options.cwd);
  if (name === "check") return check(input, options.cwd, config);
  if (name === "update") return update(input, options.cwd, config);
  return name === "create" ? create(input, options.cwd, config.paths) : query(input, options.cwd, config);
}
