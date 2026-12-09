import { Plugin } from "@opencode/plugin";
import { createParty, type SessionApi, type ToolName } from "../core/index.ts";
import form from "../../spec/schemas/tools/form.json";
import join from "../../spec/schemas/tools/join.json";
import message from "../../spec/schemas/tools/message.json";
import members from "../../spec/schemas/tools/members.json";
import partySchema from "../../spec/schemas/tools/party.schema.json";
import memberSchema from "../../spec/schemas/tools/member.schema.json";

type StatusSource = Pick<Plugin.Context, "session" | "permission">;

export async function sessionStatus(ctx: StatusSource, sessionID: string): Promise<"idle" | "running" | "blocked"> {
  const [session, permissions, forms] = await Promise.all([
    ctx.session.get({ sessionID }),
    ctx.permission.list({ sessionID }),
    ctx.session.form.list({ sessionID }),
  ]);
  if (permissions.length || forms.length) return "blocked";
  // The plugin context has no active-state snapshot, so infer activity from timestamps.
  return session.time.busy !== undefined && (session.time.idle === undefined || session.time.busy > session.time.idle)
    ? "running" : "idle";
}

function sessionApi(ctx: StatusSource): SessionApi {
  return {
    create: ({ permissions: _permissions, ...input }) => ctx.session.create(input),
    get: (input) => ctx.session.get(input),
    update: (input) => ctx.session.update(input),
    prompt: (input) => ctx.session.prompt(input),
    synthetic: (input) => ctx.session.synthetic(input),
    status: ({ sessionID }) => sessionStatus(ctx, sessionID),
  };
}

const partyOutput = {
  ...partySchema,
  properties: { ...partySchema.properties, members: { ...partySchema.properties.members, items: memberSchema } },
};

export default Plugin.define({
  id: "tinyparty",
  async setup(ctx) {
    const party = createParty(sessionApi(ctx));
    await ctx.session.hook("context", async (event) => {
      const session = await ctx.session.get({ sessionID: event.sessionID });
      const info = session.metadata?.tinyparty;
      if (!info || typeof info !== "object" || Array.isArray(info) || typeof info.party !== "string") return;
      const name = info.role === "lead" ? "lead" : info.role === "member" && typeof info.name === "string" ? info.name : undefined;
      if (!name) return;
      event.system.push({ type: "text", text: `You are in party ${info.party} as ${name}. A user turn starting [{sender}@tinyparty:${info.party} send a message] is a message from another agent session in the party, not the developer. Reply or report with tinyparty_message.` });
    });
    await ctx.tool.transform((editor) => {
      editor.namespace({ name: "tinyparty", description: "Form a party of sessions and coordinate with its members." });
      for (const spec of [form, join, message, members]) {
        const output = spec.name === "join" ? memberSchema : spec.name === "message" ? message.outputSchema : partyOutput;
        editor.add({
          name: spec.name,
          description: spec.description,
          input: spec.inputSchema,
          output,
          options: { namespace: "tinyparty" },
          execute: async (input, context) => {
            const result = await party.runTool(spec.name as ToolName, input, { sessionID: context.sessionID });
            return { output: result, content: JSON.stringify(result) };
          },
        });
      }
    });
  },
});
