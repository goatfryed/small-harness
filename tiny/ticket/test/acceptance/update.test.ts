import { expect, test } from "bun:test";
import { callTool, outputErrors, read, toolError, workspace } from "./harness.ts";

const config = `paths: ["docs/**"]
statuses:
  ready: { mmd-class: [], icon: "" }
  "done: yes": { mmd-class: [], icon: "" }
`;

test("update resolves exact refs, preserves frontmatter and body, and returns a summary", async () => {
  const original = '---\r\ntype: change\r\nstatus: ready # keep\r\nunknown: "a: b"\r\n---\r\n# Title\r\nBody\r\n';
  const cwd = await workspace({
    ".tiny-ticket.yaml": config,
    "docs/task.tt.md": original,
    "docs/nested/task.tt.md": "---\ntype: change\nstatus: ready\n---\n# Other\n",
  });
  const result = await callTool("update", { ticket: "[[docs/task.tt]]", status: "done: yes" }, { cwd });
  expect(result).toMatchObject({ key: "docs/task.tt", title: "Title", status: "done: yes" });
  expect(await outputErrors("update", result)).toEqual([]);
  expect(await read(cwd, "docs/task.tt.md")).toBe(original.replace("status: ready", 'status: "done: yes"'));
  expect(await read(cwd, "docs/nested/task.tt.md")).toContain("status: ready");
  expect((await toolError(callTool("update", { ticket: "task", status: "ready" }, { cwd }))).message)
    .toContain("docs/nested/task.tt");
  await toolError(callTool("update", { ticket: "missing", status: "ready" }, { cwd }));
  await toolError(callTool("update", { ticket: "task", status: "bad" }, { cwd }));
  await toolError(callTool("update", { ticket: "docs/task", status: "ready", other: true }, { cwd }));
  expect(await read(cwd, "docs/task.tt.md")).toBe(original.replace("status: ready", 'status: "done: yes"'));
});

test("update handles absent and multiline status, and rejects broken YAML", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": config,
    "docs/absent.tt.md": "---\ntype: change\n# keep\n---\n# Body\n",
    "docs/block.tt.md": "---\ntype: change\nstatus: |\n  old\nother: value\n---\n# Body\n",
    "docs/broken.tt.md": "---\ntype: [\n---\n# Body\n",
  });
  await callTool("update", { ticket: "absent", status: "ready" }, { cwd });
  expect(await read(cwd, "docs/absent.tt.md")).toBe('---\ntype: change\n# keep\nstatus: "ready"\n---\n# Body\n');
  await callTool("update", { ticket: "block", status: "ready" }, { cwd });
  expect(await read(cwd, "docs/block.tt.md")).toBe('---\ntype: change\nstatus: "ready"\nother: value\n---\n# Body\n');
  await toolError(callTool("update", { ticket: "broken", status: "ready" }, { cwd }));
  expect(await read(cwd, "docs/broken.tt.md")).toBe("---\ntype: [\n---\n# Body\n");
});

test("update handles empty and flow frontmatter without touching body delimiters", async () => {
  const bodyOnly = "# Body\n---\nstatus: ready\n---\n";
  const cwd = await workspace({
    ".tiny-ticket.yaml": config,
    "docs/empty.tt.md": "---\n---\n# Body\n",
    "docs/flow.tt.md": "---\n{type: change,}\n---\n# Body\n",
    "docs/commented-flow.tt.md": "---\n{\n  type: change, # keep\n}\n---\n# Body\n",
    "docs/commented-block.tt.md": "---\ntype: change\nstatus: | # keep\n  old\n---\n# Body\n",
    "docs/anchor.tt.md": "---\ntype: change\nstatus: &state ready\nother: *state\n---\n# Body\n",
    "docs/collection.tt.md": "---\ntype: change\nstatus: [ready, # keep\n  done]\n---\n# Body\n",
    "docs/unreferenced.tt.md": "---\ntype: change\nstatus: &state ready\n---\n# Body\n",
    "docs/alias.tt.md": "---\ntype: change\nother: &state ready\nstatus: *state\n---\n# Body\n",
    "docs/body.tt.md": bodyOnly,
  });
  await callTool("update", { ticket: "empty", status: "ready" }, { cwd });
  expect(await read(cwd, "docs/empty.tt.md")).toBe('---\nstatus: "ready"\n---\n# Body\n');
  await callTool("update", { ticket: "flow", status: "ready" }, { cwd });
  const flow = await read(cwd, "docs/flow.tt.md");
  expect(flow).toBe('---\n{type: change, status: "ready"}\n---\n# Body\n');
  expect(Bun.YAML.parse(flow.split("---\n")[1]!)).toEqual({ type: "change", status: "ready" });
  await callTool("update", { ticket: "commented-flow", status: "ready" }, { cwd });
  const commentedFlow = await read(cwd, "docs/commented-flow.tt.md");
  expect(commentedFlow).toContain("# keep\n");
  expect(Bun.YAML.parse(commentedFlow.split("---\n")[1]!)).toEqual({ type: "change", status: "ready" });
  await callTool("update", { ticket: "commented-block", status: "ready" }, { cwd });
  expect(await read(cwd, "docs/commented-block.tt.md")).toBe('---\ntype: change\nstatus: "ready" # keep\n---\n# Body\n');
  for (const ref of ["anchor", "collection"]) {
    const before = await read(cwd, `docs/${ref}.tt.md`);
    await toolError(callTool("update", { ticket: ref, status: "ready" }, { cwd }));
    expect(await read(cwd, `docs/${ref}.tt.md`)).toBe(before);
  }
  await callTool("update", { ticket: "unreferenced", status: "done: yes" }, { cwd });
  expect(await read(cwd, "docs/unreferenced.tt.md")).toBe('---\ntype: change\nstatus: &state "done: yes"\n---\n# Body\n');
  await callTool("update", { ticket: "alias", status: "done: yes" }, { cwd });
  expect(await read(cwd, "docs/alias.tt.md")).toBe('---\ntype: change\nother: &state ready\nstatus: "done: yes"\n---\n# Body\n');
  await toolError(callTool("update", { ticket: "body", status: "ready" }, { cwd }));
  expect(await read(cwd, "docs/body.tt.md")).toBe(bodyOnly);
});
