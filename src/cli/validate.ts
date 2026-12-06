import Ajv2020 from "ajv/dist/2020.js";
import { parseWorkflow, WorkflowError, type Workflow } from "../core/index.ts";
import schema from "../../spec/schemas/workflow.schema.json";

const matchesSchema = new Ajv2020({ allErrors: true, strict: false }).compile(schema);

/**
 * Checks a workflow.yaml against the JSON Schema, the parser's rules, and whether it can be run as specified.
 * Returns the problems found; an empty list means the workflow is valid.
 * `agentflow export` stays lenient and only applies the parser's rules.
 */
export function validate(source: string, agents?: ReadonlySet<string>): string[] {
  let data: unknown;
  try {
    data = Bun.YAML.parse(source);
  } catch (error) {
    return [`invalid YAML: ${(error as Error).message}`];
  }

  const problems = matchesSchema(data)
    ? []
    : (matchesSchema.errors ?? []).map((error) => `${path(error.instancePath)}: ${error.message}`);
  try {
    problems.push(...runnable(parseWorkflow(source, { agents })));
  } catch (error) {
    if (!(error instanceof WorkflowError)) throw error;
    problems.push(error.message);
  }
  return [...new Set(problems)];
}

export function warnings(source: string, agents: ReadonlySet<string>): string[] {
  const workflow = parseWorkflow(source, { agents });
  const data = Bun.YAML.parse(source) as { steps?: Record<string, { collaboration?: unknown[] }> };
  return workflow.steps.flatMap((step) => (data.steps?.[step.id]?.collaboration ?? []).flatMap((item, index) =>
    typeof item === "string" && !item.startsWith("@") && !step.collaboration?.[index]?.role
      ? [`steps.${step.id}.collaboration.${index}: "${item}" is not in the agent catalog; use @ for non-subagent collaborators`]
      : [],
  ));
}

/** Problems that keep the workflow from being started or routed unambiguously. */
function runnable(workflow: Workflow): string[] {
  const problems: string[] = [];
  if (!workflow.steps.some((step) => step.entry)) {
    problems.push("steps: no step is marked as entry, so the workflow cannot be started");
  }
  for (const step of workflow.steps) {
    const defaults = step.transitions.filter((transition) => !transition.when);
    if (defaults.length > 1) {
      problems.push(
        `steps.${step.id}.transitions: ${defaults.length} transitions without "when" (${defaults.map((t) => t.id).join(", ")}); a step can have one default`,
      );
    }
  }
  return problems;
}

/** "/steps/act/transitions/next" → "steps.act.transitions.next" */
function path(pointer: string): string {
  return pointer ? pointer.slice(1).split("/").join(".") : "workflow";
}
