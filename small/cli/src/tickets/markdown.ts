import type { Ticket } from "@small-harness/tiny-ticket/core";
import { name } from "./plain.ts";
import type { TreeNode } from "./tree.ts";

/**
 * Renders the tree as a nested markdown list, one ticket per line with its type and status.
 * Fold-type tickets below the root are marked 📁; `link` adds a link, such as to the ticket's own tree.
 */
export function renderMarkdown(
  root: TreeNode, index: string[], fold: string[], link: (ticket: Ticket) => string | undefined,
): string {
  const lines: string[] = [];
  (function line(node: TreeNode, depth: number) {
    const { ticket } = node;
    const folded = depth > 0 && ticket.type !== null && fold.includes(ticket.type) ? "📁 " : "";
    const href = link(ticket);
    lines.push(`${"  ".repeat(depth)}- ${folded}${name(node, index)} [${ticket.type ?? "-"}, ${ticket.status ?? "-"}]${href ? ` [tree](${href})` : ""}`);
    for (const child of node.children) line(child, depth + 1);
  })(root, 0);
  return lines.join("\n") + "\n";
}
