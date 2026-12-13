import { posix } from "node:path";
import type { Ticket } from "@small-harness/tiny-ticket/core";
import type { TreeNode } from "./tree.ts";

/** Status styling from tiny-ticket's configuration: a list icon and Mermaid classes per status. */
export type Statuses = Record<string, { "mmd-class": string[]; icon: string }>;
type IdEntry = { key: string; parts: string[]; length: number };
type Edge = { needed: Ticket; needing: Ticket };
/** What the markdown adds to the tree: which tickets show as folded, and the link to a ticket's own tree file. */
export type Marks = { folded: (ticket: Ticket) => boolean; link: (ticket: Ticket) => string | undefined };
type Item = { ticket: Ticket; depth: number };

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

/** The tree's tickets in depth-first order, its folder lines, and the needs between its tickets. */
function flatten(tree: TreeNode): { nodes: Ticket[]; items: Item[]; lines: { parent: Ticket; child: Ticket }[]; edges: Edge[] } {
  const items: Item[] = [];
  const lines: { parent: Ticket; child: Ticket }[] = [];
  (function visit(node: TreeNode, depth: number) {
    items.push({ ticket: node.ticket, depth });
    for (const child of node.children) {
      if (child.via === "hierarchy") lines.push({ parent: node.ticket, child: child.ticket });
      visit(child, depth + 1);
    }
  })(tree, 0);
  const shown = new Map(items.map(({ ticket }) => [ticket.key, ticket]));
  const edges = items.flatMap(({ ticket: needing }) => (needing.needs ?? []).flatMap(({ key }) => {
    const needed = shown.get(key);
    return needed ? [{ needed, needing }] : [];
  }));
  return { nodes: [...shown.values()], items, lines, edges };
}

function statusFor(ticket: Ticket, statuses: Statuses): Statuses[string] | undefined {
  return ticket.status !== null && Object.hasOwn(statuses, ticket.status) ? statuses[ticket.status] : undefined;
}

function iconFor(ticket: Ticket, statuses: Statuses): string {
  return statusFor(ticket, statuses)?.icon ?? "❔";
}

function relativeLink(ticket: Ticket, root: Ticket): string {
  return posix.relative(posix.dirname(root.path), ticket.path);
}

const folder = (ticket: Ticket, folded: Marks["folded"]) => folded(ticket) ? "📁 " : "";

function renderNodes(nodes: Ticket[], ids: Map<string, string>, root: Ticket, statuses: Statuses, folded: Marks["folded"]): string[] {
  return nodes.flatMap((ticket) => {
    const id = ids.get(ticket.key)!;
    const label = folder(ticket, folded) + (ticket.title ?? ticket.key).replaceAll('"', "&quot;");
    return [
      `${id}("${label}<br/>${iconFor(ticket, statuses)}")`,
      `click ${id} "${relativeLink(ticket, root)}"`,
    ];
  });
}

function renderEdges(edges: Edge[], ids: Map<string, string>): string[] {
  return edges.map(({ needed, needing }) =>
    `${ids.get(needed.key)!} --> ${ids.get(needing.key)!}`);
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

function renderList(items: Item[], root: Ticket, statuses: Statuses, { folded, link }: Marks): string[] {
  return items.map(({ ticket, depth }) => {
    const href = link(ticket);
    return `${"  ".repeat(depth)}- ${iconFor(ticket, statuses)} ${folder(ticket, folded)}[${ticket.title ?? ticket.key}](${relativeLink(ticket, root)})${href ? ` [tree](${href})` : ""}`;
  });
}

/**
 * Renders the tree as markdown: a heading, a Mermaid flowchart, and a linked nested list with status icons.
 * Undirected lines follow the tree's folder edges; arrows point from a needed ticket to the ticket that needs it,
 * when both are in the tree. Links are relative to the root ticket's folder.
 * `marks` add a folder icon to folded tickets and a `[tree](...)` link to list entries that have their own tree file.
 */
export function renderMermaid(tree: TreeNode, statuses: Statuses, marks: Marks = { folded: () => false, link: () => undefined }): string {
  const root = tree.ticket;
  const { nodes, items, lines, edges } = flatten(tree);
  const ids = nodeIds(nodes);
  const graph = [
    "---", "config:", "  layout: elk", "---", "flowchart RL",
    ...renderNodes(nodes, ids, root, statuses, marks.folded),
    ...lines.map(({ parent, child }) => `${ids.get(parent.key)!} --- ${ids.get(child.key)!}`),
    ...renderEdges(edges, ids),
    ...renderClasses(nodes, ids, statuses),
  ];
  const list = renderList(items, root, statuses, marks);
  return `# ${root.title ?? root.key}\n\n\`\`\`mermaid\n${graph.join("\n")}\n\`\`\`\n\n${list.join("\n")}\n`;
}
