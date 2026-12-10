import { dirname, relative } from "node:path";
import type { Ticket } from "./index.ts";
import { hierarchy } from "./hierarchy.ts";
import { matchesRef } from "./refs.ts";

type Statuses = Record<string, { "mmd-class": string[]; icon: string }>;
type IdEntry = { key: string; parts: string[]; length: number };
type Edge = { child: Ticket; parent: Ticket; blocked: boolean };
type Tree = {
  nodes: Ticket[];
  edges: Edge[];
  hierarchyEdges: { parent: Ticket; child: Ticket }[];
  items: { ticket: Ticket; depth: number }[];
};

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

function ending(entry: IdEntry): string {
  return entry.parts.slice(-entry.length).join("/");
}

function normalizedId(entry: IdEntry): string {
  return `tt_${ending(entry).replace(/[^A-Za-z0-9]+/g, "_")}`;
}

function shortestEndings(tickets: Ticket[]): IdEntry[] {
  const entries = tickets.map(({ key }) => ({ key, parts: key.slice(0, -3).split("/"), length: 1 }));

  for (const entry of entries) {
    while (entry.length < entry.parts.length && entries.some((other) =>
      other !== entry && other.parts.slice(-entry.length).join("/") === ending(entry))) {
      entry.length++;
    }
  }
  return entries;
}

function countIds(entries: IdEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const id = normalizedId(entry);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

function lengthenCollisions(entries: IdEntry[]): void {
  while (true) {
    const counts = countIds(entries);
    let changed = false;

    for (const entry of entries) {
      if (counts.get(normalizedId(entry))! > 1 && entry.length < entry.parts.length) {
        entry.length++;
        changed = true;
      }
    }
    if (!changed) return;
  }
}

function numberCollisions(entries: IdEntry[]): Map<string, string> {
  const counts = countIds(entries);
  const reserved = new Set(entries.map(normalizedId));
  const next = new Map<string, number>();
  const used = new Set<string>();
  const result = new Map<string, string>();

  for (const entry of entries.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) {
    const base = normalizedId(entry);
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

function nodeIds(tickets: Ticket[]): Map<string, string> {
  const entries = shortestEndings(tickets);
  lengthenCollisions(entries);
  return numberCollisions(entries);
}

function walkTree(root: Ticket, tickets: Ticket[], indexNames: string[]): Tree {
  const { parents } = hierarchy(tickets, indexNames);
  const children = new Map<string, Ticket[]>();
  for (const ticket of tickets) {
    const parent = parents.get(ticket.key);
    if (!parent) continue;
    const siblings = children.get(parent) ?? [];
    siblings.push(ticket);
    children.set(parent, siblings);
  }
  const nodes = new Map<string, Ticket>();
  const edges: Edge[] = [];
  const hierarchyEdges: Tree["hierarchyEdges"] = [];
  const items: Tree["items"] = [];

  function visit(ticket: Ticket, depth: number) {
    if (nodes.has(ticket.key)) return;
    nodes.set(ticket.key, ticket);
    items.push({ ticket, depth });
    for (const child of children.get(ticket.key) ?? []) {
      if (nodes.has(child.key)) continue;
      hierarchyEdges.push({ parent: ticket, child });
      visit(child, depth + 1);
    }
  }

  visit(root, 0);
  const resolve = (ref: string): Ticket | undefined => {
    const matches = tickets.filter((ticket) => matchesRef(ticket.key, ref));
    return matches.length === 1 ? matches[0] : undefined;
  };
  for (const parent of nodes.values()) {
    for (const dependency of parent.dependencies ?? []) {
      const resolved = resolve(dependency.key);
      const child = resolved && nodes.get(resolved.key);
      if (child) edges.push({
        child, parent,
        blocked: child.blocks?.some((block) => resolve(block.key)?.key === parent.key) ?? false,
      });
    }
  }
  for (const child of nodes.values()) {
    for (const block of child.blocks ?? []) {
      const resolved = resolve(block.key);
      const parent = resolved && nodes.get(resolved.key);
      if (parent && !parent.dependencies?.some((dependency) => resolve(dependency.key)?.key === child.key)) {
        edges.push({ child, parent, blocked: true });
      }
    }
  }
  return { nodes: [...nodes.values()], edges, hierarchyEdges, items };
}

function statusFor(ticket: Ticket, statuses: Statuses): Statuses[string] | undefined {
  return ticket.status !== null && Object.hasOwn(statuses, ticket.status) ? statuses[ticket.status] : undefined;
}

function iconFor(ticket: Ticket, statuses: Statuses): string {
  return statusFor(ticket, statuses)?.icon ?? "❔";
}

function relativeLink(ticket: Ticket, root: Ticket): string {
  const output = root.path.replace(/\.tt\.md$/, ".tree.md");
  return relative(dirname(output), ticket.path).replaceAll("\\", "/");
}

function renderNodes(nodes: Ticket[], ids: Map<string, string>, root: Ticket, statuses: Statuses): string[] {
  return nodes.flatMap((ticket) => {
    const id = ids.get(ticket.key)!;
    const label = (ticket.title ?? ticket.key).replaceAll('"', "&quot;");
    return [
      `${id}("${label}<br/>${iconFor(ticket, statuses)}")`,
      `click ${id} "${relativeLink(ticket, root)}"`,
    ];
  });
}

function renderEdges(edges: Edge[], ids: Map<string, string>): string[] {
  return edges.map(({ child, parent, blocked }) =>
    `${ids.get(child.key)!} ${blocked ? "-->" : "-.->"} ${ids.get(parent.key)!}`);
}

function renderClasses(nodes: Ticket[], ids: Map<string, string>, statuses: Statuses): string[] {
  const classes = new Map<string, string[]>();
  for (const ticket of nodes) {
    for (const cls of statusFor(ticket, statuses)?.["mmd-class"] ?? []) {
      const group = classes.get(cls) ?? [];
      group.push(ids.get(ticket.key)!);
      classes.set(cls, group);
    }
  }

  const attention = new Set(["attention", "escalation", "confirmed"]);
  const assignments = [...classes].sort(([a], [b]) => Number(attention.has(a)) - Number(attention.has(b)));
  return [
    ...assignments.map(([cls, members]) => `class ${members.join(",")} ${cls}`),
    ...classDefs.map((definition) => `classDef ${definition}`),
  ];
}

function renderList(items: Tree["items"], root: Ticket, statuses: Statuses): string[] {
  return items.map(({ ticket, depth }) =>
    `${"  ".repeat(depth)}- ${iconFor(ticket, statuses)} [${ticket.title ?? ticket.key}](${relativeLink(ticket, root)})`);
}

export function renderTree(root: Ticket, all: Ticket[], statuses: Statuses, indexNames: string[] = []): string {
  const tree = walkTree(root, all, indexNames);
  const ids = nodeIds(tree.nodes);
  const graph = [
    "---", "config:", "  layout: elk", "---", "flowchart RL",
    ...renderNodes(tree.nodes, ids, root, statuses),
    ...tree.hierarchyEdges.map(({ parent, child }) => `${ids.get(parent.key)!} --- ${ids.get(child.key)!}`),
    ...renderEdges(tree.edges, ids),
    ...renderClasses(tree.nodes, ids, statuses),
  ];
  const list = renderList(tree.items, root, statuses);
  return `# ${root.title ?? root.key}\n\n\`\`\`mermaid\n${graph.join("\n")}\n\`\`\`\n\n${list.join("\n")}\n`;
}
