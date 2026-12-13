import { hierarchy, type Ticket } from "@small-harness/tiny-ticket/core";

/** A ticket in the tree; `via` says whether its parent holds it in its folder or needs it. */
export type TreeNode = { ticket: Ticket; via: "root" | "hierarchy" | "needs"; children: TreeNode[] };

export type TreeOptions = {
  /** Ticket types whose levels `peekDepth` counts. */
  fold: string[];
  /** Fold-type levels, starting at the root, that show all tickets; `-1` is unlimited. */
  peekDepth: number;
};

/**
 * Selects the tree from `root`: its hierarchy descendants, plus tickets outside them that a shown ticket needs.
 * Each ticket appears once, at its first place in depth-first order.
 */
export function selectTree(root: Ticket, tickets: Ticket[], index: string[], options: TreeOptions): TreeNode {
  return fold(walk(root, tickets, index), options);
}

function walk(root: Ticket, tickets: Ticket[], index: string[]): TreeNode {
  const byKey = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const children = new Map<string, Ticket[]>();
  for (const [child, parent] of hierarchy(tickets, index).parents) {
    children.set(parent, [...children.get(parent) ?? [], byKey.get(child)!]);
  }
  const inFolders = new Set<string>();
  (function claim(ticket: Ticket) {
    inFolders.add(ticket.key);
    for (const child of children.get(ticket.key) ?? []) claim(child);
  })(root);

  const visited = new Set<string>();
  function visit(ticket: Ticket, via: TreeNode["via"]): TreeNode {
    visited.add(ticket.key);
    const node: TreeNode = { ticket, via, children: [] };
    for (const child of children.get(ticket.key) ?? []) {
      if (!visited.has(child.key)) node.children.push(visit(child, "hierarchy"));
    }
    for (const { key } of ticket.needs ?? []) {
      const needed = byKey.get(key);
      if (needed && !inFolders.has(key) && !visited.has(key)) node.children.push(visit(needed, "needs"));
    }
    return node;
  }
  return visit(root, "root");
}

function fold(root: TreeNode, { fold, peekDepth }: TreeOptions): TreeNode {
  const isFold = (node: TreeNode) => node.ticket.type !== null && fold.includes(node.ticket.type);
  // `level` counts fold-type tickets from the root down to the node's parent.
  // Below a fold-type ticket beyond the peek depth (`closed`), only fold-type tickets are kept.
  function select(node: TreeNode, level: number, closed: boolean): TreeNode[] {
    const own = level + (isFold(node) ? 1 : 0);
    if (closed && !isFold(node)) return node.children.flatMap((child) => select(child, own, true));
    const beyond = isFold(node) && peekDepth !== -1 && own > peekDepth;
    return [{ ...node, children: node.children.flatMap((child) => select(child, own, closed || beyond)) }];
  }
  return select(root, 0, false)[0]!;
}
