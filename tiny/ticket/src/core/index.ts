import { mkdir, open, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

export type ToolName = "query" | "update" | "assign" | "link" | "create" | "check";

export interface ToolOptions {
  /** Where the configuration is read; keys and paths are relative to it. */
  cwd: string;
}

export class NotImplementedError extends Error {
  override name = "NotImplementedError";
}

type Relation = { key: string };
type Ticket = {
  key: string; wikilink: string; path: string; title: string | null;
  type: string | null; status: string | null; assignee: string | null;
  dependencies: Relation[] | null; dependents: Relation[]; blocks: Relation[] | null;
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

type Config = { paths: Bun.Glob[]; statuses: Record<string, { "mmd-class": string[]; icon: string }>; types?: string[] };

async function configuration(cwd: string): Promise<Config> {
  const names = [".tiny-ticket.yaml", "tiny-ticket.config.yaml", ".config/tiny-ticket.yaml"];
  const exists = await Promise.all(names.map((name) => Bun.file(join(cwd, name)).exists()));
  const found = names.filter((_, i) => exists[i]);
  if (found.length !== 1) throw new Error(found.length ? `Multiple configuration files: ${found.join(", ")}` : "No configuration file found");
  const config = Bun.YAML.parse(await Bun.file(join(cwd, found[0]!)).text()) as { paths?: unknown; statuses?: unknown; types?: unknown } | null;
  if (!config || !Array.isArray(config.paths) || !config.paths.every((p) => typeof p === "string")) {
    throw new Error("Configuration paths must be an array of globs");
  }
  const statuses = config.statuses ?? {};
  if (!statuses || typeof statuses !== "object" || Array.isArray(statuses) ||
      Object.values(statuses).some((value) => !value || typeof value !== "object" ||
        !Array.isArray(value["mmd-class"]) || !value["mmd-class"].every((item: unknown) => typeof item === "string") ||
        typeof value.icon !== "string")) throw new Error("Invalid statuses configuration");
  if (config.types !== undefined && (!Array.isArray(config.types) || !config.types.every((type) => typeof type === "string"))) {
    throw new Error("Invalid types configuration");
  }
  return { paths: config.paths.map((path) => new Bun.Glob(path)), statuses: statuses as Config["statuses"], types: config.types as string[] | undefined };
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
  const all = await Promise.all([...files].sort().map(async (path) => summary(path, await Bun.file(join(cwd, path)).text())));
  const byKey = new Map(all.map((ticket) => [ticket.key, ticket]));
  for (const ticket of all) {
    for (const { key } of ticket.dependencies ?? []) byKey.get(key)?.dependents.push({ key: ticket.key });
    for (const { key } of ticket.blocks ?? []) byKey.get(key)?.blockedBy.push({ key: ticket.key, status: ticket.status });
  }
  return all;
}

function inputObject(input: unknown, allowed: string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Invalid tool input");
  return input as Record<string, unknown>;
}

function matchesRef(key: string, ref: string): boolean {
  const unwrapped = ref.startsWith("[[") && ref.endsWith("]]") ? ref.slice(2, -2) : ref;
  if (/[*?[]/.test(unwrapped)) return new Bun.Glob(unwrapped).match(key);
  const normalized = unwrapped.replace(/\.md$/, "").replace(/\.tt$/, "") + ".tt";
  return key === normalized || key.endsWith(`/${normalized}`);
}

async function query(input: unknown, cwd: string, paths: Bun.Glob[]): Promise<{ tickets: Ticket[] }> {
  const params = inputObject(input, ["ticket", "status", "type", "assignee", "blocked", "blocking"]);
  for (const field of ["ticket", "status", "type", "assignee"]) {
    const value = params[field];
    if (value !== undefined && (!Array.isArray(value) ||
      !value.every((item) => typeof item === "string" || (field === "assignee" && item === null)))) throw new Error(`Invalid ${field}`);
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

async function create(input: unknown, cwd: string, paths: Bun.Glob[]): Promise<Ticket> {
  const params = inputObject(input, ["key", "type", "status", "body"]);
  if (typeof params.key !== "string" || typeof params.type !== "string" ||
      typeof params.status !== "string" || typeof params.body !== "string") throw new Error("Invalid create input");
  if (!params.key || isAbsolute(params.key) || params.key.endsWith(".md") ||
      params.key.split("/").some((part) => !part || part === "." || part === "..")) throw new Error("Invalid ticket key");
  const key = params.key.endsWith(".tt") ? params.key : `${params.key}.tt`;
  const path = `${key}.md`;
  if (!paths.some((glob) => glob.match(path))) throw new Error(`Ticket is outside configured paths: ${path}`);
  const root = await realpath(cwd);
  const parts = path.split("/");
  let directory = root;
  for (const part of parts.slice(0, -1)) {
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
  const text = `---\n${Bun.YAML.stringify({ type: params.type, status: params.status }, null, 2)}\n---\n${params.body}`;
  const file = await open(resolve(directory, parts.at(-1)!), "wx");
  try { await file.writeFile(text); } finally { await file.close(); }
  const all = await tickets(cwd, paths);
  return all.find((ticket) => ticket.key === key) ?? summary(path, text);
}

type Finding = { path: string; rule: string; severity: "error" | "warning"; message: string };

async function check(input: unknown, cwd: string, config: Config): Promise<{ findings: Finding[] }> {
  const params = inputObject(input, ["ticket"]);
  if (params.ticket !== undefined && (!Array.isArray(params.ticket) || !params.ticket.every((ref) => typeof ref === "string"))) throw new Error("Invalid ticket");
  const refs = params.ticket as string[] | undefined;
  const all = await tickets(cwd, config.paths);
  const selected = all.filter((ticket) => !refs || refs.some((ref) => matchesRef(ticket.key, ref)));
  const findings: Finding[] = [];
  const add = (path: string, rule: string, message: string, severity: Finding["severity"] = "error") => findings.push({ path, rule, severity, message });
  for (const ref of refs ?? []) if (!all.some((ticket) => matchesRef(ticket.key, ref))) add(ref, "missing-ticket", `No ticket matches ${ref}`);
  const resolveLink = (key: string) => all.filter((ticket) => matchesRef(ticket.key, key));
  for (const ticket of selected) {
    const text = await Bun.file(join(cwd, ticket.path)).text();
    const match = /^---\r?\n([\s\S]*?)^---(?:\r?\n|$)/m.exec(text);
    const front = match?.index === 0 ? match : null;
    let data: unknown;
    try { data = front && Bun.YAML.parse(front[1]!); } catch { data = null; }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      add(ticket.path, "frontmatter", "Missing or unreadable frontmatter");
    } else {
      const fields = data as Record<string, unknown>;
      for (const field of ["type", "status"]) if (typeof fields[field] !== "string") add(ticket.path, "frontmatter", `${field} must be a string`);
      for (const field of ["dependencies", "blocks"]) {
        const value = fields[field];
        if (value !== undefined && (!Array.isArray(value) || !value.every((item) => typeof item === "string" && /^\[\[[^\]]+\.tt\]\]$/.test(item)))) {
          add(ticket.path, "frontmatter", `${field} must be a list of ticket wikilinks`);
        }
      }
    }
    if (ticket.status !== null && !Object.hasOwn(config.statuses, ticket.status)) add(ticket.path, "unknown-status", `Unknown status: ${ticket.status}`);
    if (ticket.type !== null && config.types && !config.types.includes(ticket.type)) add(ticket.path, "unknown-type", `Unknown type: ${ticket.type}`);
    for (const { key } of [...ticket.dependencies ?? [], ...ticket.blocks ?? []]) {
      const matches = resolveLink(key);
      if (!matches.length) add(ticket.path, "missing-link", `No ticket matches ${key}`);
      else if (matches.length > 1) add(ticket.path, "ambiguous-link", `Ambiguous link ${key}: ${matches.map((t) => t.key).join(", ")}`);
    }
    for (const { key } of ticket.blocks ?? []) {
      const matches = resolveLink(key);
      if (matches.length === 1 && !matches[0]!.dependencies?.some((dep) => resolveLink(dep.key).includes(ticket))) {
        add(ticket.path, "block-without-dependency", `${key} does not depend on ${ticket.key}`, "warning");
      }
    }
    const visited = new Set<string>();
    const reachesSelf = (current: Ticket): boolean => {
      if (visited.has(current.key)) return false;
      visited.add(current.key);
      return (current.dependencies ?? []).some(({ key }) => {
        const matches = resolveLink(key);
        return matches.length === 1 && (matches[0] === ticket || reachesSelf(matches[0]!));
      });
    };
    if (reachesSelf(ticket)) add(ticket.path, "cycle", "Ticket is part of a dependency cycle");
  }
  return { findings };
}

const classDefs = [
  "idea fill:#1A1A1A,stroke:#777D89,stroke-width:2px",
  "ready fill:#1E2D3C,stroke:#6495C4,stroke-width:2px",
  "in_progress fill:#352719,stroke:#FF850A,stroke-width:2px",
  "failed fill:#3A1A1E,stroke:#B83A48,stroke-width:2px",
  "done fill:#1B3029,stroke:#2D936C,stroke-width:2px",
  "cancelled fill:#111111,stroke:#555555,stroke-width:2px,stroke-dasharray:4 4,color:#888888",
  "attention stroke:#E0B000,stroke-width:6px",
  "escalation stroke:#B83A48,stroke-width:6px",
  "confirmed stroke:#2D936C,stroke-width:6px",
];

function nodeIds(tickets: Ticket[]): Map<string, string> {
  const entries = tickets.map(({ key }) => ({ key, parts: key.slice(0, -3).split("/"), length: 1 }));
  const ending = (entry: typeof entries[number]) => entry.parts.slice(-entry.length).join("/");
  for (const entry of entries) {
    while (entry.length < entry.parts.length && entries.some((other) =>
      other !== entry && other.parts.slice(-entry.length).join("/") === ending(entry))) entry.length++;
  }
  const candidate = (entry: typeof entries[number]) => `tt_${ending(entry).replace(/[^A-Za-z0-9]+/g, "_")}`;
  while (true) {
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(candidate(entry), (counts.get(candidate(entry)) ?? 0) + 1);
    let changed = false;
    for (const entry of entries) {
      if (counts.get(candidate(entry))! > 1 && entry.length < entry.parts.length) {
        entry.length++;
        changed = true;
      }
    }
    if (!changed) break;
  }
  const reserved = new Set(entries.map(candidate));
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(candidate(entry), (counts.get(candidate(entry)) ?? 0) + 1);
  const next = new Map<string, number>();
  const used = new Set<string>();
  const result = new Map<string, string>();
  for (const entry of entries.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) {
    const base = candidate(entry);
    let id = base;
    if (counts.get(base)! > 1) {
      let index = next.get(base) ?? 0;
      do { id = `tt_${index++}${base.slice(3)}`; } while (used.has(id) || reserved.has(id));
      next.set(base, index);
    }
    used.add(id);
    result.set(entry.key, id);
  }
  return result;
}

export async function exportTree(ref: string, options: ToolOptions): Promise<string> {
  const config = await configuration(options.cwd);
  const all = await tickets(options.cwd, config.paths);
  const normalized = ref.replace(/^\[\[|\]\]$/g, "").replace(/\.md$/, "").replace(/\.tt$/, "") + ".tt";
  const exact = all.find((ticket) => ticket.key === normalized);
  const matches = exact ? [exact] : all.filter((ticket) => matchesRef(ticket.key, ref));
  if (matches.length !== 1) throw new Error(`Root ${ref} matches ${matches.length ? matches.map((t) => t.key).join(", ") : "no tickets"}`);
  const root = matches[0]!;
  const output = root.path.replace(/\.tt\.md$/, ".tree.md");
  const byKey = new Map(all.map((ticket) => [ticket.key, ticket]));
  const status = (ticket: Ticket) => ticket.status !== null && Object.hasOwn(config.statuses, ticket.status) ? config.statuses[ticket.status] : undefined;
  const icon = (ticket: Ticket) => status(ticket)?.icon ?? "❔";
  const link = (ticket: Ticket) => relative(dirname(output), ticket.path).replaceAll("\\", "/");
  const nodes = new Map<string, Ticket>();
  const edges: { child: Ticket; parent: Ticket; blocked: boolean }[] = [];
  const list: string[] = [];
  const visit = (ticket: Ticket, depth: number) => {
    list.push(`${"  ".repeat(depth)}- ${icon(ticket)} [${ticket.title ?? ticket.key}](${link(ticket)})`);
    if (nodes.has(ticket.key)) return;
    nodes.set(ticket.key, ticket);
    for (const dep of ticket.dependencies ?? []) {
      const child = byKey.get(dep.key);
      if (!child) continue;
      edges.push({ child, parent: ticket, blocked: child.blocks?.some((block) => block.key === ticket.key) ?? false });
      visit(child, depth + 1);
    }
  };
  visit(root, 0);
  const ids = nodeIds([...nodes.values()]);
  const id = (ticket: Ticket) => ids.get(ticket.key)!;
  const classes = new Map<string, string[]>();
  for (const ticket of nodes.values()) for (const cls of status(ticket)?.["mmd-class"] ?? []) {
    const group = classes.get(cls) ?? [];
    group.push(id(ticket));
    classes.set(cls, group);
  }
  const lines = [...nodes.values()].flatMap((ticket) => [
    `${id(ticket)}("${(ticket.title ?? ticket.key).replaceAll('"', "&quot;")}<br/>${icon(ticket)}")`,
    `click ${id(ticket)} "${link(ticket)}"`,
  ]);
  const attention = new Set(["attention", "escalation", "confirmed"]);
  const assignments = [...classes].sort(([a], [b]) => Number(attention.has(a)) - Number(attention.has(b)));
  const graph = ["---", "config:", "  layout: elk", "---", "flowchart RL", ...lines,
    ...edges.map(({ child, parent, blocked }) => `${id(child)} ${blocked ? "-->" : "-.->"} ${id(parent)}`),
    ...assignments.map(([cls, ids]) => `class ${ids.join(",")} ${cls}`), ...classDefs.map((def) => `classDef ${def}`)];
  await writeFile(join(options.cwd, output), `# ${root.title ?? root.key}\n\n\`\`\`mermaid\n${graph.join("\n")}\n\`\`\`\n\n${list.join("\n")}\n`);
  return output;
}

/** Resolves to output matching the tool's `outputSchema`; a tool failure rejects with an `Error`. */
export async function runTool(name: ToolName, input: unknown, options: ToolOptions): Promise<unknown> {
  if (name !== "create" && name !== "query" && name !== "check") throw new NotImplementedError(`tool "${name}" is not implemented`);
  const config = await configuration(options.cwd);
  if (name === "check") return check(input, options.cwd, config);
  return name === "create" ? create(input, options.cwd, config.paths) : query(input, options.cwd, config.paths);
}
