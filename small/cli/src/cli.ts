#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { loadTickets } from "@small-harness/tiny-ticket/core";
import { renderPlain } from "./tickets/plain.ts";
import { selectTree } from "./tickets/tree.ts";

const usage = `Usage: smh tickets graph <root> [--depth=<n>] [--fold=<type>[,<type>...]]...

Print the root's folder tree, including needed tickets outside it as leaves.
--depth shows descendants at most <n> levels below the root (default 2).
-1 is unlimited and must be written as --depth=-1.
--fold selects ticket types (repeatable or comma-separated).
Other types behind a fold-type ticket are hidden at any depth; the root is never folded.`;

async function ticketsGraph(args: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      fold: { type: "string", multiple: true, default: [] },
      depth: { type: "string", default: "2" },
    },
  });
  if (positionals.length !== 1 || !/^(-1|\d+)$/.test(values.depth)) throw new Error(usage);
  const depth = Number(values.depth);
  const fold = values.fold.flatMap((value) => value.split(",")).map((type) => type.trim()).filter(Boolean);
  const { root, tickets, index } = await loadTickets(positionals[0]!, { cwd: process.cwd() });
  return renderPlain(selectTree(root, tickets, index, { fold, depth }), index);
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
