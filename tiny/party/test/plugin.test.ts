import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin";
import plugin, { sessionStatus } from "../src/opencode/plugin.ts";

function source(time: { busy?: number; idle?: number }, permissions: unknown[] = [], forms: unknown[] = []) {
  return {
    session: { get: async () => ({ time }), form: { list: async () => forms } },
    permission: { list: async () => permissions },
  } as unknown as Pick<Plugin.Context, "session" | "permission">;
}

describe("session status snapshot", () => {
  test("prioritizes pending permission requests and forms", async () => {
    expect(await sessionStatus(source({ busy: 1 }, [{}]), "ses_1")).toBe("blocked");
    expect(await sessionStatus(source({}, [], [{}]), "ses_1")).toBe("blocked");
  });

  test("uses busy and idle timestamps otherwise", async () => {
    expect(await sessionStatus(source({ busy: 1 }), "ses_1")).toBe("running");
    expect(await sessionStatus(source({ busy: 2, idle: 1 }), "ses_1")).toBe("running");
    expect(await sessionStatus(source({ busy: 1, idle: 1 }), "ses_1")).toBe("idle");
    expect(await sessionStatus(source({ busy: 1, idle: 2 }), "ses_1")).toBe("idle");
    expect(await sessionStatus(source({}), "ses_1")).toBe("idle");
  });
});

test("registers structured Code Mode tools and passes the calling session", async () => {
  const tools: any[] = [];
  let namespace: unknown;
  const api = source({ busy: 1 });
  api.session.get = (async ({ sessionID }: { sessionID: string }) =>
    ({ id: sessionID, agent: "build", time: { busy: 1 }, metadata: {} })) as typeof api.session.get;
  api.session.update = (async () => {}) as typeof api.session.update;
  const ctx = {
    ...api,
    session: { ...api.session, hook: async () => ({ dispose: async () => {} }) },
    tool: { transform: async (register: (editor: unknown) => void) => register({
      namespace: (value: unknown) => { namespace = value; },
      add: (value: unknown) => tools.push(value),
    }) },
  } as unknown as Plugin.Context;
  await plugin.setup(ctx);
  expect(namespace).toMatchObject({ name: "tinyparty" });
  expect(tools.map((tool) => tool.name)).toEqual(["form", "join", "message", "members"]);
  expect(tools.every((tool) => tool.options.namespace === "tinyparty" && tool.output)).toBe(true);
  const result = await tools[0].execute({ name: "team" }, { sessionID: "ses_caller" });
  expect(result.output.members[0]).toMatchObject({ session: "ses_caller", state: "running" });
});

test("adds party context only for lead and member sessions", async () => {
  let hook!: (event: { sessionID: string; system: { type: "text"; text: string }[] }) => Promise<void>;
  const records: Record<string, unknown> = {
    lead: { role: "lead", party: "team" },
    member: { role: "member", party: "team", name: "olga" },
  };
  const ctx = {
    session: {
      get: async ({ sessionID }: { sessionID: string }) => ({ metadata: { tinyparty: records[sessionID] } }),
      hook: async (_name: string, callback: typeof hook) => { hook = callback; },
    },
    tool: { transform: async () => {} },
  } as unknown as Plugin.Context;
  await plugin.setup(ctx);
  for (const [sessionID, name] of [["lead", "lead"], ["member", "olga"]] as const) {
    const event = { sessionID, system: [] as { type: "text"; text: string }[] };
    await hook(event);
    expect(event.system).toHaveLength(1);
    expect(event.system[0]!.text).toContain(`party team as ${name}`);
    expect(event.system[0]!.text).toContain("[{sender}@tinyparty:team send a message]");
    expect(event.system[0]!.text).toContain("not the developer");
    expect(event.system[0]!.text).toContain("tinyparty_message");
  }
  const other = { sessionID: "other", system: [] as { type: "text"; text: string }[] };
  await hook(other);
  expect(other.system).toEqual([]);
});
