import { expect, test } from "bun:test";
import { callTool, read, toolError, workspace } from "./harness.ts";
import Ajv2020 from "ajv/dist/2020.js";

const config = 'paths: ["docs/**"]\nstatuses:\n  ready: { mmd-class: [], icon: "" }\n';

test("create and update replace needs lists and query resolves the statuses of needed tickets", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": config,
    "docs/needed.tt.md": "---\ntype: change\nstatus: ready\n---\n# Needed\n",
    "docs/missing-status.tt.md": "---\ntype: change\n---\n# Needed\n",
  });
  const created = await callTool("create", {
    key: "docs/target", type: "change", status: "ready", body: "# Target\n",
    needs: ["[[docs/needed.tt]]", "[[docs/missing-status.tt]]", "[[docs/not-found.tt]]"],
  }, { cwd });
  expect(created.needs).toEqual([
    { key: "docs/needed.tt", status: "ready" },
    { key: "docs/missing-status.tt", status: null },
    { key: "docs/not-found.tt", status: null },
  ]);
  const selected = await callTool("query", { ticket: ["target"] }, { cwd });
  expect(selected.tickets[0].needs).toEqual(created.needs);
  const changed = await callTool("update", { ticket: "target", needs: ["[[docs/needed.tt]]"] }, { cwd });
  expect(changed.needs).toEqual([{ key: "docs/needed.tt", status: "ready" }]);
  const text = await read(cwd, "docs/target.tt.md");
  expect(text).toContain("# Target\n");
  expect((await callTool("update", { ticket: "target", needs: [] }, { cwd })).needs).toEqual([]);
});

test("invalid needs do not write and list updates preserve unrelated content", async () => {
  const original = '---\ntype: change\nstatus: ready\nneeds:\n  - "[[docs/old.tt]]"\nother: value # keep\n---\n# Body\n';
  const cwd = await workspace({ ".tiny-ticket.yaml": config, "docs/target.tt.md": original });
  for (const needs of [null, ["docs/old.tt"], ["[[../bad.tt]]"], [123]]) {
    await toolError(callTool("update", { ticket: "target", needs }, { cwd }));
    expect(await read(cwd, "docs/target.tt.md")).toBe(original);
  }
  await callTool("update", { ticket: "target", needs: [] }, { cwd });
  const changed = await read(cwd, "docs/target.tt.md");
  expect(changed).toContain("other: value # keep\n---\n# Body\n");
  expect((await callTool("query", { ticket: ["target"] }, { cwd })).tickets[0].needs).toEqual([]);
});

test("needs input and ticket schemas agree on strict link syntax", async () => {
  const dir = new URL("../../spec/schemas/", import.meta.url);
  const ajv = new Ajv2020({ strict: false });
  const ticketSchema = await Bun.file(new URL("ticket.schema.json", dir)).json();
  const create = await Bun.file(new URL("tools/create.json", dir)).json();
  const update = await Bun.file(new URL("tools/update.json", dir)).json();
  const checks = [
    { validate: ajv.compile(ticketSchema), input: (link: string) => ({ type: "change", status: "ready", needs: [link] }) },
    { validate: ajv.compile(create.inputSchema), input: (link: string) => ({ key: "a", type: "change", status: "ready", body: "", needs: [link] }) },
    { validate: ajv.compile(update.inputSchema), input: (link: string) => ({ ticket: "a", needs: [link] }) },
  ];
  for (const { validate, input } of checks) {
    expect(validate(input("[[docs/a.tt]]"))).toBe(true);
    for (const bad of ["[[../bad.tt]]", "[[docs/../bad.tt]]", "[[/bad.tt]]", "[[docs/*.tt]]"]) {
      expect(validate(input(bad))).toBe(false);
    }
  }
});
