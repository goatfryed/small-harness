import { posix } from "node:path";
import type { Ticket } from "@small-harness/tiny-ticket/core";
import { renderMarkdown } from "./markdown.ts";
import { selectTree, type TreeNode, type TreeOptions } from "./tree.ts";

export type RecurseOptions = TreeOptions & {
  /** Fold-type levels below the root whose tickets get their own tree file; `-1` is unlimited. */
  recurseDepth: number;
};

/** The file holding a ticket's tree, next to the ticket: `objective.tt.md` → `objective.tree.md`. */
export const treePath = (ticket: Ticket) => ticket.path.replace(/\.tt\.md$/, ".tree.md");

/**
 * Renders the root's markdown tree and, for each fold-type ticket within the recurse depth, its own tree file.
 * In markdown, fold-type tickets below a tree's root show only their fold-type descendants: the peek depth is capped at 1.
 */
export function recurseTrees(root: Ticket, tickets: Ticket[], index: string[], options: RecurseOptions): {
  root: string;
  /** Nested tree files by path, relative to the configuration. */
  files: Map<string, string>;
} {
  const { fold, peekDepth, recurseDepth } = options;
  const isFold = (ticket: Ticket) => ticket.type !== null && fold.includes(ticket.type);
  const select = (ticket: Ticket) => selectTree(ticket, tickets, index, { fold, peekDepth: peekDepth === 0 ? 0 : 1 });

  // Breadth first, so each ticket gets its tree at its shallowest level.
  const trees = new Map<string, TreeNode>([[root.key, select(root)]]);
  const nested = new Map<string, Ticket>();
  let level = [root];
  for (let remaining = recurseDepth; level.length && remaining !== 0; remaining--) {
    level = level.flatMap((ticket) => nearestFolds(trees.get(ticket.key)!).filter((next) => {
      if (next.key === root.key || nested.has(next.key)) return false;
      nested.set(next.key, next);
      trees.set(next.key, select(next));
      return true;
    }));
  }

  function render(owner: Ticket): string {
    const from = posix.dirname(treePath(owner));
    return renderMarkdown(trees.get(owner.key)!, index, fold, (ticket) => {
      if (ticket.key === owner.key || !nested.has(ticket.key)) return undefined;
      const href = posix.relative(from, treePath(ticket));
      return href.startsWith("../") ? href : `./${href}`;
    });
  }
  return {
    root: render(root),
    files: new Map([...nested.values()].map((ticket) => [treePath(ticket), render(ticket)])),
  };

  /** Fold-type tickets below the tree's root, without passing another fold-type ticket. */
  function nearestFolds(tree: TreeNode): Ticket[] {
    return tree.children.flatMap((child) => isFold(child.ticket) ? [child.ticket] : nearestFolds(child));
  }
}
