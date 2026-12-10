import { posix } from "node:path";
import type { Ticket } from "./index.ts";

export function hierarchy(tickets: Ticket[], indexNames: string[]): {
  parents: Map<string, string>;
  conflicts: { folder: string; candidates: Ticket[] }[];
} {
  const byKey = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const names = [...new Set(["index", ...indexNames])];
  const folders = new Set<string>();
  for (const ticket of tickets) {
    let folder = posix.dirname(ticket.key);
    while (true) {
      folders.add(folder);
      if (folder === ".") break;
      folder = posix.dirname(folder);
    }
  }
  const indexes = new Map<string, Ticket>();
  const conflicts: { folder: string; candidates: Ticket[] }[] = [];
  for (const folder of folders) {
    const beside = folder === "." ? undefined : byKey.get(`${folder}.tt`);
    const inside = names.flatMap((name) => {
      const ticket = byKey.get(folder === "." ? `${name}.tt` : `${folder}/${name}.tt`);
      return ticket ? [ticket] : [];
    });
    const candidates = [...(beside ? [beside] : []), ...inside];
    if (candidates[0]) indexes.set(folder, candidates[0]);
    if (candidates.length > 1) conflicts.push({ folder, candidates });
  }
  const parents = new Map<string, string>();
  for (const ticket of tickets) {
    let folder = posix.dirname(ticket.key);
    while (true) {
      const parent = indexes.get(folder);
      if (parent && parent.key !== ticket.key) {
        parents.set(ticket.key, parent.key);
        break;
      }
      if (folder === ".") break;
      folder = posix.dirname(folder);
    }
  }
  return { parents, conflicts };
}
