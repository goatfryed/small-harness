import { expect, test } from "bun:test";
import { callTool, outputErrors, read, toolError, workspace } from "./harness.ts";

const config = 'paths: ["docs/**"]\nroles: [worker, delegator, approver, acceptor]\nstatuses:\n  done: { mmd-class: [], icon: "" }\n';
const frontmatter = (assignee: string) => `---\ntype: change\nstatus: open\n${assignee}other: value\n---\n# Body\n`;
const appended = (assignee: string) => `---\ntype: change\nstatus: open\nother: value\n${assignee}---\n# Body\n`;

async function setup(file: string, cwdConfig = config) {
  const cwd = await workspace({ ".tiny-ticket.yaml": cwdConfig, "docs/a.tt.md": file });
  return {
    cwd,
    update: (args: object) => callTool("update", { ticket: "a", ...args }, { cwd }),
    file: () => read(cwd, "docs/a.tt.md"),
  };
}

test("update merges per role and writes a one-line flow map in configured order", async () => {
  const { cwd, update, file } = await setup(frontmatter(""));
  const set = await update({ assignee: { acceptor: "role:delegator" } });
  expect(set).toMatchObject({ assignee: { acceptor: "role:delegator" } });
  expect(await outputErrors("update", set)).toEqual([]);
  expect(await file()).toBe(appended('assignee: { acceptor: "role:delegator" }\n'));
  expect(await update({ assignee: { worker: "party:ani:*:claude-opus-5-5" } }))
    .toMatchObject({ assignee: { worker: "party:ani:*:claude-opus-5-5", acceptor: "role:delegator" } });
  expect(await file()).toBe(appended('assignee: { worker: "party:ani:*:claude-opus-5-5", acceptor: "role:delegator" }\n'));
  const result = await update({ assignee: { acceptor: null }, steal: { acceptor: "role:delegator" } });
  expect(result.assignee).toEqual({ worker: "party:ani:*:claude-opus-5-5" });
  expect(await file()).toBe(appended('assignee: { worker: "party:ani:*:claude-opus-5-5" }\n'));
  await update({ assignee: { worker: null }, steal: { worker: "party:ani:*:claude-opus-5-5" } });
  expect(await file()).toBe(appended("assignee: null\n"));
  expect((await callTool("query", { ticket: ["a"] }, { cwd })).tickets[0].assignee).toBeNull();
});

test("steal guard checks each role's current value and writes nothing on refusal", async () => {
  const original = frontmatter('assignee: { worker: "session:ses_1", acceptor: "role:delegator" } # keep\n');
  const { update, file } = await setup(original);
  const missing = await toolError(update({ assignee: { worker: "session:ses_2" } }));
  expect(missing.message).toContain("worker");
  expect(missing.message).toContain('"session:ses_1"');
  const wrong = await toolError(update({ assignee: { worker: "session:ses_2" }, steal: { worker: "session:ses_9" } }));
  expect(wrong.message).toContain("worker");
  expect(wrong.message).toContain('"session:ses_1"');
  await toolError(update({ assignee: { acceptor: null } }));
  await toolError(update({ assignee: { worker: "session:ses_2", acceptor: "x" }, steal: { worker: "session:ses_1" } }));
  await toolError(update({ status: "done", assignee: { worker: "session:ses_2" } }));
  expect(await file()).toBe(original);

  // Setting a role to its current value, or an empty role, needs no steal.
  expect(await update({ assignee: { worker: "session:ses_1" } })).toMatchObject({ assignee: { worker: "session:ses_1" } });
  expect(await file()).toBe(original);
  await update({ assignee: { approver: "role:developer" } });
  expect(await file()).toBe(frontmatter(
    'assignee: { worker: "session:ses_1", approver: "role:developer", acceptor: "role:delegator" } # keep\n'));

  const stolen = await update({ status: "done", assignee: { worker: "session:ses_2" }, steal: { worker: "session:ses_1" } });
  expect(stolen).toMatchObject({ status: "done", assignee: { worker: "session:ses_2", approver: "role:developer", acceptor: "role:delegator" } });
});

test("unknown roles are refused by update and query, naming the role", async () => {
  const original = frontmatter("");
  const { cwd, update, file } = await setup(original);
  expect((await toolError(update({ assignee: { shaper: "x" } }))).message).toContain("shaper");
  expect((await toolError(update({ assignee: { worker: "x", shaper: "y" } }))).message).toContain("shaper");
  expect((await toolError(callTool("query", { assignee: { shaper: ["x"] } }, { cwd }))).message).toContain("shaper");
  expect(await file()).toBe(original);

  const unconfigured = await setup(original, 'paths: ["docs/**"]\n');
  expect((await toolError(unconfigured.update({ assignee: { worker: "x" } }))).message).toContain("worker");
});

