import { beforeAll, describe, expect, test } from "bun:test";
import { callTool, config, keys, outputErrors, ticket, workspace } from "./harness.ts";

const API_DRAFT = "docs/work/tasks/api-draft.tt";
const FILE_MODEL = "docs/work/tasks/file-model/change.tt";
const OTHER_CHANGE = "docs/work/other/change.tt";
const EXCHANGE = "docs/work/misc/exchange.tt";
const ADR = "docs/work/decisions/adr-0004.tt";
const ALL = [ADR, EXCHANGE, OTHER_CHANGE, API_DRAFT, FILE_MODEL].sort();

let cwd: string;

beforeAll(async () => {
  cwd = await workspace({
    ".tiny-tickets.yaml": config(["docs/work/**"]),
    [`${API_DRAFT}.md`]: ticket(
      `type: spike\nstatus: review\nblocks:\n  - "[[${FILE_MODEL}]]"`,
      "# Draft the tool API\n\n## Abstract\n\nDraft it.\n",
    ),
    [`${FILE_MODEL}.md`]: ticket(
      `type: change\nstatus: running\nassignee: ses_abc123\npriority: high\ndependencies:\n  - "[[${API_DRAFT}]]"`,
      "Intro before the title.\n\n# Define the file model\n\n## Abstract\n\n# Not the title\n",
    ),
    "docs/work/tasks/file-model/notes.md": "# Notes\n\nNot a ticket.\n",
    [`${OTHER_CHANGE}.md`]: ticket("type: change\nstatus: open", "# Another change\n"),
    [`${EXCHANGE}.md`]: ticket("type: chore\nstatus: open", "# Exchange\n"),
    [`${ADR}.md`]: ticket("type: adr\nstatus: accepted", "## Context\n\nNo title heading.\n"),
    "notes/outside.tt.md": ticket("type: change\nstatus: open", "# Outside the configured paths\n"),
  });
});

const query = (input: object) => callTool("query", input, { cwd });
const one = async (key: string) => (await query({ ticket: [key] })).tickets[0];

describe("query", () => {
  test("without filters returns every ticket matching the configured paths", async () => {
    expect(keys(await query({}))).toEqual(ALL);
  });

  test("ignores files without .tt.md and tickets outside the configured paths", async () => {
    const found = keys(await query({}));

    expect(found).not.toContain("docs/work/tasks/file-model/notes");
    expect(found).not.toContain("notes/outside.tt");
  });

  test("matches the output schema, and returns no body parts", async () => {
    const result = await query({});

    expect(await outputErrors("query", result)).toEqual([]);
    for (const t of result.tickets) {
      expect(t.toc).toBeUndefined();
      expect(t.sections).toBeUndefined();
    }
  });

  test("returns key, wikilink, path, type, status, and assignee as stored", async () => {
    expect(await one(FILE_MODEL)).toMatchObject({
      key: FILE_MODEL,
      wikilink: `[[${FILE_MODEL}]]`,
      path: `${FILE_MODEL}.md`,
      type: "change",
      status: "running",
      assignee: "ses_abc123",
    });
    expect((await one(API_DRAFT)).assignee).toBeNull();
  });

  test("the title is the first # heading of the body, or null", async () => {
    expect((await one(FILE_MODEL)).title).toBe("Define the file model");
    expect((await one(ADR)).title).toBeNull();
  });

  test.each([
    ["backticks", "```md\n# Fake\n```\n# Real\n", "Real"],
    ["tildes", "~~~md\n# Fake\n~~~\n# Real\n", "Real"],
    ["longer fences", "````md\n```\n# Fake\n````\n# Real\n", "Real"],
    ["unclosed fence", "~~~\n# Fake\n", null],
  ])("ignores headings inside %s", async (_, body, title) => {
    const cwd = await workspace({
      ".tiny-tickets.yaml": config(["docs/**"]),
      "docs/one.tt.md": ticket("type: change\nstatus: open", body),
    });
    const result = await callTool("query", {}, { cwd });
    expect(result.tickets[0].title).toBe(title);
  });

  test("derives dependents and blockedBy from the other tickets", async () => {
    expect(await one(FILE_MODEL)).toMatchObject({
      dependencies: [{ key: API_DRAFT }],
      blockedBy: [{ key: API_DRAFT, status: "review" }],
      blocks: [],
      dependents: [],
    });
    expect(await one(API_DRAFT)).toMatchObject({
      dependencies: [],
      blockedBy: [],
      blocks: [{ key: FILE_MODEL }],
      dependents: [{ key: FILE_MODEL }],
    });
  });

  describe("ticket filter", () => {
    test.each([
      ["the key", FILE_MODEL],
      ["the key without .tt", "docs/work/tasks/file-model/change"],
      ["the wikilink", `[[${FILE_MODEL}]]`],
      ["the wikilink without .tt", "[[docs/work/tasks/file-model/change]]"],
      ["the path", `${FILE_MODEL}.md`],
      ["a distinguishing key ending", "file-model/change"],
      ["a distinguishing key ending with .tt", "file-model/change.tt"],
    ])("matches by %s", async (_, ref) => {
      expect(keys(await query({ ticket: [ref] }))).toEqual([FILE_MODEL]);
    });

    test("an ending matches every ticket it could mean, by whole segments", async () => {
      expect(keys(await query({ ticket: ["change"] }))).toEqual([OTHER_CHANGE, FILE_MODEL].sort());
    });

    test("a key glob matches keys", async () => {
      expect(keys(await query({ ticket: ["docs/work/tasks/**"] }))).toEqual([API_DRAFT, FILE_MODEL].sort());
    });

    test("several entries match any of them", async () => {
      expect(keys(await query({ ticket: ["api-draft", "adr-0004"] }))).toEqual([ADR, API_DRAFT].sort());
    });

    test("a ref matching nothing returns no tickets, not an error", async () => {
      expect(await query({ ticket: ["no-such-ticket"] })).toEqual({ tickets: [] });
    });
  });

  test("status matches any of the given statuses", async () => {
    expect(keys(await query({ status: ["review", "accepted"] }))).toEqual([ADR, API_DRAFT].sort());
  });

  test("type matches any of the given types", async () => {
    expect(keys(await query({ type: ["change"] }))).toEqual([OTHER_CHANGE, FILE_MODEL].sort());
  });

  test("assignee matches identities, and null matches unassigned tickets", async () => {
    expect(keys(await query({ assignee: ["ses_abc123"] }))).toEqual([FILE_MODEL]);
    expect(keys(await query({ assignee: [null] }))).toEqual(ALL.filter((k) => k !== FILE_MODEL));
  });

  test("blocked and blocking select by active blocks", async () => {
    expect(keys(await query({ blocked: true }))).toEqual([FILE_MODEL]);
    expect(keys(await query({ blocked: false }))).toEqual(ALL.filter((k) => k !== FILE_MODEL));
    expect(keys(await query({ blocking: true }))).toEqual([API_DRAFT]);
    expect(keys(await query({ blocking: false }))).toEqual(ALL.filter((k) => k !== API_DRAFT));
  });

  test("filters combine", async () => {
    expect(keys(await query({ type: ["change"], status: ["open"] }))).toEqual([OTHER_CHANGE]);
    expect(keys(await query({ ticket: ["change"], blocked: true }))).toEqual([FILE_MODEL]);
  });
});

