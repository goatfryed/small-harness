import { hierarchy, type Ticket } from "@small-harness/tiny-ticket/core";

/** A ticket in the tree; `via` says whether its parent holds it in its folder or needs it. */
export type TreeNode = { ticket: Ticket; via: "root" | "hierarchy" | "needs"; children: TreeNode[] };

export type TreeOptions = {
  /** Ticket types that hide other types behind them; never applied to the root. */
  fold: string[];
  /** Deepest descendant level shown, counted from the root; `-1` is unlimited. */
  depth: number;
  /** Levels of other types shown behind a fold-type ticket; `-1` is unlimited. */
  peek: number;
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

function fold(root: TreeNode, { fold, depth, peek }: TreeOptions): TreeNode {
  const isFold = (node: TreeNode) => node.ticket.type !== null && fold.includes(node.ticket.type);
  // `level` is the node's distance from the root.
  // `room` is how many levels of other types the nearest non-root fold-type ticket above still allows:
  // `null` when there is none, `-1` when unlimited. Fold-type tickets stay, lifted past hidden ones.
  function select(node: TreeNode, level: number, room: number | null): TreeNode[] {
    if (depth !== -1 && level > depth) return [];
    const nextRoom = level > 0 && isFold(node) ? peek : room === null || room === -1 ? room : Math.max(room - 1, 0);
    const children = node.children.flatMap((child) => select(child, level + 1, nextRoom));
    if (room === 0 && !isFold(node)) return children;
    return [{ ...node, children }];
  }
  return select(root, 0, null)[0]!;
}

/**
 * Selects the roots to print: `root`, then the fold-type tickets under it, breadth first, down to `recurseDepth` levels of
 * fold-type tickets (`-1` unlimited). Each ticket is listed once, at its shallowest level; without `fold` only `root`.
 */
export function recurseRoots(root: Ticket, tickets: Ticket[], index: string[], fold: string[], recurseDepth: number): Ticket[] {
  const seen = new Set([root.key]);
  const roots = [root];
  for (let level = 0, row = [root]; row.length && level !== recurseDepth; level++) {
    const next: Ticket[] = [];
    for (const ticket of row) {
      // The tree ignores depth, so every fold-type ticket under `ticket` shows; the topmost ones are its next level.
      (function collect({ children }: TreeNode) {
        for (const child of children) {
          if (child.ticket.type === null || !fold.includes(child.ticket.type)) collect(child);
          else if (!seen.has(child.ticket.key)) {
            seen.add(child.ticket.key);
            next.push(child.ticket);
          }
        }
      })(selectTree(ticket, tickets, index, { fold, depth: -1, peek: 0 }));
    }
    roots.push(...next);
    row = next;
  }
  return roots;
}
