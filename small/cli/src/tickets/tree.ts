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
 * Selects the tree from `root`: its hierarchy descendants, plus tickets outside them that one of them needs, as leaves.
 * Each ticket appears once: at its folder place, or under the first ticket in depth-first order that needs it.
 */
export function selectTree(root: Ticket, tickets: Ticket[], index: string[], options: TreeOptions): TreeNode {
  return fold(walk(root, tickets, index), options);
}

function walk(root: Ticket, tickets: Ticket[], index: string[]): TreeNode {
  const byKey = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const { parents } = hierarchy(tickets, index);
  const children = Map.groupBy(tickets.filter(({ key }) => parents.has(key)), ({ key }) => parents.get(key)!);
  const inFolders = new Set<string>();
  (function claim(ticket: Ticket) {
    inFolders.add(ticket.key);
    for (const child of children.get(ticket.key) ?? []) claim(child);
  })(root);

  // Needed tickets outside the folders are leaves: their own trees belong to their own roots.
  const shown = new Set(inFolders);
  function visit(ticket: Ticket, via: TreeNode["via"]): TreeNode {
    const node: TreeNode = { ticket, via, children: [] };
    if (via === "needs") return node;
    for (const child of children.get(ticket.key) ?? []) node.children.push(visit(child, "hierarchy"));
    for (const { key } of ticket.needs ?? []) {
      const needed = byKey.get(key);
      if (needed && !shown.has(key)) {
        shown.add(key);
        node.children.push(visit(needed, "needs"));
      }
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