describe.todo("query ref matching", () => {
  test("an ending matches the exact key and every ticket it is an ending of", async () => {
    const cwd = await workspace({
      ".tiny-tickets.yaml": config(["**"]),
      "change.tt.md": ticket("type: change\nstatus: open"),
      "nested/change.tt.md": ticket("type: change\nstatus: open"),
    });

    expect(keys(await callTool("query", { ticket: ["change"] }, { cwd }))).toEqual(["change.tt", "nested/change.tt"]);
  });
});

describe.todo("query reading", () => {
  const ok = "docs/ok.tt";
  let tolerant: string;

  beforeAll(async () => {
    tolerant = await workspace({
      ".tiny-tickets.yaml": config(["docs/**"]),
      [`${ok}.md`]: ticket("type: change\nstatus: open", "# Fine\n"),
      "docs/missing-fields.tt.md": ticket("assignee: ses_x", "# Missing fields\n"),
      "docs/wrong-types.tt.md": ticket(
        "type: [a, b]\nstatus: 3\nassignee: { who: x }\ndependencies: not-a-list\nblocks: 7",
        "# Wrong types\n",
      ),
      "docs/mixed-links.tt.md": ticket(
        `type: change\nstatus: open\ndependencies:\n  - "[[${ok}]]"\n  - plain text\n  - 42\nblocks:\n  - "[[docs/missing-fields.tt]]"\n  - { a: 1 }`,
      ),
      "docs/no-frontmatter.tt.md": "# Just a body\n",
      "docs/broken-yaml.tt.md": "---\ntype: [unclosed\nstatus: open\n---\n# Broken YAML\n",
    });
  });

  const get = async (key: string) =>
    (await callTool("query", { ticket: [key] }, { cwd: tolerant })).tickets.find((t: { key: string }) => t.key === key);

  test("a broken ticket does not fail the query, and every ticket is returned", async () => {
    const result = await callTool("query", {}, { cwd: tolerant });

    expect(keys(result)).toEqual(
      ["docs/broken-yaml.tt", "docs/missing-fields.tt", "docs/mixed-links.tt", "docs/no-frontmatter.tt", ok, "docs/wrong-types.tt"].sort(),
    );
    expect(await outputErrors("query", result)).toEqual([]);
  });

  test("missing fields are null, and missing relation lists are empty", async () => {
    expect(await get("docs/missing-fields.tt")).toMatchObject({
      type: null, status: null, assignee: "ses_x", dependencies: [], blocks: [], title: "Missing fields",
    });
  });

  test("fields of the wrong type are null", async () => {
    expect(await get("docs/wrong-types.tt")).toMatchObject({
      type: null, status: null, assignee: null, dependencies: null, blocks: null, title: "Wrong types",
    });
  });

  test("list entries that are not ticket wikilinks are ignored", async () => {
    expect(await get("docs/mixed-links.tt")).toMatchObject({
      dependencies: [{ key: ok }],
      blocks: [{ key: "docs/missing-fields.tt" }],
    });
    expect(await get("docs/missing-fields.tt")).toMatchObject({
      blockedBy: [{ key: "docs/mixed-links.tt", status: "open" }],
    });
  });

  test("a file without frontmatter reads as all fields missing", async () => {
    expect(await get("docs/no-frontmatter.tt")).toMatchObject({
      type: null, status: null, assignee: null, dependencies: [], blocks: [], title: "Just a body",
    });
  });

  test("unparseable YAML reads as all fields unreadable", async () => {
    expect(await get("docs/broken-yaml.tt")).toMatchObject({
      type: null, status: null, assignee: null, dependencies: null, blocks: null, title: "Broken YAML",
    });
  });

  test("filters skip null fields instead of failing", async () => {
    expect(keys(await callTool("query", { type: ["change"] }, { cwd: tolerant }))).toEqual(["docs/mixed-links.tt", ok].sort());
    expect(keys(await callTool("query", { blocked: true }, { cwd: tolerant }))).toEqual(["docs/missing-fields.tt"]);
  });
});
