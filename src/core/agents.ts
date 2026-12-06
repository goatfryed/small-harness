import { stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

/** Scan a project, or find the nearest project above a workflow file. */
export async function agentCatalog(path: string, searchParents = false): Promise<Set<string>> {
  let directory = searchParents ? dirname(resolve(path)) : resolve(path);
  while (true) {
    const root = join(directory, ".opencode", "agents");
    try {
      if ((await stat(root)).isDirectory()) {
        const agents = new Set<string>();
        for await (const file of new Bun.Glob("**/*.md").scan({ cwd: root, onlyFiles: true })) {
          agents.add(file.slice(0, -3).split(sep).join("/"));
        }
        return agents;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const parent = dirname(directory);
    if (!searchParents || parent === directory) return new Set();
    directory = parent;
  }
}
