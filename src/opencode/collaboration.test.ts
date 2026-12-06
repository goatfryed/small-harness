import { expect, test } from "bun:test";
import { Engine, parseWorkflow } from "../core/index.ts";
import { resolveAgents } from "./collaboration.ts";

test("resolves host agents without overriding roles or explicit classes", async () => {
  const original = parseWorkflow(`
name: Test
collaborators:
  named:
    class: co_work
steps:
  start:
    entry: true
    collaboration:
      - worker
      - named
      - {name: local, class: autonomous}
      - {name: explicit, role: subagent}
      - "@developer"
      - unknown
`);
  const resolved = resolveAgents(original, new Set(["worker", "named", "local", "explicit", "@developer"]));
  expect(resolved.steps[0]?.collaboration).toEqual([
    { name: "worker", role: "subagent", agent: "worker", class: "subagent" },
    { name: "named", role: "subagent", agent: "named", class: "co_work" },
    { name: "local", role: "subagent", agent: "local", class: "autonomous" },
    { name: "explicit", role: "subagent", class: "subagent" },
    { name: "@developer", role: "subagent", agent: "@developer", class: "human_loop" },
    { name: "unknown", class: "co_work" },
  ]);
  expect(original.steps[0]?.collaboration?.[0]).toEqual({ name: "worker", class: "co_work" });
  const engine = new Engine({ get: async () => undefined, set: async () => {} }, async () => resolved);
  expect((await engine.start("s", "test")).step.collaboration).toEqual(resolved.steps[0]?.collaboration);
});
