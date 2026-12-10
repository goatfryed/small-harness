import type { Ticket } from "./index.ts";
import { isFullWikilink, matchesRef } from "./refs.ts";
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
    if (Object.hasOwn(fields, field)) findings.push({
      path, rule: "unknown-field", severity: "error", message: `Unknown field: ${field}`,
    });
  }
  const blockedBy = fields["blocked-by"];
  if (blockedBy !== undefined && (!Array.isArray(blockedBy) ||
      !blockedBy.every(isFullWikilink))) {
    add("blocked-by must be a list of ticket wikilinks");
  }
  return findings;
}

function linkFindings(ticket: Ticket, resolveLink: (key: string) => Ticket[]): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: string, message: string, severity: Finding["severity"] = "error") => {
    findings.push({ path: ticket.path, rule, severity, message });
  };

  for (const { key } of ticket.blockedBy ?? []) {
    const matches = resolveLink(key);
    if (!matches.length) add("missing-link", `No ticket matches ${key}`);
    else if (matches.length > 1) {
      add("ambiguous-link", `Ambiguous link ${key}: ${matches.map((t) => t.key).join(", ")}`);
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
  return findings;
}

export function validateTickets(
  all: Ticket[], texts: Map<string, string>, config: Settings, refs?: string[],
): { findings: Finding[] } {
  const resolveLink = (key: string) => all.filter((ticket) => ticket.key === key);
  const findings: Finding[] = [];

  for (const ref of refs ?? []) {
    if (!all.some((ticket) => matchesRef(ticket.key, ref))) {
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
