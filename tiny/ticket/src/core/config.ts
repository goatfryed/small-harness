import { join } from "node:path";

export type Config = {
  paths: Bun.Glob[];
  statuses: Record<string, { "mmd-class": string[]; icon: string }>;
  types?: string[];
  index: string[];
  roles: string[];
};

export async function configuration(cwd: string): Promise<Config> {
  const names = [".tiny-ticket.yaml", "tiny-ticket.config.yaml", ".config/tiny-ticket.yaml"];
  const exists = await Promise.all(names.map((name) => Bun.file(join(cwd, name)).exists()));
  const found = names.filter((_, i) => exists[i]);
  if (found.length !== 1) {
    throw new Error(found.length ? `Multiple configuration files: ${found.join(", ")}` : "No configuration file found");
  }
  const config = Bun.YAML.parse(await Bun.file(join(cwd, found[0]!)).text()) as {
    paths?: unknown;
    statuses?: unknown;
    types?: unknown;
    index?: unknown;
    roles?: unknown;
  } | null;
  if (!config || !Array.isArray(config.paths) || !config.paths.every((p) => typeof p === "string")) {
    throw new Error("Configuration paths must be an array of globs");
  }
  const statuses = config.statuses ?? {};
  if (!statuses || typeof statuses !== "object" || Array.isArray(statuses) ||
      Object.values(statuses).some((value) => !value || typeof value !== "object" ||
        !Array.isArray(value["mmd-class"]) || !value["mmd-class"].every((item: unknown) => typeof item === "string") ||
        typeof value.icon !== "string")) {
    throw new Error("Invalid statuses configuration");
  }
  if (config.types !== undefined && (!Array.isArray(config.types) || !config.types.every((type) => typeof type === "string"))) {
    throw new Error("Invalid types configuration");
  }
  if (config.index !== undefined && (!Array.isArray(config.index) ||
      !config.index.every((name) => typeof name === "string" && name.length > 0 && !/[\/\\]/.test(name) && name !== "." && name !== ".."))) {
    throw new Error("Invalid index configuration");
  }
  if (config.roles !== undefined && (!Array.isArray(config.roles) ||
      !config.roles.every((role) => typeof role === "string" && role.length > 0))) {
    throw new Error("Invalid roles configuration");
  }
  return {
    paths: config.paths.map((path) => new Bun.Glob(path)),
    statuses: statuses as Config["statuses"],
    types: config.types as string[] | undefined,
    index: (config.index ?? []) as string[],
    roles: (config.roles ?? []) as string[],
  };
}
