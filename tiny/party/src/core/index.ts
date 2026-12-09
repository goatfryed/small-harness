export type ToolName = "form" | "join" | "message" | "members" | "remove" | "disband";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Metadata = { [key: string]: Json };

/** The slice of OpenCode's session API the party needs; the plugin adapts the real API to it. */
export interface SessionApi {
  create(input: { agent?: string | null; model?: { providerID: string; id: string; variant?: string } | null; title?: string | null; parentID?: string | null; metadata?: Metadata | null; permissions?: unknown }): Promise<{ id: string }>;
  get(input: { sessionID: string }): Promise<{ id: string; agent?: string; metadata?: Metadata }>;
  /** May replace metadata wholesale: callers pass the complete object. */
  update(input: { sessionID: string; metadata?: Metadata }): Promise<void>;
  prompt(input: { sessionID: string; text: string; metadata?: Metadata; delivery?: "steer" | "queue" | null; resume?: boolean | null }): Promise<unknown>;
  synthetic(input: { sessionID: string; text: string; description?: string | null; metadata?: Metadata; delivery?: "steer" | "queue" | null; resume?: boolean | null }): Promise<unknown>;
  status(input: { sessionID: string }): Promise<"idle" | "running" | "blocked">;
}

export interface ToolOptions { sessionID: string }
export class NotImplementedError extends Error { override name = "NotImplementedError" }

type Entry = { name: string; session: string; agent: string };
type Lead = { role: "lead"; party: string; objective?: string; members: Entry[] };
type Member = { role: "member"; party: string; name: string; lead: string };

const joins = new Map<string, Promise<void>>();

async function serializeJoin<T>(sessionID: string, run: () => Promise<T>): Promise<T> {
  const previous = joins.get(sessionID);
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  joins.set(sessionID, current);
  if (previous) await previous;
  try {
    return await run();
  } finally {
    if (joins.get(sessionID) === current) joins.delete(sessionID);
    release();
  }
}

