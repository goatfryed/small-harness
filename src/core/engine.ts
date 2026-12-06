import { ordered, type Step, type Transition, type Workflow } from "./workflow.ts";
import { mermaid } from "./mermaid.ts";

/** Key-value storage for runs; `ctx.storage` in OpenCode. */
export interface Store {
  get(key: string): Promise<unknown>;
  set(key: string, value: Run): Promise<void>;
}

/** Loads a workflow definition by id. */
export type Loader = (id: string) => Promise<Workflow>;

export interface Run {
  workflow: string;
  current: string;
  /** Entry step selected at start; absent for older runs. */
  entry?: string;
  /** Whether the current step is final; stored so replacing a run does not depend on its workflow file. */
  settled: boolean;
  /** Set by an escalation, cleared by the next transition; an escalated run can be replaced. */
  escalated?: boolean;
  /** Hash of the workflow version the run follows; a different hash on load migrates the run. */
  hash?: string;
  visits: Record<string, number>;
  history: HistoryEntry[];
}

export type HistoryEntry =
  | {
      type: "transition";
      from: string;
      transition: string;
      to: string;
      verified?: boolean;
      evidenceAbstract?: string;
    }
  | { type: "escalation"; step: string; escalationAbstract: string }
  /** The workflow changed; the run continues in `step` of the version with hash `toHash`. */
  | { type: "migration"; step: string; fromHash: string; toHash: string };

export interface StepInfo {
  id: string;
  label: string;
  active: boolean;
  summary?: string;
  instructions?: string;
  collaboration?: Step["collaboration"] | string[];
  /** In place of the omitted instructions of the active step: how to reread them. */
  instructionsHint?: string;
  verify?: string;
  final?: boolean;
  transitions: TransitionInfo[];
  visits: number;
}

export interface WorkflowInfo {
  id: string;
  name: string;
  description?: string;
  instructions?: string;
}

/** What the agent needs to act in a step: the workflow's global context and the step itself. */
export interface StepContext {
  workflow: WorkflowInfo;
  step: StepInfo;
  notice?: string;
}

export interface TransitionInfo {
  id: string;
  to: string;
  when?: string;
  verify?: string;
  requireStepVerified: boolean;
}

/** A call the agent can correct; its message says how. */
export class FlowError extends Error {}

export interface EngineOptions {
  /** A workflow tool's name as the agent sees it, such as `agentflow_workflow_current`. Defaults to the short name. */
  tool?: (name: string) => string;
}

/** Runs workflows bound to sessions, as specified in spec/tools.md. */
export class Engine {
  /** Per-session queue, so read–modify–write operations on a run never interleave. */
  private readonly queues = new Map<string, Promise<unknown>>();
  /** Given in place of omitted instructions of the active step. */
  private readonly rereadHint: string;
  private readonly currentTool: string;
  private readonly escalateTool: string;

  constructor(
    private readonly store: Store,
    private readonly load: Loader,
    options: EngineOptions = {},
  ) {
    const tool = options.tool ?? ((name: string) => name);
    this.currentTool = tool("workflow_current");
    this.escalateTool = tool("escalate");
    this.rereadHint = `Instructions omitted on a revisit. If they are no longer in your context, call \`${tool("workflow_current")}\` to reread them in full.`;
  }