test("a legacy string assignee reads as the worker and is rewritten only when a role changes", async () => {
  const original = frontmatter('assignee: "alice" # keep\n');
  const { cwd, update, file } = await setup(original);
  const [ticket] = (await callTool("query", { assignee: { worker: ["alice"] } }, { cwd })).tickets;
  expect(ticket.assignee).toEqual({ worker: "alice" });
  await update({ status: "done" });
  await update({ assignee: { worker: "alice" } });
  expect(await file()).toBe(original.replace("status: open", 'status: "done"'));
  await toolError(update({ assignee: { worker: "bob" } }));
  await update({ assignee: { worker: "bob" }, steal: { worker: "alice" } });
  expect(await file()).toBe(frontmatter('assignee: { worker: "bob" } # keep\n').replace("status: open", 'status: "done"'));
});

test("a block map assignee is rewritten as one line", async () => {
  const { update, file } = await setup(frontmatter("assignee:\n  delegator: lead\n  custom: kept\n"));
  const result = await update({ assignee: { worker: "session:ses_1" } });
  expect(result.assignee).toEqual({ delegator: "lead", custom: "kept", worker: "session:ses_1" });
  expect(await file()).toBe(frontmatter('assignee: { worker: "session:ses_1", delegator: "lead", custom: "kept" }\n'));

  for (const unsafe of [
    "assignee:\n  worker: a # keep\n",
    'assignee: { worker: "a", # keep\n  acceptor: "b" }\n',
    "assignee:\n  worker: a\n  reviewer: 42\n",
    "assignee: { worker: 123 }\n",
  ]) {
    const other = await setup(frontmatter(unsafe));
    await toolError(other.update({ assignee: { delegator: "b" } }));
    await toolError(other.update({ assignee: { worker: "x" } }));
    expect(await other.file()).toBe(frontmatter(unsafe));
  }

  const reserved = await setup(frontmatter("assignee:\n  \"null\": a\n"));
  await reserved.update({ assignee: { worker: "b" } });
  expect(await reserved.file()).toBe(frontmatter('assignee: { worker: "b", "null": "a" }\n'));
});

test("query filters by role value, null matching an unset role", async () => {
  const cwd = await workspace({
    ".tiny-ticket.yaml": config,
    "docs/one.tt.md": frontmatter('assignee: { worker: "session:ses_1", acceptor: "role:delegator" }\n'),
    "docs/two.tt.md": frontmatter('assignee: { worker: "session:ses_2" }\n'),
    "docs/three.tt.md": frontmatter(""),
  });
  const keys = async (assignee: object) =>
    (await callTool("query", { assignee }, { cwd })).tickets.map((t: { key: string }) => t.key).sort();
  expect(await keys({ worker: ["session:ses_1"] })).toEqual(["docs/one.tt"]);
  expect(await keys({ worker: ["session:ses_1", "session:ses_2"] })).toEqual(["docs/one.tt", "docs/two.tt"]);
  expect(await keys({ acceptor: [null] })).toEqual(["docs/three.tt", "docs/two.tt"]);
  expect(await keys({ worker: ["session:ses_2"], acceptor: [null] })).toEqual(["docs/two.tt"]);
  expect(await keys({ worker: [null] })).toEqual(["docs/three.tt"]);
  for (const assignee of [["session:ses_1"], { worker: "session:ses_1" }, { worker: [1] }]) {
    await toolError(callTool("query", { assignee }, { cwd }));
  }
});

test("input validation keeps values opaque and drops the boolean steal", async () => {
  const { update, file } = await setup(frontmatter(""));
  for (const input of [
    {}, { steal: { worker: "x" } }, { status: "done", steal: {} }, { assignee: "alice" }, { assignee: null },
    { assignee: {} }, { assignee: { worker: 1 } }, { assignee: { worker: "a" }, steal: true },
    { assignee: { worker: "a" }, steal: { worker: 1 } }, { assignee: { worker: "a" }, steal: { acceptor: "b" } },
  ]) {
    await toolError(update(input));
  }
  expect(await update({ assignee: { worker: "" } })).toMatchObject({ assignee: { worker: "" } });
  expect(await file()).toContain('assignee: { worker: "" }');
});
