import { createHash } from "node:crypto";

export const STYLES: Record<string, string> = {
  autonomous: "fill:#1B3029,stroke:#2D936C,stroke-width:2px",
  subagent: "fill:#1E2D3C,stroke:#6495C4,stroke-width:2px",
  "co-work": "fill:#352719,stroke:#FF850A,stroke-width:2px",
  "human-in-the-loop": "fill:#301B22,stroke:#B83A48,stroke-width:2px",
  final: "stroke-width:6px,stroke-dasharray:7 4",
  entry: "fill:#1A1A1A,stroke:#777D89",
};

export type CollaborationClass = "autonomous" | "subagent" | "co-work" | "human-in-the-loop";
export interface Collaborator {
  type: "role" | "subagent";
  name: string;
  class: CollaborationClass;
  prompt?: string;
  model?: string;
}
type CollaboratorFields = Partial<Omit<Collaborator, "name">>;
const DEFAULTS: Record<string, CollaboratorFields> = {
  "@developer": { type: "role", class: "human-in-the-loop" },
  "@user": { type: "role", class: "human-in-the-loop" },
  "@requester": { type: "role", class: "co-work" },
  "@parent": { type: "role", class: "co-work" },
};

export interface Workflow {
  name: string;
  /** Short hash of the canonical parsed workflow; tells a run whether its workflow changed. */
  hash?: string;
  description?: string;
  /** Instructions that apply to the whole workflow; always given with the current step. */
  instructions?: string;
  styles?: Record<string, string>;
  collaborators?: Record<string, CollaboratorFields>;
  steps: Step[];
}

export interface Step {
  id: string;
  label: string;
  /** Set when the workflow can start here; `label` names the trigger, if given. */
  entry?: { label?: string };
  /** Entering this step settles the workflow; the step id is the outcome. */
  final: boolean;
  /** The gist of the step; always shown. */
  summary?: string;
  /** Full instructions; shown on the first visit and on request. */
  instructions?: string;
  collaboration?: Collaborator[];
  /**
   * Done criteria: gate for transitions that require it, by default the default transition; may be repeated for confirmation.
   * On a final step without such transitions, advisory for whoever receives the outcome.
   */
  verify?: string;
  transitions: Transition[];
}

export interface Transition {
  /** The transition's key in the YAML. */
  id: string;
  /** Id of a step. */
  to: string;
  /** Clause completing "if …"; a transition without one is the default. */
  when?: string;
  /** Gate that applies only to this transition. */
  verify?: string;
  /** Whether the step's `verify` gates this transition; defaults to true for the default transition. */
  requireStepVerified: boolean;
}

/** Conditional transitions first, in their YAML order; the default last. */
export function ordered(transitions: Transition[]): Transition[] {
  return [...transitions.filter((t) => t.when), ...transitions.filter((t) => !t.when)];
}

/** Short hash of source text, used by exports to detect stale Markdown. */
export function workflowHash(source: string): string {
  return createHash("sha256").update(source).digest("hex").slice(0, 12);
}

/** Input the converter cannot turn into working output. */
export class WorkflowError extends Error {}

/** Ids end up in the Mermaid graph, which breaks on spaces and symbols. */
const ID = /^[A-Za-z][\w-]*$/;

type Data = Record<string, unknown>;

