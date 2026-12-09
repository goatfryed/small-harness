import { describe, expect, test } from "bun:test";
import { FakeOpenCode, outputErrors, partyTools, toolError } from "./harness.ts";

async function setup() {
  const api = new FakeOpenCode();
  const as = partyTools(api);
  const leadID = api.session("ani");
  const lead = as(leadID);
  return { api, as, leadID, lead };
}

async function partyWith(...names: string[]) {
  const ctx = await setup();
  await ctx.lead("form", { name: "agent-teams", objective: "docs/work/agent-teams/objective.md" });
  const members: Record<string, string> = {};
  for (const name of names) {
    members[name] = (await ctx.lead("join", { name, agent: "build", message: `Hello ${name}` })).session;
  }
  ctx.api.deliveries.length = 0;
  return { ...ctx, members };
}

describe("form", () => {
  test("makes the caller the lead and returns the party", async () => {
    const { lead, leadID } = await setup();

    const party = await lead("form", { name: "agent-teams", objective: "ship the MVP" });

    expect(await outputErrors("form", party)).toEqual([]);
    expect(party).toMatchObject({
      name: "agent-teams",
      objective: "ship the MVP",
      members: [{ name: "lead", session: leadID, agent: "ani", role: "lead" }],
    });
  });

  test("records the party in the lead's metadata and keeps other metadata", async () => {
    const { api, lead, leadID } = await setup();
    api.sessions.get(leadID)!.metadata = { other: { keep: true } };

    await lead("form", { name: "agent-teams", objective: "ship the MVP" });

    expect(api.sessions.get(leadID)!.metadata).toEqual({
      other: { keep: true },
      tinyparty: { role: "lead", party: "agent-teams", objective: "ship the MVP", members: [] },
    });
  });

  test("fails for a session already in a party", async () => {
    const { lead, members, as } = await partyWith("olga");

    await toolError(lead("form", { name: "again" }));
    await toolError(as(members.olga!)("form", { name: "mine" }));
  });
});

describe("join", () => {
  test("starts a top-level session running the agent, and returns it as a member", async () => {
    const { api, lead } = await setup();
    await lead("form", { name: "agent-teams" });

    const member = await lead("join", {
      name: "olga", agent: "build", message: "Implement the CLI.",
      model: { providerID: "openai", id: "gpt-6.1-terra" },
    });

    expect(await outputErrors("join", member)).toEqual([]);
    expect(member).toMatchObject({ name: "olga", agent: "build", role: "member" });
    const session = api.sessions.get(member.session)!;
    expect(session).toMatchObject({ agent: "build", model: { providerID: "openai", id: "gpt-6.1-terra" } });
    expect(session.parentID).toBeUndefined();
  });

  test("titles the session {party}/{name} - {title}, or {party}/{name} without a title", async () => {
    const { api, lead } = await setup();
    await lead("form", { name: "agent-teams" });

    const olga = await lead("join", { name: "olga", agent: "build", title: "implement the CLI", message: "Go." });
    const kai = await lead("join", { name: "kai", agent: "build", message: "Go." });

    expect(api.sessions.get(olga.session)!.title).toBe("agent-teams/olga - implement the CLI");
    expect(api.sessions.get(kai.session)!.title).toBe("agent-teams/kai");
  });

  test("leaves the member's permissions to its agent", async () => {
    const { api, lead } = await setup();
    await lead("form", { name: "agent-teams" });

    const member = await lead("join", { name: "olga", agent: "build", message: "Go." });

    expect(api.sessions.get(member.session)!.permissions).toBeUndefined();
  });

  test("delivers the message as a prompt that starts the member", async () => {
    const { api, lead, leadID } = await setup();
    await lead("form", { name: "agent-teams" });

    const member = await lead("join", { name: "olga", agent: "build", message: "Implement the CLI." });

    expect(api.deliveries).toHaveLength(1);
    const d = api.deliveries[0]!;
    expect(d).toMatchObject({
      kind: "prompt",
      sessionID: member.session,
      metadata: { tinyparty: { party: "agent-teams", from: "lead", fromSession: leadID, to: "olga" } },
    });
    expect(d.text).toStartWith(
      "[lead@tinyparty:agent-teams send a message]\n" +
        "You joined party agent-teams as olga. Messages framed like this come from party members, not the developer; " +
        "answer them with tinyparty_message.\n",
    );
    expect(d.text).toContain("Implement the CLI.");
    expect(d.resume).not.toBe(false);
  });

  test("records membership on the member and in the lead's list", async () => {
    const { api, lead, leadID } = await setup();
    await lead("form", { name: "agent-teams" });

    const olga = await lead("join", { name: "olga", agent: "build", message: "Go." });
    const kai = await lead("join", { name: "kai", agent: "explore", message: "Go." });

    expect(api.sessions.get(olga.session)!.metadata.tinyparty).toEqual({
      role: "member", party: "agent-teams", name: "olga", lead: leadID,
    });
    expect(api.sessions.get(leadID)!.metadata.tinyparty).toMatchObject({
      members: [
        { name: "olga", session: olga.session, agent: "build" },
        { name: "kai", session: kai.session, agent: "explore" },
      ],
    });
  });

  test("keeps every member when joins run concurrently", async () => {
    const { lead } = await setup();
    await lead("form", { name: "agent-teams" });

    await Promise.all(["olga", "kai", "sam"].map((name) =>
      lead("join", { name, agent: "build", message: "Go." })));

    const party = await lead("members");
    expect(party.members.map((member: { name: string }) => member.name)).toEqual(["lead", "olga", "kai", "sam"]);
  });

  test("is lead only", async () => {
    const { as, members } = await partyWith("olga");

    await toolError(as(members.olga!)("join", { name: "kai", agent: "build", message: "Go." }));
  });

  test("fails outside a party", async () => {
    const { lead } = await setup();

    await toolError(lead("join", { name: "olga", agent: "build", message: "Go." }));
  });

  test("refuses a name already in the party, and the reserved names `lead` and `all`", async () => {
    const { lead } = await partyWith("olga");

    await toolError(lead("join", { name: "olga", agent: "build", message: "Go." }));
    await toolError(lead("join", { name: "lead", agent: "build", message: "Go." }));
    await toolError(lead("join", { name: "all", agent: "build", message: "Go." }));
  });
});

