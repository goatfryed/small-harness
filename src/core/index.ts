export type ToolName = "query" | "update" | "assign" | "link" | "create" | "check";

export interface ToolOptions {
  /** Where the configuration is read; keys and paths are relative to it. */
  cwd: string;
}

export class NotImplementedError extends Error {
  override name = "NotImplementedError";
}

/** Resolves to output matching the tool's `outputSchema`; a tool failure rejects with an `Error`. */
export async function runTool(name: ToolName, _input: unknown, _options: ToolOptions): Promise<unknown> {
  throw new NotImplementedError(`tool "${name}" is not implemented`);
}
