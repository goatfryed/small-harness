import { posix } from "node:path";
import type { TreeNode } from "./tree.ts";

/** Renders the tree as indented console text: one ticket per line with its type and status. */
export function renderPlain(root: TreeNode, index: string[]): string {
  const lines: string[] = [];
  (function line(node: TreeNode, depth: number) {
    const { ticket } = node;
    lines.push(`${"  ".repeat(depth)}${name(node, index)} [${ticket.type ?? "-"}, ${ticket.status ?? "-"}]`);
    for (const child of node.children) line(child, depth + 1);
  })(root, 0);
  return lines.join("\n") + "\n";
}

/** Folder tickets show by name, and index tickets by their folder; needed tickets outside the folders show by key. */
export function name({ ticket, via }: TreeNode, index: string[]): string {
  const key = ticket.key.slice(0, -".tt".length);
  if (via === "needs") return key;
  const base = posix.basename(key);
  return (base === "index" || index.includes(base)) && key.includes("/") ? posix.basename(posix.dirname(key)) : base;
}