export function createParty(api: SessionApi) {
  async function party(sessionID: string) {
    const caller = await api.get({ sessionID });
    const own = caller.metadata?.tinyparty as Lead | Member | undefined;
    if (!own || (own.role !== "lead" && own.role !== "member")) throw new Error("Session is not in a party");
    const lead = own.role === "lead" ? caller : await api.get({ sessionID: own.lead });
    const record = lead.metadata?.tinyparty as Lead | undefined;
    if (!record || record.role !== "lead" || !Array.isArray(record.members)) throw new Error("Party lead not found");
    const entry = record.members.find((member) => member.session === sessionID);
    if (own.role === "member" && !entry) throw new Error("Session is not in the lead's party");
    return { lead, record, sender: own.role === "lead" ? "lead" : entry!.name };
  }
  async function view(lead: Awaited<ReturnType<SessionApi["get"]>>, record: Lead) {
    const entries = [{ name: "lead", session: lead.id, agent: lead.agent ?? "", role: "lead" as const },
      ...record.members.map((member) => ({ ...member, role: "member" as const }))];
    return { name: record.party, ...(record.objective !== undefined ? { objective: record.objective } : {}),
      members: await Promise.all(entries.map(async (entry) => ({ ...entry, state: await api.status({ sessionID: entry.session }) }))) };
  }
  async function send(sessionID: string, partyName: string, from: string, fromSession: string, to: string, text: string) {
    await api.synthetic({ sessionID, text: `[${from}@tinyparty:${partyName} send a message]\n${text}`,
      description: `${from}@tinyparty:${partyName}`,
      metadata: { tinyparty: { party: partyName, from, fromSession, to } }, delivery: "queue", resume: true });
  }
  async function run(name: ToolName, input: unknown, { sessionID }: ToolOptions): Promise<unknown> {
      if (name === "remove" || name === "disband") throw new NotImplementedError(`tool "${name}" is not implemented`);
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid input");
      const args = input as Record<string, unknown>;
      if (name === "form") {
        if (typeof args.name !== "string" || !args.name || (args.objective !== undefined && typeof args.objective !== "string") || Object.keys(args).some((key) => !["name", "objective"].includes(key))) throw new Error("Invalid input");
        const lead = await api.get({ sessionID });
        if (lead.metadata?.tinyparty) throw new Error("Session already in a party");
        const record: Lead = { role: "lead", party: args.name, ...(args.objective !== undefined ? { objective: args.objective as string } : {}), members: [] };
        await api.update({ sessionID, metadata: { ...lead.metadata, tinyparty: record as unknown as Json } });
        return view(lead, record);
      }
      const { lead, record, sender } = await party(sessionID);
      if (name === "members") {
        if (Object.keys(args).length) throw new Error("Invalid input");
        return view(lead, record);
      }
      if (name === "join") {
        if (sender !== "lead") throw new Error("Only the lead can join members");
        if (typeof args.name !== "string" || !/^(?!(lead|all)$)[a-z][a-z0-9-]*$/.test(args.name) || typeof args.agent !== "string" || typeof args.message !== "string" || (args.title !== undefined && (typeof args.title !== "string" || !args.title)) || Object.keys(args).some((key) => !["name", "agent", "message", "model", "title"].includes(key))) throw new Error("Invalid input");
        if (record.members.some((member) => member.name === args.name)) throw new Error("Member name already exists");
        const model = args.model;
        if (model !== undefined && (!model || typeof model !== "object" || Array.isArray(model) || typeof (model as any).providerID !== "string" || typeof (model as any).id !== "string" || ((model as any).variant !== undefined && typeof (model as any).variant !== "string") || Object.keys(model).some((key) => !["providerID", "id", "variant"].includes(key)))) throw new Error("Invalid model");
        const memberRecord: Member = { role: "member", party: record.party, name: args.name, lead: sessionID };
        const title = `${record.party}/${args.name}${args.title !== undefined ? ` - ${args.title}` : ""}`;
        const created = await api.create({ agent: args.agent, title, ...(model !== undefined ? { model: model as { providerID: string; id: string; variant?: string } } : {}), metadata: { tinyparty: memberRecord as unknown as Json } });
        const entry = { name: args.name, session: created.id, agent: args.agent };
        record.members.push(entry);
        await api.update({ sessionID, metadata: { ...lead.metadata, tinyparty: record as unknown as Json } });
        await api.prompt({ sessionID: created.id, text: `[lead@tinyparty:${record.party} send a message]\nYou joined party ${record.party} as ${args.name}. Messages framed like this come from party members, not the developer; answer them with tinyparty_message.\n${args.message}`,
          metadata: { tinyparty: { party: record.party, from: "lead", fromSession: sessionID, to: args.name } }, delivery: "queue", resume: true });
        return { ...entry, role: "member", state: await api.status({ sessionID: created.id }) };
      }
      if (name === "message") {
        if (typeof args.to !== "string" || typeof args.text !== "string" || !args.text || Object.keys(args).some((key) => !["to", "text"].includes(key))) throw new Error("Invalid input");
        const entries = [{ name: "lead", session: lead.id }, ...record.members];
        const recipients = args.to === "all" ? entries.filter((entry) => entry.session !== sessionID) : entries.filter((entry) => entry.name === args.to);
        if (args.to !== "all" && !recipients.length) throw new Error("Unknown recipient");
        for (const recipient of recipients) await send(recipient.session, record.party, sender, sessionID, args.to, args.text);
        return { delivered: recipients.map((entry) => entry.name) };
      }
      throw new NotImplementedError(`tool "${name}" is not implemented`);
  }
  return {
    runTool(name: ToolName, input: unknown, options: ToolOptions): Promise<unknown> {
      return name === "join" ? serializeJoin(options.sessionID, () => run(name, input, options)) : run(name, input, options);
    },
  };
}