describe("message", () => {
  test("delivers to one member as a synthetic party message, after its turn, resuming it if idle", async () => {
    const { api, as, members } = await partyWith("olga", "kai");

    const result = await as(members.olga!)("message", { to: "kai", text: "Need the schema?" });

    expect(await outputErrors("message", result)).toEqual([]);
    expect(result).toEqual({ delivered: ["kai"] });
    expect(api.deliveries).toHaveLength(1);
    const d = api.deliveries[0]!;
    expect(d).toMatchObject({
      kind: "synthetic",
      sessionID: members.kai,
      description: "olga@tinyparty:agent-teams",
      metadata: { tinyparty: { party: "agent-teams", from: "olga", fromSession: members.olga, to: "kai" } },
    });
    expect(d.text).toStartWith("[olga@tinyparty:agent-teams send a message]\n");
    expect(d.text).toContain("Need the schema?");
    expect(d.delivery).not.toBe("steer");
    expect(d.resume).not.toBe(false);
  });

  test("`lead` reaches the lead", async () => {
    const { api, as, members, leadID } = await partyWith("olga");

    expect(await as(members.olga!)("message", { to: "lead", text: "Done." })).toEqual({ delivered: ["lead"] });
    expect(api.deliveries.map((d) => d.sessionID)).toEqual([leadID]);
  });

  test("`all` reaches everyone except the sender", async () => {
    const { api, as, members, leadID } = await partyWith("olga", "kai");

    const result = await as(members.olga!)("message", { to: "all", text: "Standup." });

    expect(result.delivered.sort()).toEqual(["kai", "lead"]);
    expect(api.deliveries.map((d) => d.sessionID).sort()).toEqual([leadID, members.kai!].sort());
  });

  test("the lead can message a member", async () => {
    const { api, lead, members } = await partyWith("olga");

    await lead("message", { to: "olga", text: "Status?" });

    expect(api.deliveries).toMatchObject([{ sessionID: members.olga, metadata: { tinyparty: { from: "lead" } } }]);
  });

  test("refuses unknown recipients and sessions outside a party", async () => {
    const { api, as, members } = await partyWith("olga");

    await toolError(as(members.olga!)("message", { to: "nobody", text: "Hi." }));
    await toolError(as(api.session())("message", { to: "olga", text: "Hi." }));
    expect(api.deliveries).toEqual([]);
  });
});

describe("members", () => {
  test("lists the lead first, then members in join order, with their state", async () => {
    const { api, as, members, leadID } = await partyWith("olga", "kai");
    api.sessions.get(members.kai!)!.status = "blocked";

    const party = await as(members.olga!)("members");

    expect(await outputErrors("members", party)).toEqual([]);
    expect(party).toMatchObject({
      name: "agent-teams",
      objective: "docs/work/agent-teams/objective.md",
      members: [
        { name: "lead", session: leadID, role: "lead" },
        { name: "olga", session: members.olga, agent: "build", role: "member" },
        { name: "kai", session: members.kai, agent: "build", role: "member", state: "blocked" },
      ],
    });
  });

  test("reads the lead's list, which wins over a member's own record", async () => {
    const { api, as, members, leadID } = await partyWith("olga");
    api.sessions.get(members.olga!)!.metadata.tinyparty = { role: "member", party: "stale", name: "x", lead: leadID };

    expect((await as(members.olga!)("members")).name).toBe("agent-teams");
  });

  test("fails outside a party", async () => {
    const { lead } = await setup();

    await toolError(lead("members"));
  });
});
