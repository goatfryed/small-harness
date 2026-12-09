// Tests call party tools by name as a given session, through `createParty` from the core,
// against an in-memory fake of the OpenCode session API. The plugin wires the same core to the real API.
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { createParty, NotImplementedError, type SessionApi, type ToolName } from "../../src/core/index.ts";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface FakeSession {
  id: string;
  agent?: string;
  model?: { providerID: string; id: string; variant?: string };
  title?: string;
  parentID?: string;
  metadata: Record<string, Json>;
  permissions?: unknown;
  status: "idle" | "running" | "blocked";
}

export interface Delivery {
  kind: "prompt" | "synthetic";
  sessionID: string;
  text: string;
  description?: string;
  metadata?: Record<string, Json>;
  delivery?: "steer" | "queue" | null;
  resume?: boolean | null;
}

export class FakeOpenCode implements SessionApi {
  sessions = new Map<string, FakeSession>();
  deliveries: Delivery[] = [];
  private next = 1;

  /** A session that exists before the party, such as the one calling `form`. */
  session(agent = "ani"): string {
    const id = `ses_${this.next++}`;
    this.sessions.set(id, { id, agent, metadata: {}, status: "running" });
    return id;
  }

  async create(input: Parameters<SessionApi["create"]>[0]) {
    const id = `ses_${this.next++}`;
    this.sessions.set(id, {
      id,
      agent: input.agent ?? undefined,
      model: input.model ?? undefined,
      title: input.title ?? undefined,
      parentID: input.parentID ?? undefined,
      metadata: { ...(input.metadata ?? {}) } as Record<string, Json>,
      permissions: input.permissions ?? undefined,
      status: "idle",
    });
    return { id };
  }

  async get(input: { sessionID: string }) {
    const s = this.sessions.get(input.sessionID);
    if (!s) throw new Error(`session not found: ${input.sessionID}`);
    return { id: s.id, agent: s.agent, metadata: structuredClone(s.metadata), status: s.status };
  }

  async update(input: { sessionID: string; metadata?: Record<string, Json> }) {
    const s = this.sessions.get(input.sessionID);
    if (!s) throw new Error(`session not found: ${input.sessionID}`);
    // Replaces metadata wholesale, the stricter of the two possible OpenCode behaviors.
    if (input.metadata) s.metadata = structuredClone(input.metadata);
  }

  async prompt(input: Parameters<SessionApi["prompt"]>[0]) {
    this.deliveries.push({ kind: "prompt", sessionID: input.sessionID, text: input.text, metadata: input.metadata as never, delivery: input.delivery, resume: input.resume });
  }

  async synthetic(input: Parameters<SessionApi["synthetic"]>[0]) {
    if (!this.sessions.has(input.sessionID)) throw new Error(`session not found: ${input.sessionID}`);
    this.deliveries.push({ kind: "synthetic", ...input } as Delivery);
  }

  async status(input: { sessionID: string }) {
    return this.sessions.get(input.sessionID)?.status ?? "idle";
  }
}

export function partyTools(api: FakeOpenCode) {
  const party = createParty(api);
  return (sessionID: string) =>
    (name: ToolName, input: unknown = {}): Promise<any> => party.runTool(name, input, { sessionID });
}

// "Not implemented" must not pass as an expected tool error.
export async function toolError(call: Promise<unknown>): Promise<Error> {
  try {
    await call;
  } catch (error) {
    if (error instanceof NotImplementedError) throw error;
    if (!(error instanceof Error)) throw new Error(`tool rejected with a non-Error: ${String(error)}`);
    return error;
  }
  throw new Error("expected the tool call to fail, but it succeeded");
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
const schemaDir = join(import.meta.dir, "../../spec/schemas/tools");
for (const shared of ["member.schema.json", "party.schema.json"]) {
  ajv.addSchema(await Bun.file(join(schemaDir, shared)).json(), shared);
}

export async function outputErrors(name: ToolName, output: unknown): Promise<unknown[]> {
  const tool = await Bun.file(join(schemaDir, `${name}.json`)).json();
  const validate = ajv.compile(tool.outputSchema);
  return validate(output) ? [] : (validate.errors ?? []);
}
