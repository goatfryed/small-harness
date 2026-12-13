#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { loadTickets } from "@small-harness/tiny-ticket/core";
import { renderPlain } from "./tickets/plain.ts";
import { selectTree } from "./tickets/tree.ts";

const usage = "Usage: smh tickets tree <root> [--fold=<type>[,<type>...]]... [--peek-depth=<n>]";

async function ticketsTree(args: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      fold: { type: "string", multiple: true, default: [] },
      "peek-depth": { type: "string", default: "1" },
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
  if (group !== "tickets" || command !== "tree") throw new Error(usage);
  process.stdout.write(await ticketsTree(args));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
