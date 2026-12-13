import { expect, test } from "bun:test";
import type { Ticket } from "../src/core/index.ts";
import { validateTickets } from "../src/core/validate.ts";

function ticket(key: string, needs: string[] = []): Ticket {
  return {
    key, path: `${key}.md`, wikilink: `[[${key}]]`, title: key,
    type: "change", status: "idea", assignee: null,
    needs: needs.map((key) => ({ key, status: null })),
  };
}

const config = { statuses: { idea: { "mmd-class": ["idea"], icon: "⚫" } }, types: ["change"] };

function check(tickets: Ticket[], texts: Record<string, string> = {}) {
  const contents = new Map(tickets.map((ticket) => [ticket.path, texts[ticket.path] ?? "---\ntype: change\nstatus: idea\n---\n"]));
  return validateTickets(tickets, contents, config).findings;
}

test("does not report cycles between needs links", () => {
  const findings = check([ticket("a.tt", ["b.tt"]), ticket("b.tt", ["a.tt"])]);
  expect(findings).toEqual([]);
});

test("reports obsolete relationship fields as unknown", () => {
  const findings = check([ticket("a.tt")], {
    "a.tt.md": '---\ntype: change\nstatus: idea\ndependencies: []\nblocks: []\nblocked-by: []\n---\n',
  });
  expect(findings).toEqual([
    expect.objectContaining({ rule: "unknown-field", severity: "error", message: "Unknown field: dependencies" }),
    expect.objectContaining({ rule: "unknown-field", severity: "error", message: "Unknown field: blocks" }),
    expect.objectContaining({ rule: "unknown-field", severity: "error", message: "Unknown field: blocked-by" }),
  ]);
});

test("resolves full links exactly and reports missing links", () => {
  const findings = check([ticket("root.tt", ["missing.tt", "same.tt"]), ticket("a/same.tt"), ticket("b/same.tt")]);
  expect(findings.map((finding) => finding.rule)).toEqual(["missing-link", "missing-link"]);
  expect(check([ticket("root.tt", ["a/same.tt"]), ticket("a/same.tt"), ticket("b/a/same.tt")])).toEqual([]);
});

test("reports types not in the configured list", () => {
  const other = { ...ticket("a.tt"), type: "other" };
  expect(check([other])).toContainEqual(expect.objectContaining({ rule: "unknown-type", severity: "error" }));
});

test.each([
  "# no frontmatter\n",
  "---\nstatus: idea\n---\n",
  "---\ntype: change\nstatus: idea\nneeds: [plain]\n---\n",
  '---\ntype: change\nstatus: idea\nneeds: ["[[../bad.tt]]"]\n---\n',
  "---\ntype: change\nstatus: idea\nneeds: null\n---\n",
  "---\ntype: [\n---\n",
])("reports invalid frontmatter", (text) => {
  expect(check([ticket("a.tt")], { "a.tt.md": text })).toContainEqual(
    expect.objectContaining({ path: "a.tt.md", rule: "frontmatter", severity: "error" }),
  );
});
