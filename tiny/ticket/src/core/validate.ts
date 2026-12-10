import type { Ticket } from "./index.ts";
import { matchesRef } from "./refs.ts";
import { hierarchy } from "./hierarchy.ts";

export type Finding = { path: string; rule: string; severity: "error" | "warning"; message: string };
type Settings = { statuses: Record<string, unknown>; types?: string[]; index?: string[] };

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

function linkFindings(ticket: Ticket, resolveLink: (key: string) => Ticket[]): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: string, message: string, severity: Finding["severity"] = "error") => {
    findings.push({ path: ticket.path, rule, severity, message });
  };

  for (const { key } of [...ticket.dependencies ?? [], ...ticket.blocks ?? []]) {
    const matches = resolveLink(key);
    if (!matches.length) add("missing-link", `No ticket matches ${key}`);
    else if (matches.length > 1) {
      add("ambiguous-link", `Ambiguous link ${key}: ${matches.map((t) => t.key).join(", ")}`);
    }
  }

  for (const { key } of ticket.blocks ?? []) {
    const matches = resolveLink(key);
    if (matches.length === 1 && !matches[0]!.dependencies?.some((dep) => resolveLink(dep.key).includes(ticket))) {
      add("block-without-dependency", `${key} does not depend on ${ticket.key}`, "warning");
    }
  }
  return findings;
}

function ticketFindings(
  ticket: Ticket, text: string, config: Settings, resolveLink: (key: string) => Ticket[],
): Finding[] {
  const findings = frontmatterFindings(ticket.path, text);

  if (ticket.status !== null && !Object.hasOwn(config.statuses, ticket.status)) {
    findings.push({ path: ticket.path, rule: "unknown-status", severity: "error", message: `Unknown status: ${ticket.status}` });
  }
  if (ticket.type !== null && config.types && !config.types.includes(ticket.type)) {
    findings.push({ path: ticket.path, rule: "unknown-type", severity: "error", message: `Unknown type: ${ticket.type}` });
  }

  findings.push(...linkFindings(ticket, resolveLink));
  if (isInCycle(ticket, resolveLink)) {
    findings.push({ path: ticket.path, rule: "cycle", severity: "error", message: "Ticket is part of a dependency cycle" });
  }
  return findings;
}

export function validateTickets(
  all: Ticket[], texts: Map<string, string>, config: Settings, refs?: string[],
): { findings: Finding[] } {
  const resolveLink = (key: string) => all.filter((ticket) => matchesRef(ticket.key, key));
  const findings: Finding[] = [];

  for (const ref of refs ?? []) {
    if (!resolveLink(ref).length) {
      findings.push({ path: ref, rule: "missing-ticket", severity: "error", message: `No ticket matches ${ref}` });
    }
  }

  const selected = all.filter((ticket) => !refs || refs.some((ref) => matchesRef(ticket.key, ref)));
  const selectedKeys = new Set(selected.map((ticket) => ticket.key));
  for (const { folder, candidates } of hierarchy(all, config.index ?? []).conflicts) {
    for (const ticket of candidates) {
      if (selectedKeys.has(ticket.key)) findings.push({
        path: ticket.path, rule: "index-conflict", severity: "warning",
        message: `Multiple index tickets for ${folder}: ${candidates.map((item) => item.key).join(", ")}; ${candidates[0]!.key} wins`,
      });
    }
  }
  for (const ticket of selected) {
    findings.push(...ticketFindings(ticket, texts.get(ticket.path)!, config, resolveLink));
  }

  return { findings };
}