export function parseWorkflow(source: string): Workflow {
  const data = record(Bun.YAML.parse(source), "workflow");

  const collaborators = data.collaborators == null ? undefined : Object.fromEntries(
    Object.entries(record(data.collaborators, "collaborators")).map(([name, value]) => {
      const fields = parseCollaborator(value, `collaborators.${name}`, false);
      if ((fields.type ?? (Object.hasOwn(DEFAULTS, name) ? DEFAULTS[name]?.type : undefined) ?? "role") === "role" && fields.model !== undefined) {
        throw new WorkflowError(`collaborators.${name}.model: not allowed on a role`);
      }
      return [name, fields];
    }),
  );
  const workflow: Workflow = {
    name: required(text(data.name, "name"), "name"),
    description: text(data.description, "description"),
    instructions: text(data.instructions, "instructions"),
    styles: data.styles == null ? undefined : Object.fromEntries(
      Object.entries(record(data.styles, "styles")).map(([id, value]) => {
        if (typeof value === "string" && /[\r\n;`]/.test(value)) {
          throw new WorkflowError(`styles.${id}: must be one line without semicolons or backticks`);
        }
        return [id, required(text(value, `styles.${id}`), `styles.${id}`)];
      }),
    ),
    collaborators,
    steps: Object.entries(record(data.steps ?? {}, "steps")).map(([id, value]) => parseStep(id, value, collaborators)),
  };
  validate(workflow);
  workflow.hash = workflowHash(JSON.stringify(workflow, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value,
  ));
  return workflow;
}

function parseStep(id: string, value: unknown, collaborators?: Record<string, CollaboratorFields>): Step {
  const path = `steps.${id}`;
  const data = record(value ?? {}, path);
  return {
    id,
    label: text(data.label, `${path}.label`) ?? id,
    entry: parseEntry(data.entry, `${path}.entry`),
    final: flag(data.final, `${path}.final`),
    summary: text(data.summary, `${path}.summary`),
    instructions: text(data.instructions, `${path}.instructions`),
    collaboration: parseCollaboration(data.collaboration, `${path}.collaboration`, collaborators),
    verify: text(data.verify, `${path}.verify`),
    transitions: Object.entries(record(data.transitions ?? {}, `${path}.transitions`)).map(([key, value]) =>
      parseTransition(key, value, `${path}.transitions.${key}`),
    ),
  };
}

function parseCollaborator(value: unknown, path: string, named: boolean): CollaboratorFields & { name?: string } {
  const data = record(value, path);
  for (const key of Object.keys(data)) {
    if (!["type", "prompt", "class", "model", ...(named ? ["name"] : [])].includes(key)) {
      throw new WorkflowError(`${path}.${key}: unknown collaborator key`);
    }
  }
  const type = text(data.type, `${path}.type`);
  const klass = text(data.class, `${path}.class`);
  if (type && type !== "role" && type !== "subagent") throw new WorkflowError(`${path}.type: expected role or subagent`);
  if (klass && !["autonomous", "subagent", "co-work", "human-in-the-loop"].includes(klass)) {
    throw new WorkflowError(`${path}.class: invalid collaboration class`);
  }
  if (type === "role" && data.model != null) throw new WorkflowError(`${path}.model: not allowed on a role`);
  return {
    ...(named && { name: required(text(data.name, `${path}.name`), `${path}.name`) }),
    ...(type && { type: type as Collaborator["type"] }),
    ...(klass && { class: klass as CollaborationClass }),
    ...(data.prompt != null && { prompt: required(text(data.prompt, `${path}.prompt`), `${path}.prompt`) }),
    ...(data.model != null && { model: required(text(data.model, `${path}.model`), `${path}.model`) }),
  };
}

function parseCollaboration(value: unknown, path: string, collaborators?: Record<string, CollaboratorFields>): Collaborator[] | undefined {
  if (value == null) return undefined;
  if (!Array.isArray(value)) throw new WorkflowError(`${path}: expected an array`);
  return value.map((item, index) => {
    const itemPath = `${path}.${index}`;
    const local = typeof item === "string" ? { name: required(text(item, itemPath), itemPath) } : parseCollaborator(item, itemPath, true);
    const name = local.name!;
    const merged = { ...(Object.hasOwn(DEFAULTS, name) ? DEFAULTS[name] : {}), ...(collaborators && Object.hasOwn(collaborators, name) ? collaborators[name] : {}), ...local };
    const type = merged.type ?? "role";
    if (type === "role" && merged.model !== undefined) throw new WorkflowError(`${itemPath}.model: not allowed on a role`);
    return { type, name, class: merged.class ?? (type === "subagent" ? "subagent" : "co-work"), ...(merged.prompt && { prompt: merged.prompt }), ...(merged.model && { model: merged.model }) };
  });
}
/** `true` or a label marks an entry; `false` or nothing does not. */
function parseEntry(value: unknown, path: string): Step["entry"] {
  if (typeof value === "string") return { label: text(value, path) };
  return flag(value, path) ? {} : undefined;
}

function parseTransition(id: string, value: unknown, path: string): Transition {
  if (typeof value === "string") return { id, to: value, requireStepVerified: true };
  const data = record(value ?? {}, path);
  const when = text(data.when, `${path}.when`);
  const require = data["require-step-verified"];
  return {
    id,
    to: text(data.to, `${path}.to`) ?? id,
    when,
    verify: text(data.verify, `${path}.verify`),
    requireStepVerified: require == null ? !when : flag(require, `${path}.require-step-verified`),
  };
}

/** Only checks what would otherwise produce broken output; design choices are left to the author. */
function validate(workflow: Workflow): void {
  const stepIds = new Set(workflow.steps.map((step) => step.id));

  for (const id of Object.keys(workflow.styles ?? {})) {
    if (!ID.test(id)) throw new WorkflowError(`invalid style "${id}": use letters, digits, "_" or "-"`);
  }
  for (const id of stepIds) {
    if (!ID.test(id)) throw new WorkflowError(`invalid id "${id}": use letters, digits, "_" or "-"`);
  }
  for (const step of workflow.steps) {
    for (const transition of step.transitions) {
      if (!stepIds.has(transition.to)) {
        throw new WorkflowError(`steps.${step.id}.transitions.${transition.id}: no step "${transition.to}"`);
      }
    }
  }
}

function record(value: unknown, path: string): Data {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new WorkflowError(`${path}: expected a mapping`);
  }
  return value as Data;
}

function flag(value: unknown, path: string): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== "boolean") throw new WorkflowError(`${path}: expected true or false`);
  return value;
}

function text(value: unknown, path: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new WorkflowError(`${path}: expected text`);
  return value.trim() || undefined;
}

function required<T>(value: T | undefined, path: string): T {
  if (value === undefined) throw new WorkflowError(`${path}: required`);
  return value;
}
