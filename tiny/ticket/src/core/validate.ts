import type { Ticket } from "./index.ts";
import { matchesRef } from "./refs.ts";

export type Finding = { path: string; rule: string; severity: "error" | "warning"; message: string };
type Settings = { statuses: Record<string, unknown>; types?: string[] };

function frontmatterFindings(path: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const add = (message: string) => findings.push({ path, rule: "frontmatter", severity: "error", message });
  const match = /^---\r?\n([\s\S]*?)^---(?:\r?\n|$)/m.exec(text);
  let data: unknown;
  try {
    data = match?.index === 0 && Bun.YAML.parse(match[1]!);
  } catch {
    data = null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    add("Missing or unreadable frontmatter");
    return findings;
  }
  const fields = data as Record<string, unknown>;
  for (const field of ["type", "status"]) {
    if (typeof fields[field] !== "string") add(`${field} must be a string`);
  }
  for (const field of ["dependencies", "blocks"]) {
    const value = fields[field];
    if (value !== undefined && (!Array.isArray(value) ||
        !value.every((item) => typeof item === "string" && /^\[\[[^\]]+\.tt\]\]$/.test(item)))) {
      add(`${field} must be a list of ticket wikilinks`);
    }
  }
  return findings;
}

function isInCycle(ticket: Ticket, resolveLink: (key: string) => Ticket[]): boolean {
  const visited = new Set<string>();
  const reachesSelf = (current: Ticket): boolean => {
    if (visited.has(current.key)) return false;
    visited.add(current.key);
    return (current.dependencies ?? []).some(({ key }) => {
      const matches = resolveLink(key);
      return matches.length === 1 && (matches[0] === ticket || reachesSelf(matches[0]!));
    });
  };
  return reachesSelf(ticket);
}

export function validateTickets(
  all: Ticket[], texts: Map<string, string>, config: Settings, refs?: string[],
): { findings: Finding[] } {
  const findings: Finding[] = [];
  const add = (path: string, rule: string, message: string, severity: Finding["severity"] = "error") => {
    findings.push({ path, rule, severity, message });
  };
  const resolveLink = (key: string) => all.filter((ticket) => matchesRef(ticket.key, key));
  for (const ref of refs ?? []) {
    if (!all.some((ticket) => matchesRef(ticket.key, ref))) add(ref, "missing-ticket", `No ticket matches ${ref}`);
  }
  const selected = all.filter((ticket) => !refs || refs.some((ref) => matchesRef(ticket.key, ref)));
  for (const ticket of selected) {
    findings.push(...frontmatterFindings(ticket.path, texts.get(ticket.path)!));
    if (ticket.status !== null && !Object.hasOwn(config.statuses, ticket.status)) {
      add(ticket.path, "unknown-status", `Unknown status: ${ticket.status}`);
    }
    if (ticket.type !== null && config.types && !config.types.includes(ticket.type)) {
      add(ticket.path, "unknown-type", `Unknown type: ${ticket.type}`);
    }
    for (const { key } of [...ticket.dependencies ?? [], ...ticket.blocks ?? []]) {
      const matches = resolveLink(key);
      if (!matches.length) add(ticket.path, "missing-link", `No ticket matches ${key}`);
      else if (matches.length > 1) {
        add(ticket.path, "ambiguous-link", `Ambiguous link ${key}: ${matches.map((t) => t.key).join(", ")}`);
      }
    }
    for (const { key } of ticket.blocks ?? []) {
      const matches = resolveLink(key);
      if (matches.length === 1 && !matches[0]!.dependencies?.some((dep) => resolveLink(dep.key).includes(ticket))) {
        add(ticket.path, "block-without-dependency", `${key} does not depend on ${ticket.key}`, "warning");
      }
    }
    if (isInCycle(ticket, resolveLink)) add(ticket.path, "cycle", "Ticket is part of a dependency cycle");
  }
  return { findings };
}
