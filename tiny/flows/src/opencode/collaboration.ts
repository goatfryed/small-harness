import { explicitClass, type Workflow } from "../core/workflow.ts";

/** Resolve host agent names without changing explicit roles or diagram classes. */
export function resolveAgents(workflow: Workflow, agents: ReadonlySet<string>): Workflow {
  return {
    ...workflow,
    steps: workflow.steps.map((step) => ({
      ...step,
      collaboration: step.collaboration?.map((collaborator) =>
        !collaborator.role && agents.has(collaborator.name)
          ? {
              ...collaborator,
              role: "subagent" as const,
              agent: collaborator.name,
              class: collaborator[explicitClass] ? collaborator.class : "subagent" as const,
            }
          : collaborator,
      ),
    })),
  };
}
