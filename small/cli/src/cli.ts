#!/usr/bin/env bun
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadTickets } from "@small-harness/tiny-ticket/core";
import { renderMermaid } from "./tickets/mermaid.ts";
import { renderPlain } from "./tickets/plain.ts";
import { recurseTrees } from "./tickets/recurse.ts";
import { selectTree } from "./tickets/tree.ts";

const usage = "Usage: smh tickets tree <root> [--fold=<type>[,<type>...]]... [--peek-depth=<n>] [--recurse-depth=<n>] [--output=plain|mermaid]";

async function ticketsTree(args: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      fold: { type: "string", multiple: true, default: [] },
      "peek-depth": { type: "string", default: "1" },
      "recurse-depth": { type: "string", default: "0" },
      output: { type: "string", default: "plain" },
    },
  });
  const depth = /^(-1|\d+)$/;
  const { output } = values;
  if (positionals.length !== 1 || !depth.test(values["peek-depth"]) || !depth.test(values["recurse-depth"]) ||
      (output !== "plain" && output !== "mermaid")) {
    throw new Error(usage);
  }
  const peekDepth = Number(values["peek-depth"]);
  const recurseDepth = Number(values["recurse-depth"]);
  // Recursion writes markdown tree files; mermaid only prints.
  if (output === "mermaid" && recurseDepth !== 0) throw new Error(`--output=mermaid does not recurse\n${usage}`);
  const fold = values.fold.flatMap((value) => value.split(",")).map((type) => type.trim()).filter(Boolean);
  const cwd = process.cwd();
  const { root, tickets, index, statuses } = await loadTickets(positionals[0]!, { cwd });
  if (recurseDepth === 0) {
    const tree = selectTree(root, tickets, index, { fold, peekDepth });
    return output === "mermaid" ? renderMermaid(tree, statuses) : renderPlain(tree, index);
  }

  const trees = recurseTrees(root, tickets, index, { fold, peekDepth, recurseDepth });
  await Promise.all([...trees.files].map(([path, content]) => writeFile(join(cwd, path), content)));
  return trees.root;
}

const [group, command, ...args] = process.argv.slice(2);
try {
  if (group !== "tickets" || command !== "tree") throw new Error(usage);
  process.stdout.write(await ticketsTree(args));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
