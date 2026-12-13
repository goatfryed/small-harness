#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { loadTickets } from "@small-harness/tiny-ticket/core";
import { renderPlain } from "./tickets/plain.ts";
import { selectTree } from "./tickets/tree.ts";

const usage = `Usage: smh tickets graph <root> [--fold=<type>[,<type>...]]... [--peek-depth=<n>]

Print the root's folder tree, including needed tickets outside it as leaves.
--fold selects ticket types (repeatable or comma-separated).
--peek-depth counts fold-type levels from the root (default 2).
Beyond that depth, only fold-type descendants of a folded ticket are shown.
0 folds the root; -1 is unlimited and must be written as --peek-depth=-1.`;

async function ticketsGraph(args: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      fold: { type: "string", multiple: true, default: [] },
      "peek-depth": { type: "string", default: "2" },
    },
  });
  if (positionals.length !== 1 || !/^(-1|\d+)$/.test(values["peek-depth"])) throw new Error(usage);
  const peekDepth = Number(values["peek-depth"]);
  const fold = values.fold.flatMap((value) => value.split(",")).map((type) => type.trim()).filter(Boolean);
  const { root, tickets, index } = await loadTickets(positionals[0]!, { cwd: process.cwd() });
  return renderPlain(selectTree(root, tickets, index, { fold, peekDepth }), index);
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
