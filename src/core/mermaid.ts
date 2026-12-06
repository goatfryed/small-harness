import { ordered, STYLES, type Step, type Workflow } from "./workflow.ts";

/** Render the graph, optionally marking a run's current and recent steps. */
export function mermaid(workflow: Workflow, run?: { current: string; visits: ReadonlyMap<string, number[]>; entry?: string }): string {
  const index = new Map(workflow.steps.map((step, position) => [step.id, position]));
  const node = (id: string) => `step${index.get(id)}`;
  const entries = workflow.steps.filter((step) => step.entry);
  const priority = ["autonomous", "subagent", "co_work", "human_loop"];
  const stepStyle = (step: Step) => priority[Math.max(0, ...(step.collaboration ?? []).map((c) => priority.indexOf(c.class)))]!;
  const used = new Set([...workflow.steps.map(stepStyle), ...(workflow.steps.some((step) => step.final) ? ["final"] : []), ...(entries.length ? ["entry"] : []), ...(run ? ["current"] : [])]);
  const styles: Record<string, string> = { ...STYLES, ...workflow.styles, current: "fill:#30243B,stroke:#A78BCA,stroke-width:2px" };
  const nodes = [
    ...entries.map((step) => `    entry${index.get(step.id)}(["${label(step.entry?.label ?? "start")}${run?.entry === step.id ? "<br>0" : ""}"]):::entry`),
    ...workflow.steps.map((step) => {
      const visits = run?.visits.get(step.id);
      const text = `${label(step.label)}${visits?.length ? `<br>${visits.join(",")}` : ""}`;
      return `    ${node(step.id)}${step.final ? `(["${text}"])` : `("${text}")`}`;
    }),
  ];
  const edges = [
    ...entries.map((step) => `    entry${index.get(step.id)} --> ${node(step.id)}`),
    ...workflow.steps.flatMap((step) =>
      ordered(step.transitions).map((transition) => `    ${node(step.id)} -->|"${label(transition.id)}"| ${node(transition.to)}`),
    ),
  ];
  return [
    "---",
    "config:",
    "    layout: elk",
    "---",
    "flowchart TB",
    ...nodes,
    "",
    ...workflow.steps.flatMap((step) => [
      `    class ${node(step.id)} ${stepStyle(step)}`,
      ...(run?.current === step.id ? [`    class ${node(step.id)} current`] : []),
      ...(step.final ? [`    class ${node(step.id)} final`] : []),
    ]),
    "",
    ...edges,
    "",
    ...[...priority, "current", "final", "entry"].filter((name) => used.has(name)).map((name) => `    classDef ${name} ${styles[name]}`),
  ].join("\n");
}

function label(value: string): string {
  return value.replace(/\s*\n\s*/g, " ").replaceAll('"', "#quot;");
}
