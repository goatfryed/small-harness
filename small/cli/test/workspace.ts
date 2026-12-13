import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const cli = join(import.meta.dir, "../src/cli.ts");

/** Creates a temporary directory with the given files. */
export async function workspace(files: Record<string, string>): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "smh-tree-"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(cwd, path)), { recursive: true });
    await writeFile(join(cwd, path), content);
  }
  return cwd;
}

export const ticket = (type: string, status: string, needs: string[] = []) =>
  `---\ntype: ${type}\nstatus: ${status}\n${needs.length ? `needs:\n${needs.map((n) => `  - "[[${n}]]"`).join("\n")}\n` : ""}---\n# ${type}\n`;

/** Runs the CLI in `cwd`. */
export async function smh(cwd: string, ...args: string[]) {
  const proc = Bun.spawn(["bun", cli, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
  ]);
  return { stdout, stderr, code };
}

export const lines = (...rows: string[]) => rows.join("\n") + "\n";
