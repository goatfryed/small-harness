import { expect, test } from "bun:test";
import { callTool, read, toolError, workspace } from "./harness.ts";
import Ajv2020 from "ajv/dist/2020.js";

const config = 'paths: ["docs/**"]\nstatuses:\n  ready: { mmd-class: [], icon: "" }\n';

test("create and update replace blocker lists and query resolves blocker statuses", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": config,
    "docs/blocker.tt.md": "---\ntype: change\nstatus: ready\n---\n# Blocker\n",
    "docs/missing-status.tt.md": "---\ntype: change\n---\n# Blocker\n",
  });
  const created = await callTool("create", {
    key: "docs/target", type: "change", status: "ready", body: "# Target\n",
    blockedBy: ["[[docs/blocker.tt]]", "[[docs/missing-status.tt]]", "[[docs/not-found.tt]]"],
  }, { cwd });
  expect(created.blockedBy).toEqual([
    { key: "docs/blocker.tt", status: "ready" },
    { key: "docs/missing-status.tt", status: null },
    { key: "docs/not-found.tt", status: null },
  ]);
  const selected = await callTool("query", { ticket: ["target"] }, { cwd });
  expect(selected.tickets[0].blockedBy).toEqual(created.blockedBy);
  const changed = await callTool("update", { ticket: "target", blockedBy: ["[[docs/blocker.tt]]"] }, { cwd });
  expect(changed.blockedBy).toEqual([{ key: "docs/blocker.tt", status: "ready" }]);
  const text = await read(cwd, "docs/target.tt.md");
  expect(text).toContain("# Target\n");
  expect((await callTool("update", { ticket: "target", blockedBy: [] }, { cwd })).blockedBy).toEqual([]);
});

test("invalid blockers do not write and list updates preserve unrelated content", async () => {
  const original = '---\ntype: change\nstatus: ready\nblocked-by:\n  - "[[docs/old.tt]]"\nother: value # keep\n---\n# Body\n';
  const cwd = await workspace({ ".tiny-ticket.yaml": config, "docs/target.tt.md": original });
  for (const blockedBy of [null, ["docs/old.tt"], ["[[../bad.tt]]"], [123]]) {
    await toolError(callTool("update", { ticket: "target", blockedBy }, { cwd }));
    expect(await read(cwd, "docs/target.tt.md")).toBe(original);
  }
  await callTool("update", { ticket: "target", blockedBy: [] }, { cwd });
  const changed = await read(cwd, "docs/target.tt.md");
  expect(changed).toContain("other: value # keep\n---\n# Body\n");
  expect((await callTool("query", { ticket: ["target"] }, { cwd })).tickets[0].blockedBy).toEqual([]);
});

test("blocker input and ticket schemas agree on strict link syntax", async () => {
  const dir = new URL("../../spec/schemas/", import.meta.url);
  const ajv = new Ajv2020({ strict: false });
  const ticketSchema = await Bun.file(new URL("ticket.schema.json", dir)).json();
  const create = await Bun.file(new URL("tools/create.json", dir)).json();
  const update = await Bun.file(new URL("tools/update.json", dir)).json();
  const checks = [
    { validate: ajv.compile(ticketSchema), input: (link: string) => ({ type: "change", status: "ready", "blocked-by": [link] }) },
    { validate: ajv.compile(create.inputSchema), input: (link: string) => ({ key: "a", type: "change", status: "ready", body: "", blockedBy: [link] }) },
    { validate: ajv.compile(update.inputSchema), input: (link: string) => ({ ticket: "a", blockedBy: [link] }) },
  ];
  for (const { validate, input } of checks) {
    expect(validate(input("[[docs/a.tt]]"))).toBe(true);
    for (const bad of ["[[../bad.tt]]", "[[docs/../bad.tt]]", "[[/bad.tt]]", "[[docs/*.tt]]"]) {
      expect(validate(input(bad))).toBe(false);
    }
  }
});
