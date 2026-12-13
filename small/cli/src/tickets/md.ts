import { posix } from "node:path";
import type { Ticket } from "@small-harness/tiny-ticket/core";
import { renderMermaid, type Statuses } from "./mermaid.ts";
import { selectTree, type TreeNode, type TreeOptions } from "./tree.ts";

/** The file holding a ticket's tree, next to the ticket: `objective.tt.md` → `objective.tree.md`. */
const treePath = (ticket: Ticket) => ticket.path.replace(/\.tt\.md$/, ".tree.md");

/**
 * Renders one Markdown file per selected tree, by path relative to the configuration.
 * Each tree is selected as if its ticket were the root. Fold-type tickets below a tree's root show with a folder icon,
 * and link to their own file when that tree is selected too.
 */
export function renderTreeFiles(
  roots: Ticket[], tickets: Ticket[], index: string[], options: TreeOptions, statuses: Statuses,
): Map<string, string> {
  const own = new Set(roots.map(({ key }) => key));
  const isFold = ({ type }: Ticket) => type !== null && options.fold.includes(type);
  return new Map(roots.map((owner) => {
    const tree = selectTree(owner, tickets, index, options);
    const from = posix.dirname(treePath(owner));
    const folded = new Set<string>();
    (function visit({ ticket, children }: TreeNode, level: number) {
      if (level > 0 && isFold(ticket)) folded.add(ticket.key);
      for (const child of children) visit(child, level + 1);
    })(tree, 0);
    const link = (ticket: Ticket) => {
      if (ticket.key === owner.key || !own.has(ticket.key)) return undefined;
      const href = posix.relative(from, treePath(ticket));
      return href.startsWith("../") ? href : `./${href}`;
    };
    return [treePath(owner), renderMermaid(tree, statuses, { folded, link })];
  }));
}
