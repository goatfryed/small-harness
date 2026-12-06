#!/usr/bin/env bun
import { dirname, join } from "node:path";
import { defineCommand, runMain, showUsage, type ArgsDef, type CommandDef, type ParsedArgs } from "citty";
import { duplicateCollaborators, parseWorkflow } from "../core/index.ts";
import { renderMarkdown } from "./render.ts";
import { validate } from "./validate.ts";

const files = {
  files: {
    type: "positional",
    description: "workflow.yaml files",
    valueHint: "workflow.yaml...",
    required: true,
  },
} as const satisfies ArgsDef;

const validateCommand = defineCommand({
  meta: { name: "validate", description: "Check workflow.yaml files against the schema and whether they can be run." },
  args: files,
  async run({ args, cmd }) {
    if (!(await known(args, cmd))) return;
    let ok = true;
    for (const path of args._) {
      const problems = await attempt(path, async () => validate(await Bun.file(path).text()));
      if (problems === undefined) {
        ok = false;
      } else if (problems.length === 0) {
        console.log(`${path} is valid`);
      } else {
        ok = false;
        console.error(`${path}:`);
        for (const problem of problems) console.error(`  - ${problem}`);
      }
    }
    if (!ok) process.exitCode = 1;
  },
});

const exportCommand = defineCommand({
  meta: { name: "export", description: "Write a workflow.md next to each workflow.yaml." },
  args: {
    ...files,
    check: { type: "boolean", description: "Do not write; fail if a workflow.md is missing or out of date." },
  },
  async run({ args, cmd }) {
    if (!(await known(args, cmd))) return;
    let ok = true;
    for (const path of args._) {
      const target = join(dirname(path), "workflow.md");
      const done = await attempt(path, async () => {
        const source = await Bun.file(path).text();
        const workflow = parseWorkflow(source);
        const markdown = renderMarkdown(workflow, source);
        if (!args.check) {
          for (const duplicate of duplicateCollaborators(workflow)) console.warn(`${path}: warning: ${duplicate}`);
          await Bun.write(target, markdown);
          console.log(`${path} -> ${target}`);
          return true;
        }
        if ((await Bun.file(target).exists()) && (await Bun.file(target).text()) === markdown) {
          console.log(`${target} is up to date`);
          return true;
        }
        console.error(`${target} is out of date; run: agentflow export ${path}`);
        return false;
      });
      ok = ok && done === true;
    }
    if (!ok) process.exitCode = 1;
  },
});

await runMain(
  defineCommand({
    meta: { name: "agentflow", description: "Validate workflow.yaml files and export them to workflow.md." },
    subCommands: { validate: validateCommand, export: exportCommand },
  }),
);

/** citty accepts unknown flags silently; reject them with the command's usage, as a typo should not pass. */
async function known<T extends ArgsDef>(args: ParsedArgs<T>, cmd: CommandDef<T>): Promise<boolean> {
  const defined = Object.keys((cmd.args ?? {}) as ArgsDef);
  const unknown = Object.keys(args).filter((key) => key !== "_" && !defined.includes(key));
  if (unknown.length === 0) return true;
  console.error(`Unknown option: --${unknown[0]}\n`);
  await showUsage(cmd);
  process.exitCode = 2;
  return false;
}

/** Runs one file's work and reports any error for that file, so the remaining files are still processed. */
async function attempt<T>(path: string, work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    console.error(`${path}: ${(error as Error).message}`);
    return undefined;
  }
}
