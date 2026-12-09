import { join, relative, resolve, sep } from "node:path";
import { realpath } from "node:fs/promises";
import { Plugin } from "@opencode/plugin";
import { duplicateCollaborators, Engine, FlowError, parseWorkflow, WorkflowError } from "../core/index.ts";
import { resolveAgents } from "./collaboration.ts";
import startSpec from "../../spec/schemas/tools/workflow_start.json";
import currentSpec from "../../spec/schemas/tools/workflow_current.json";
import stepsSpec from "../../spec/schemas/tools/workflow_steps.json";
import printSpec from "../../spec/schemas/tools/print.json";
import transitionSpec from "../../spec/schemas/tools/workflow_transition.json";
import escalateSpec from "../../spec/schemas/tools/escalate.json";
import historySpec from "../../spec/schemas/tools/history.json";

const NAMESPACE = "agentflow";

/** Workflow ids are path segments of letters, digits, "_" and "-", separated by "/", such as "objective/plan". */
const WORKFLOW_ID = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;

/**
 * Registers the workflow tools from spec/schemas/tools under the `agentflow` namespace.
 * Option `workflows`: a map from workflow id to a workflow.yaml path, relative to the project directory.
 * Mapped ids take precedence over `.agents/workflow/{id}/workflow.yaml`.
 */
export default Plugin.define({
  id: "agentflow",
  async setup(ctx) {
    const root = join(ctx.location.directory, ".agents/workflow");
    const registered = registeredWorkflows(ctx.options.workflows, ctx.location.directory);
    const engine = new Engine(
      {
        get: (key) => ctx.storage.get(key),
        set: (key, value) => ctx.storage.set(key, JSON.parse(JSON.stringify(value))),
      },
      async (id) => {
        const path = registered.get(id) ?? join(root, id, "workflow.yaml");
        if (!registered.has(id) && (!WORKFLOW_ID.test(id) || relative(root, path).startsWith(".."))) {
          throw new FlowError(`Invalid workflow id "${id}": use segments of letters, digits, "_" or "-", separated by "/".`);
        }
        const file = Bun.file(path);
        if (!(await file.exists())) {
          const ids = [...new Set([...registered.keys(), ...(await known(root))])].sort();
          throw new FlowError(
            registered.has(id)
              ? `Workflow "${id}" is registered at ${path}, but the file does not exist.`
              : `No workflow "${id}". Known workflows: ${ids.join(", ") || "none"}.`,
          );
        }
        if (!registered.has(id)) {
          if (!(await contained(root, path))) {
            throw new FlowError(`Workflow "${id}" resolves outside the workflow root.`);
          }
        }
        try {
          const workflow = parseWorkflow(await file.text());
          for (const duplicate of duplicateCollaborators(workflow)) console.warn(`[agentflow] Workflow "${id}": ${duplicate}`);
          const agents = await ctx.agent.list({ location: { directory: ctx.location.directory } });
          return resolveAgents(workflow, new Set(agents.data.map((agent) => agent.id)));
        } catch (error) {
          if (error instanceof WorkflowError) throw new FlowError(`Workflow "${id}" is invalid: ${error.message}`);
          throw error;
        }
      },
      { tool: (name) => `${NAMESPACE}_${name}` },
    );

    await ctx.session.hook("context", async (context) => {
      await addReminder(engine, context);
    });

    await ctx.command.transform((editor) => {
      editor.add({
        name: "flow-print",
        description: "Show this session's workflow diagram.",
        execute: async ({ sessionID, prompt }) => {
          const instruction = "End your response with the current workflow visualization: call agentflow_print and include its output in a mermaid code block.";
          await ctx.session.prompt({ sessionID, text: prompt.text ? `${prompt.text}\n\n${instruction}` : instruction });
        },
      });
    });

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: NAMESPACE,
        description: "Follow a workflow step by step: start it, look at steps, take transitions, and escalate.",
      });
      const options = { namespace: NAMESPACE, codemode: false } as const;

      editor.add({
        ...spec(startSpec),
        options,
        execute: async (raw, context) => {
          const input = raw as { workflow: string; step?: string };
          return result(() => engine.start(context.sessionID, input.workflow, input.step));
        },
      });

      editor.add({
        ...spec(currentSpec),
        options,
        execute: async (_raw, context) => result(() => engine.current(context.sessionID)),
      });

      editor.add({
        ...spec(stepsSpec),
        options,
        execute: async (raw, context) => {
          const input = raw as { from?: string; lookahead?: number };
          return result(() => engine.steps(context.sessionID, input));
        },
      });

      editor.add({
        ...spec(printSpec),
        options,
        execute: async (_raw, context) => {
          try {
            return { content: await engine.print(context.sessionID) };
          } catch (error) {
            if (error instanceof FlowError) throw new Error(prefixed(error.message));
            throw error;
          }
        },
      });

      editor.add({
        ...spec(transitionSpec),
        options,
        execute: async (raw, context) => {
          const input = raw as { transition: string; verified?: boolean; evidenceAbstract?: string };
          return result(() => engine.transition(context.sessionID, input));
        },
      });

      editor.add({
        ...spec(escalateSpec),
        options,
        execute: async (raw, context) => {
          const input = raw as { escalationAbstract: string };
          return result(async () => {
            const escalation = await engine.escalate(context.sessionID, input.escalationAbstract);
            return {
              ...escalation,
              next: "End your turn now. Reply with your escalation: what keeps you from continuing, what you tried, and what you need.",
            };
          });
        },
      });

      editor.add({
        ...spec(historySpec),
        options,
        execute: async (raw, context) => {
          const input = raw as { step?: string };
          return result(() => engine.history(context.sessionID, input.step));
        },
      });
    });
  },
});

