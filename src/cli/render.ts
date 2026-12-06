import { ordered, workflowHash, STYLES, type Step, type Transition, type Workflow } from "../core/index.ts";

/** Renders agent instructions for a workflow. `source` is the YAML text, used for the generator hash. */
export function renderMarkdown(workflow: Workflow, source: string): string {
  const sections = [
    frontmatter(workflow, source),
    `# ${workflow.name}`,
    "<!-- Generated from workflow.yaml. Edit the YAML and regenerate instead of editing this file. -->",
    howToFollow(workflow),
    ...(workflow.instructions ? ["## Workflow instructions", "These apply to every step.", workflow.instructions] : []),
    mermaid(workflow),
    "## Steps",
    ...workflow.steps.map((step) => stepSection(step, workflow)),
  ];
  return sections.join("\n\n") + "\n";
}

export const generatorHash = workflowHash;

function frontmatter(workflow: Workflow, source: string): string {
  const lines = ["---", `name: ${yamlScalar(workflow.name)}`];
  if (workflow.description) lines.push("description: |-", indent(workflow.description, "  "));
  lines.push(`generator-hash: ${generatorHash(source)}`, "---");
  return lines.join("\n");
}

function howToFollow(workflow: Workflow): string {
  const lines = [
    "Work through the steps by following their transitions:",
    "",
    "1. Carry out the step's **Instructions**.",
    "2. Choose the first transition under **Next** whose condition holds; otherwise take the default, the one without a condition.",
    "3. Before you take it, check its gates against evidence, such as files, command output, or answers you received:",
    "   the transition's own **Verify first** checks, and the step's **Verify** if the transition requires it.",
    "   If your route applies but a check fails, stay in the step and fix it; if you cannot, report the blocker.",
    "   Choose a different transition only if the facts behind your choice have changed.",
    "4. Entering a **final** step settles the workflow, but your work is done only once you have carried out",
    "   its **Instructions** and delivered the outcome, the step id. If it has transitions, you may continue from it.",
  ];
  const entries = workflow.steps.filter((step) => step.entry);
  if (entries.length > 0) {
    lines.push(
      "",
      "Start:",
      "",
      ...entries.map((step) =>
        step.entry?.label
          ? `- On ${step.entry.label}: start with ${stepRef(step.id, workflow)}.`
          : `- Start with ${stepRef(step.id, workflow)}.`,
      ),
    );
  }
  const finals = workflow.steps.filter((step) => step.final);
  if (finals.length > 0) {
    lines.push("", `Outcomes: ${finals.map((step) => `\`${step.id}\``).join(", ")}.`);
  }
  return lines.join("\n");
}

function mermaid(workflow: Workflow): string {
  // Node ids by position: collision-free, and never a Mermaid keyword such as `end`.
  const index = new Map(workflow.steps.map((step, position) => [step.id, position]));
  const node = (id: string) => `step${index.get(id)}`;
  const entries = workflow.steps.filter((step) => step.entry);
  const priority = ["autonomous", "subagent", "co_work", "human_loop"];
  const stepStyle = (step: Step) => priority[Math.max(0, ...(step.collaboration ?? []).map((c) => priority.indexOf(c.class)))]!;
  const used = new Set([...workflow.steps.map(stepStyle), ...(workflow.steps.some((step) => step.final) ? ["final"] : []), ...(entries.length ? ["entry"] : [])]);
  const styles = { ...STYLES, ...workflow.styles };
  const nodes = [
    ...entries.map((step) => `    entry${index.get(step.id)}(["${label(step.entry?.label ?? "start")}"]):::entry`),
    ...workflow.steps.map((step) => `    ${node(step.id)}${step.final ? `(("${label(step.label)}"))` : `("${label(step.label)}")`}`),
  ];
  const edges = [
    ...entries.map((step) => `    entry${index.get(step.id)} --> ${node(step.id)}`),
    ...workflow.steps.flatMap((step) =>
      ordered(step.transitions).map(
        (transition) => `    ${node(step.id)} -->|"${label(transition.id)}"| ${node(transition.to)}`,
      ),
    ),
  ];
  return [
    "```mermaid",
    "---",
    "config:",
    "    layout: elk",
    "---",
    "flowchart TB",
    ...nodes,
    "",
    ...workflow.steps.flatMap((step) => [`    class ${node(step.id)} ${stepStyle(step)}`, ...(step.final ? [`    class ${node(step.id)} final`] : [])]),
    "",
    ...edges,
    "",
    ...[...priority, "final", "entry"].filter((name) => used.has(name)).map((name) => `    classDef ${name} ${styles[name]}`),
    "```",
  ].join("\n");
}

function stepSection(step: Step, workflow: Workflow): string {
  const parts = [`### ${step.label} (\`${step.id}\`)`];
  if (step.summary) parts.push(step.summary);
  if (step.final) parts.push(`This is a **final** step: entering it settles the workflow with outcome \`${step.id}\`.`);
  if (step.collaboration?.length) {
    parts.push("#### Collaborate with");
    for (const collaborator of step.collaboration) {
      const who = !collaborator.role ? `\`${collaborator.name}\``
        : collaborator.agent && collaborator.agent !== collaborator.name
          ? `subagent \`${collaborator.agent}\` called \`${collaborator.name}\``
          : `subagent \`${collaborator.name}\``;
      const item = `- ${who}${collaborator.model ? ` with model \`${collaborator.model}\`` : ""}${collaborator.prompt ? " using message template" : ""}`;
      if (collaborator.prompt) {
        const fence = "`".repeat(Math.max(3, ...[...collaborator.prompt.matchAll(/`+/g)].map((match) => match[0].length + 1)));
        parts.push(`${item}\n\n${indent(`${fence}\n${collaborator.prompt}\n${fence}`, "  ")}`);
      } else parts.push(item);
    }
  }
  if (step.instructions) parts.push("#### Instructions", step.instructions);
  if (step.verify) {
    const when = step.transitions.some((t) => t.requireStepVerified)
      ? "Check before taking a transition that requires it:"
      : step.final
        ? "For whoever receives the outcome to check:"
        : "Done criteria for this step:";
    parts.push("#### Verify", when, step.verify);
  }
  const only = step.transitions.length === 1;
  if (step.transitions.length) {
    parts.push("#### Next", ordered(step.transitions).map((t) => transitionItem(t, step, workflow, only)).join("\n"));
  }
  return parts.join("\n\n");
}

function transitionItem(transition: Transition, step: Step, workflow: Workflow, only: boolean): string {
  const condition = transition.when ? ` if ${transition.when}` : only ? "" : " *otherwise*";
  const lines = [`- **\`${transition.id}\`**${condition}: continue with ${stepRef(transition.to, workflow)}.`];
  if (step.verify && transition.requireStepVerified) lines.push("  Requires the step's **Verify**.");
  if (transition.verify) lines.push("  Verify first:", indent(transition.verify, "  "));
  return lines.join("\n");
}

function stepRef(id: string, workflow: Workflow): string {
  const step = workflow.steps.find((candidate) => candidate.id === id);
  return `**${step?.label ?? id}** (\`${id}\`)`;
}

/** Text for a quoted Mermaid label: one line, with quotes escaped. */
function label(value: string): string {
  return value.replace(/\s*\n\s*/g, " ").replaceAll('"', "#quot;");
}

/** Always quoted, so names such as "true" or "123" stay strings. */
function yamlScalar(value: string): string {
  return JSON.stringify(value);
}

function indent(value: string, prefix: string): string {
  return value
    .split("\n")
    .map((line) => (line ? prefix + line : line))
    .join("\n");
}
