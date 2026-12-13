#!/usr/bin/env bun
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadTickets } from "@small-harness/tiny-ticket/core";
import { renderTreeFiles } from "./tickets/md.ts";
import { renderPlain } from "./tickets/plain.ts";
import { recurseRoots, selectTree } from "./tickets/tree.ts";

const usage = `Usage: smh tickets graph <root> [--depth=<n>] [--peek-depth=<n>] [--recurse-depth=<n>] [--output=plain|md] [--fold=<type>[,<type>...]]...

Print the root's folder tree, including needed tickets outside it as leaves.
--depth shows descendants at most <n> levels below the root (default 2).
-1 is unlimited and must be written as --depth=-1.
--peek-depth shows <n> levels of other types behind a fold-type ticket (default 0, -1 unlimited, written with =).
--depth still caps the whole tree.
--recurse-depth prints, after the root tree, the tree of each fold-type ticket under it, as if it were the root,
for <n> levels of fold-type tickets (default -1 unlimited, 0 only the root tree, written with =).
Without --fold only the root tree prints; a ticket prints once, at its shallowest level.
--output=plain (default) prints the trees to stdout; --output=md instead writes each tree as {ticket}.tree.md next to its ticket
and prints the written paths.
A file that cannot be written fails alone: the others are still written, each error goes to stderr, and the exit code is non-zero.
A file holds the Mermaid graph and the ticket list; with --fold there is one file per selected tree,
linked from the tickets that have one, and fold-type tickets below a tree's root show a folder icon.
Without --fold, --output=md writes one file for the whole tree.
--fold selects ticket types (repeatable or comma-separated).
Other types behind a fold-type ticket are hidden at any depth; the root is never folded.`;

async function ticketsGraph(args: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      fold: { type: "string", multiple: true, default: [] },
      depth: { type: "string", default: "2" },
      "peek-depth": { type: "string", default: "0" },
      "recurse-depth": { type: "string", default: "-1" },
      output: { type: "string", default: "plain" },
    },
  });
  const peekDepth = values["peek-depth"];
  const recurseDepth = values["recurse-depth"];
  const output = values.output;
  if (positionals.length !== 1 || (output !== "plain" && output !== "md") || ![values.depth, peekDepth, recurseDepth].every((n) => /^(-1|\d+)$/.test(n))) throw new Error(usage);
  const depth = Number(values.depth);
  const fold = values.fold.flatMap((value) => value.split(",")).map((type) => type.trim()).filter(Boolean);
  const { root, tickets, index, statuses } = await loadTickets(positionals[0]!, { cwd: process.cwd() });
  const options = { fold, depth, peek: Number(peekDepth) };
  const roots = recurseRoots(root, tickets, index, fold, Number(recurseDepth));
  if (output === "plain") return roots.map((ticket) => renderPlain(selectTree(ticket, tickets, index, options), index)).join("");
  const files = renderTreeFiles(roots, tickets, index, options, statuses);
  const entries = [...files.keys()];
  const results = await Promise.allSettled([...files].map(([path, content]) => writeFile(join(process.cwd(), path), content)));
  results.forEach((result, i) => {
    if (result.status === "fulfilled") return;
    console.error(`${entries[i]}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    process.exitCode = 1;
  });
  return entries.filter((_, i) => results[i]!.status === "fulfilled").map((path) => path + "\n").join("");
}

const [group, command, ...args] = process.argv.slice(2);
try {
  if (group !== "tickets" || command !== "graph") throw new Error(usage);
  if (args.length === 1 && args[0] === "--help") process.stdout.write(usage + "\n");
  else process.stdout.write(await ticketsGraph(args));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