/** A reminder failure must not block a session request. */
export async function addReminder(engine: Pick<Engine, "reminder">, context: { sessionID: string; system: { type: "text"; text: string }[] }): Promise<void> {
  try {
    const text = await engine.reminder(context.sessionID);
    if (text) context.system.push({ type: "text", text });
  } catch (error) {
    console.error("[agentflow] Could not add workflow reminder:", error);
  }
}

/** Resolve symlinks before deciding whether an unregistered workflow is inside its root. */
export async function contained(root: string, path: string): Promise<boolean> {
  const [realRoot, realFile] = await Promise.all([realpath(root), realpath(path)]);
  const within = relative(realRoot, realFile);
  return within !== ".." && !within.startsWith(`..${sep}`) && resolve(realRoot, within) === realFile;
}

/** Reads the `workflows` option: id → path, resolved against `directory`. Invalid entries are logged and skipped. */
function registeredWorkflows(option: unknown, directory: string): Map<string, string> {
  const map = new Map<string, string>();
  if (option === undefined) return map;
  if (typeof option !== "object" || option === null || Array.isArray(option)) {
    console.error(`[agentflow] option "workflows" must map workflow ids to workflow.yaml paths; ignored.`);
    return map;
  }
  for (const [id, path] of Object.entries(option)) {
    if (!WORKFLOW_ID.test(id) || typeof path !== "string") {
      console.error(`[agentflow] option "workflows": skipped "${id}"; ids are segments of letters, digits, "_" or "-", paths are text.`);
      continue;
    }
    map.set(id, resolve(directory, path));
  }
  return map;
}

/** Ids of the workflows below `root`, such as "objective/plan". */
async function known(root: string): Promise<string[]> {
  try {
    const ids: string[] = [];
    for await (const path of new Bun.Glob("**/workflow.yaml").scan({ cwd: root })) {
      ids.push(path.slice(0, -"/workflow.yaml".length).split(sep).join("/"));
    }
    return ids.sort();
  } catch {
    return [];
  }
}

/** Maps a tool file from spec/schemas/tools to an OpenCode tool definition: short name, description, input schema. */
function spec(tool: { name: string; description: string; inputSchema: object }) {
  return { name: tool.name, description: prefixed(tool.description), input: tool.inputSchema as Record<string, unknown> };
}

/** Qualifies explicit tool references without changing ordinary words like "escalate" or "history". */
function prefixed(text: string): string {
  return text.replace(
    /`(workflow_start|workflow_current|workflow_steps|workflow_transition|escalate|history|print)`/g,
    `\`${NAMESPACE}_$1\``,
  );
}

/**
 * Returns the value as JSON text, and turns flow errors into errors the model sees.
 * The public plugin API does not export Tool.Error, so a plain error is thrown; check its delivery in a live trial.
 */
async function result(run: () => Promise<unknown>): Promise<{ content: string }> {
  try {
    return { content: JSON.stringify(await run(), null, 2) };
  } catch (error) {
    if (error instanceof FlowError) throw new Error(prefixed(error.message));
    throw error;
  }
}