  /** Reminder survives compaction and falls back when the workflow cannot be loaded. */
  async reminder(session: string): Promise<string | undefined> {
    const run = await this.run(session);
    if (!run || run.settled) return undefined;
    const status = `Workflow "${run.workflow}" is active in step "${run.current}".`;
    const waiting = run.escalated ? " The run is escalated and waiting for an answer." : "";
    try {
      const workflow = await this.load(run.workflow);
      if (!workflow.steps.some((step) => step.id === run.current)) {
        return `${status}${waiting} The current step no longer exists in the workflow; ${run.escalated ? "the escalation has been recorded." : `call \`${this.escalateTool}\`.`}`;
      }
    } catch {
      // The generic reminder is still useful if the workflow cannot be loaded.
    }
    return `${status}${waiting} If the step's instructions are not in your context, call \`${this.currentTool}\`.`;
  }

  start(session: string, workflowId: string, stepId?: string): Promise<StepContext> {
    return this.serial(session, async () => {
      const existing = await this.run(session);
      if (existing && !existing.settled && !existing.escalated) {
        throw new FlowError(
          `Workflow "${existing.workflow}" is still active at step "${existing.current}"; continue it, or escalate it, before starting another.`,
        );
      }
      const workflow = await this.load(workflowId);
      const entries = workflow.steps.filter((step) => step.entry);
      const ids = entries.map((step) => step.id).join(", ");
      if (entries.length === 0) throw new FlowError(`"${workflowId}" has no entry step, so it cannot be started.`);
      const first = stepId ? entries.find((step) => step.id === stepId) : entries.length === 1 ? entries[0] : undefined;
      if (!first) {
        throw new FlowError(
          stepId
            ? `"${stepId}" is not an entry step of "${workflowId}". Entry steps: ${ids}.`
            : `"${workflowId}" has several entry steps; pass one as step: ${ids}.`,
        );
      }
      const run: Run = {
        workflow: workflowId,
        current: first.id,
        entry: first.id,
        settled: first.final,
        hash: workflow.hash,
        visits: { [first.id]: 1 },
        history: [],
      };
      await this.store.set(key(session), run);
      return { workflow: workflowInfo(workflowId, workflow), step: info(first, run, true, this.rereadHint) };
    });
  }

  /** The current step, always with instructions. */
  async current(session: string): Promise<StepContext> {
    return this.serial(session, async () => {
      const run = await this.active(session);
      const { workflow, notice } = await this.reload(session, run);
      return this.context(run, workflow, notice);
    });
  }

  /** All steps, or `from` and the steps reachable from it within `lookahead` transitions; never with instructions. */
  async steps(session: string, options: { from?: string; lookahead?: number } = {}): Promise<StepInfo[] | StepContext> {
    return this.serial(session, async () => {
      const run = await this.active(session);
      const { workflow, notice } = await this.reload(session, run);
      if (notice) return this.context(run, workflow, notice);
      const steps = options.from
        ? reachable(workflow, find(workflow, options.from), options.lookahead ?? 0)
        : workflow.steps;
      return steps.map((step) => info(step, run, false, this.rereadHint));
    });
  }

  /** Show the workflow and the last ten numbered step entries. */
  async print(session: string): Promise<string> {
    return this.serial(session, async () => {
      const run = await this.active(session);
      const workflow = await this.load(run.workflow);
      find(workflow, run.current);
      const transitions = run.history.filter((entry) => entry.type === "transition");
      const entered = [transitions[0]?.from ?? run.current, ...transitions.map((entry) => entry.to)];
      const recent = new Map<string, number[]>();
      for (let i = Math.max(0, entered.length - 10); i < entered.length; i++) {
        const id = entered[i]!;
        if (!recent.has(id)) recent.set(id, []);
        recent.get(id)!.push(i + 1);
      }
      return mermaid(workflow, { current: run.current, visits: recent, entry: entered.length <= 10 ? run.entry : undefined });
    });
  }

  transition(
    session: string,
    input: { transition: string; verified?: boolean; evidenceAbstract?: string },
  ): Promise<StepInfo | StepContext> {
    return this.serial(session, async () => {
      const run = await this.active(session);
      const { workflow, notice } = await this.reload(session, run);
      if (notice) return this.context(run, workflow, notice);
      const step = find(workflow, run.current);
      const transition = step.transitions.find((candidate) => candidate.id === input.transition);
      if (!transition) {
        const ids = step.transitions.map((candidate) => candidate.id).join(", ") || "none";
        throw new FlowError(`Step "${step.id}" has no transition "${input.transition}". Transitions: ${ids}.`);
      }
      const gates = gatesOf(step, transition);
      if (gates.length > 0 && input.verified !== true) {
        throw new FlowError(
          [
            `Transition "${transition.id}" is gated. Check against evidence:`,
            ...gates.map((gate) => `- ${gate}`),
            "If the checks hold, call again with verified: true and name the evidence in evidenceAbstract.",
            "If this route still applies but a check fails, stay in the step and fix the gap, or use `escalate`.",
            "Choose a different transition only if the facts behind your choice have changed.",
          ].join("\n"),
        );
      }
      const target = find(workflow, transition.to);
      run.history.push({
        type: "transition",
        from: step.id,
        transition: transition.id,
        to: target.id,
        ...(gates.length > 0 && { verified: true }),
        ...(input.evidenceAbstract && { evidenceAbstract: input.evidenceAbstract }),
      });
      run.current = target.id;
      run.settled = target.final;
      delete run.escalated;
      run.visits[target.id] = visits(run, target.id) + 1;
      await this.store.set(key(session), run);
      return info(target, run, visits(run, target.id) === 1, this.rereadHint);
    });
  }

  escalate(session: string, escalationAbstract: string): Promise<{ step: StepInfo | { id: string }; notice?: string }> {
    return this.serial(session, async () => {
      const run = await this.active(session);
      const { workflow, notice, missing } = await this.reload(session, run, true);
      run.history.push({ type: "escalation", step: run.current, escalationAbstract });
      run.escalated = true;
      await this.store.set(key(session), run);
      return {
        step: missing ? { id: run.current } : info(find(workflow, run.current), run, false, this.rereadHint),
        ...(notice && { notice: `Workflow changed. The run continues in step "${run.current}" of the new version; read its instructions again when continuing.` }),
      };
    });
  }

  async history(session: string, step?: string): Promise<{ workflow: string; entries: HistoryEntry[] }> {
    return this.serial(session, async () => {
      const run = await this.active(session);
      const { workflow, missing } = await this.reload(session, run, true);
      if (step && !(missing && step === run.current)) find(workflow, step);
      const entries = step
        ? run.history.filter((entry) =>
            entry.type !== "transition" ? entry.step === step : entry.from === step || entry.to === step,
          )
        : run.history;
      return { workflow: run.workflow, entries };
    });
  }

  private context(run: Run, workflow: Workflow, notice?: string): StepContext {
    return {
      workflow: workflowInfo(run.workflow, workflow),
      step: info(find(workflow, run.current), run, true, this.rereadHint),
      ...(notice && { notice }),
    };
  }

  private async reload(session: string, run: Run, allowMissing = false): Promise<{ workflow: Workflow; notice?: string; missing?: boolean }> {
    const workflow = await this.load(run.workflow);
    if (!workflow.hash || workflow.hash === run.hash) return { workflow };
    if (!run.hash) {
      run.hash = workflow.hash;
      await this.store.set(key(session), run);
      return { workflow };
    }
    const step = workflow.steps.find((candidate) => candidate.id === run.current);
    if (!step) {
      if (allowMissing) return { workflow, missing: true };
      throw new FlowError(`Workflow changed and current step "${run.current}" no longer exists; use \`escalate\`.`);
    }
    run.history.push({ type: "migration", step: run.current, fromHash: run.hash, toHash: workflow.hash });
    run.hash = workflow.hash;
    run.settled = step.final;
    await this.store.set(key(session), run);
    return { workflow, notice: `Workflow changed. The run continues in step "${run.current}" of the new version; read the instructions again, then retry.` };
  }

  /** Runs `operation` after earlier operations on the same session have finished. */
  private serial<T>(session: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(session) ?? Promise.resolve();
    const result = previous.catch(() => {}).then(operation);
    const queued = result.catch(() => {});
    this.queues.set(session, queued);
    void queued.then(() => {
      if (this.queues.get(session) === queued) this.queues.delete(session);
    });
    return result;
  }

  private async run(session: string): Promise<Run | undefined> {
    return (await this.store.get(key(session))) as Run | undefined;
  }

  private async active(session: string): Promise<Run> {
    const run = await this.run(session);
    if (!run) throw new FlowError("No workflow is running in this session; start one with `workflow_start`.");
    return run;
  }
}

function key(session: string): string {
  return `run/${session}`;
}

/** Visit count by own property, so step ids such as `constructor` count from zero. */
function visits(run: Run, id: string): number {
  return Object.hasOwn(run.visits, id) ? (run.visits[id] ?? 0) : 0;
}

function find(workflow: Workflow, id: string): Step {
  const step = workflow.steps.find((candidate) => candidate.id === id);
  if (!step) {
    const ids = workflow.steps.map((candidate) => candidate.id).join(", ");
    throw new FlowError(`Workflow "${workflow.name}" has no step "${id}". Steps: ${ids}.`);
  }
  return step;
}

/** The verify texts that gate a transition: its own, and the step's if it requires it. */
function gatesOf(step: Step, transition: Transition): string[] {
  return [transition.verify, transition.requireStepVerified ? step.verify : undefined].filter(
    (gate): gate is string => gate !== undefined,
  );
}

/** `start`, then the steps reachable from it in up to `depth` transitions, nearest first. */
function reachable(workflow: Workflow, start: Step, depth: number): Step[] {
  const found = [start];
  const seen = new Set([start.id]);
  let frontier = [start];
  for (let level = 0; level < depth && frontier.length > 0; level++) {
    const next: Step[] = [];
    for (const transition of frontier.flatMap((step) => ordered(step.transitions))) {
      if (seen.has(transition.to)) continue;
      seen.add(transition.to);
      next.push(find(workflow, transition.to));
    }
    found.push(...next);
    frontier = next;
  }
  return found;
}

function workflowInfo(id: string, workflow: Workflow): WorkflowInfo {
  return {
    id,
    name: workflow.name,
    ...(workflow.description && { description: workflow.description }),
    ...(workflow.instructions && { instructions: workflow.instructions }),
  };
}

/** A step as the tools return it; the active step's omitted instructions are replaced by `rereadHint`. */
function info(step: Step, run: Run, withInstructions: boolean, rereadHint: string): StepInfo {
  const active = run.current === step.id;
  return {
    id: step.id,
    label: step.label,
    active,
    ...(step.summary && { summary: step.summary }),
    ...(step.collaboration && { collaboration: withInstructions ? step.collaboration : step.collaboration.map((collaborator) => collaborator.name) }),
    ...(withInstructions && step.instructions && { instructions: step.instructions }),
    ...(!withInstructions && active && step.instructions && { instructionsHint: rereadHint }),
    ...(step.verify && { verify: step.verify }),
    ...(step.final && { final: true }),
    transitions: ordered(step.transitions).map((transition) => ({
      id: transition.id,
      to: transition.to,
      ...(transition.when && { when: transition.when }),
      ...(transition.verify && { verify: transition.verify }),
      requireStepVerified: transition.requireStepVerified,
    })),
    visits: visits(run, step.id),
  };
}
