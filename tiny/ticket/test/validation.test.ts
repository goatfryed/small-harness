import { expect, test } from "bun:test";
import type { Ticket } from "../src/core/index.ts";
import { validateTickets } from "../src/core/validate.ts";

function ticket(key: string, dependencies: string[] = [], blocks: string[] = []): Ticket {
  return {
    key, path: `${key}.md`, wikilink: `[[${key}]]`, title: key,
    type: "change", status: "idea", assignee: null,
    dependencies: dependencies.map((key) => ({ key })), dependents: [],
    blocks: blocks.map((key) => ({ key })), blockedBy: [],
  };
}

const config = { statuses: { idea: { "mmd-class": ["idea"], icon: "⚫" } }, types: ["change"] };

function check(tickets: Ticket[], texts: Record<string, string> = {}) {
  const contents = new Map(tickets.map((ticket) => [ticket.path, texts[ticket.path] ?? "---\ntype: change\nstatus: idea\n---\n"]));
  return validateTickets(tickets, contents, config).findings;
}

test("reports each member of a dependency cycle", () => {
  const findings = check([ticket("a.tt", ["b.tt"]), ticket("b.tt", ["a.tt"])]);
  expect(findings.filter((finding) => finding.rule === "cycle").map((finding) => finding.path)).toEqual(["a.tt.md", "b.tt.md"]);
});

test("blocks without matching dependencies are warnings", () => {
  const findings = check([ticket("a.tt", [], ["b.tt"]), ticket("b.tt")]);
  expect(findings).toEqual([expect.objectContaining({ rule: "block-without-dependency", severity: "warning" })]);
});

test("reports missing and ambiguous links", () => {
  const findings = check([ticket("root.tt", ["missing.tt", "same.tt"]), ticket("a/same.tt"), ticket("b/same.tt")]);
  expect(findings.map((finding) => finding.rule)).toEqual(["missing-link", "ambiguous-link"]);
});

test("reports types not in the configured list", () => {
  const other = { ...ticket("a.tt"), type: "other" };
  expect(check([other])).toContainEqual(expect.objectContaining({ rule: "unknown-type", severity: "error" }));
});

test.each([
  "# no frontmatter\n",
  "---\nstatus: idea\n---\n",
  "---\ntype: change\nstatus: idea\ndependencies: [plain]\n---\n",
  "---\ntype: [\n---\n",
])("reports invalid frontmatter", (text) => {
  expect(check([ticket("a.tt")], { "a.tt.md": text })).toContainEqual(
    expect.objectContaining({ path: "a.tt.md", rule: "frontmatter", severity: "error" }),
  );
});
