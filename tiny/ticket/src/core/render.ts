import { dirname, relative } from "node:path";
import type { Ticket } from "./index.ts";

type Statuses = Record<string, { "mmd-class": string[]; icon: string }>;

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
      other !== entry && other.parts.slice(-entry.length).join("/") === ending(entry))) {
      entry.length++;
    }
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
      do {
        id = `tt_${index++}${base.slice(3)}`;
      } while (used.has(id) || reserved.has(id));
      next.set(base, index);
    }
    used.add(id);
    result.set(entry.key, id);
  }
  return result;
}

export function renderTree(root: Ticket, all: Ticket[], statuses: Statuses): string {
  const output = root.path.replace(/\.tt\.md$/, ".tree.md");
  const byKey = new Map(all.map((ticket) => [ticket.key, ticket]));
  const status = (ticket: Ticket) =>
    ticket.status !== null && Object.hasOwn(statuses, ticket.status) ? statuses[ticket.status] : undefined;
  const icon = (ticket: Ticket) => status(ticket)?.icon ?? "❔";
  const link = (ticket: Ticket) => relative(dirname(output), ticket.path).replaceAll("\\", "/");
  const nodes = new Map<string, Ticket>();
  const edges: { child: Ticket; parent: Ticket; blocked: boolean }[] = [];
  const list: string[] = [];

  function visit(ticket: Ticket, depth: number) {
    list.push(`${"  ".repeat(depth)}- ${icon(ticket)} [${ticket.title ?? ticket.key}](${link(ticket)})`);
    if (nodes.has(ticket.key)) return;
    nodes.set(ticket.key, ticket);
    for (const dep of ticket.dependencies ?? []) {
      const child = byKey.get(dep.key);
      if (!child) continue;
      edges.push({
        child, parent: ticket,
        blocked: child.blocks?.some((block) => block.key === ticket.key) ?? false,
      });
      visit(child, depth + 1);
    }
  }
  visit(root, 0);

  const ids = nodeIds([...nodes.values()]);
  const id = (ticket: Ticket) => ids.get(ticket.key)!;
  const classes = new Map<string, string[]>();
  for (const ticket of nodes.values()) {
    for (const cls of status(ticket)?.["mmd-class"] ?? []) {
      const group = classes.get(cls) ?? [];
      group.push(id(ticket));
      classes.set(cls, group);
    }
  }
  const lines = [...nodes.values()].flatMap((ticket) => [
    `${id(ticket)}("${(ticket.title ?? ticket.key).replaceAll('"', "&quot;")}<br/>${icon(ticket)}")`,
    `click ${id(ticket)} "${link(ticket)}"`,
  ]);
  const attention = new Set(["attention", "escalation", "confirmed"]);
  const assignments = [...classes].sort(([a], [b]) => Number(attention.has(a)) - Number(attention.has(b)));
  const graph = [
    "---", "config:", "  layout: elk", "---", "flowchart RL", ...lines,
    ...edges.map(({ child, parent, blocked }) => `${id(child)} ${blocked ? "-->" : "-.->"} ${id(parent)}`),
    ...assignments.map(([cls, ids]) => `class ${ids.join(",")} ${cls}`),
    ...classDefs.map((def) => `classDef ${def}`),
  ];
  return `# ${root.title ?? root.key}\n\n\`\`\`mermaid\n${graph.join("\n")}\n\`\`\`\n\n${list.join("\n")}\n`;
}
