export type ToolName = "form" | "join" | "message" | "members" | "remove" | "disband";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Metadata = { [key: string]: Json };

/** The slice of OpenCode's session API the party needs; the plugin adapts the real API to it. */
export interface SessionApi {
  create(input: {
    agent?: string | null;
    model?: { providerID: string; id: string; variant?: string } | null;
    title?: string | null;
    parentID?: string | null;
    metadata?: Metadata | null;
    permissions?: unknown;
  }): Promise<{ id: string }>;
  get(input: { sessionID: string }): Promise<{ id: string; agent?: string; metadata?: Metadata }>;
  /** May replace metadata wholesale: callers pass the complete object. */
  update(input: { sessionID: string; metadata?: Metadata }): Promise<void>;
  prompt(input: { sessionID: string; text: string; metadata?: Metadata; delivery?: "steer" | "queue" | null; resume?: boolean | null }): Promise<unknown>;
  synthetic(input: { sessionID: string; text: string; description?: string | null; metadata?: Metadata; delivery?: "steer" | "queue" | null; resume?: boolean | null }): Promise<unknown>;
  status(input: { sessionID: string }): Promise<"idle" | "running" | "blocked">;
}

export interface ToolOptions {
  /** The session calling the tool. */
  sessionID: string;
}

export class NotImplementedError extends Error {
  override name = "NotImplementedError";
}

export function createParty(_api: SessionApi) {
  return {
    /** Resolves to output matching the tool's `outputSchema`; a tool failure rejects with an `Error`. */
    async runTool(name: ToolName, _input: unknown, _options: ToolOptions): Promise<unknown> {
      throw new NotImplementedError(`tool "${name}" is not implemented`);
    },
  };
}
