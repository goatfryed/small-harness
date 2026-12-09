import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { parseWorkflow } from "../core/index.ts";
import { renderMarkdown } from "./render.ts";
import { validate } from "./validate.ts";

/** Reads an example through the package's own `./examples/*` export, as a consumer would. */
function example(path: string): Promise<string> {
  return Bun.file(fileURLToPath(import.meta.resolve(`@small-harness/tiny-flows-opencode/examples/${path}`))).text();
}

describe.each(["greeting", "dicey-dungeon"])("example %s", (name) => {
  test("renders to its checked-in workflow.md", async () => {
    const source = await example(`${name}/workflow.yaml`);

    expect(renderMarkdown(parseWorkflow(source), source)).toBe(await example(`${name}/workflow.md`));
  });

  test("validates", async () => {
    expect(validate(await example(`${name}/workflow.yaml`))).toEqual([]);
  });
});
