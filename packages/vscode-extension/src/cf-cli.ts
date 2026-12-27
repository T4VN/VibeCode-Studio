import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hasDependency, isInside, nodeModulesDirs } from "./package-install.ts";

/** Where Cloudflare's `cf` command is, looked up without running or downloading anything. */
export type CfResolution =
  | {
      readonly source: "global" | "local";
      readonly binaryPath: string;
      /** For the terminal. Only when a plain `cf` would not start this file there. */
      readonly env?: Record<string, string>;
    }
  /** `declared`: the project asks for it in package.json, but it is not installed. */
  | { readonly source: "missing"; readonly declared: boolean };

const isWindows = process.platform === "win32";

function isFile(file: string): boolean {
  return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** npm installs a script. Cloud Foundry has a program with the same name, which must not get a deploy command. */
function isCloudflareCf(file: string): boolean {
  if (!isFile(file)) return false;
  if (isWindows) return true; // Only the .cmd that npm makes is looked for.
  try {
    fs.accessSync(file, fs.constants.X_OK);
    const real = fs.realpathSync(file);
    if (!/^cf\d*$/.test(path.basename(real))) return true;
    const start = Buffer.alloc(2);
    const fd = fs.openSync(real, "r");
    try {
      fs.readSync(fd, start, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    return start.toString("latin1") === "#!";
  } catch {
    return false;
  }
}

const pathEntries = (env: NodeJS.ProcessEnv): string[] =>
  (env.PATH ?? env.Path ?? "")
    .split(path.delimiter)
    .map((dir) => dir.trim().replace(/^"|"$/g, ""));

/** An editor that is already open does not see PATH changes made by an installer. */
function usualInstallDirs(env: NodeJS.ProcessEnv): string[] {
  const home = os.homedir();
  if (isWindows) {
    const local = env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    return [
      path.join(env.APPDATA ?? path.join(home, "AppData", "Roaming"), "npm"),
      path.join(local, "pnpm"),
      path.join(local, "Volta", "bin"),
    ];
  }
  return ["/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".npm-global", "bin"), path.join(home, ".local", "bin")];
}

export const withPathFirst = (dirs: readonly string[], env: NodeJS.ProcessEnv = process.env): Record<string, string> => ({
  PATH: [...dirs, env.PATH ?? env.Path ?? ""].filter(Boolean).join(path.delimiter),
});

/**
 * The installed command first, then the one of the project. `root` is the opened folder: a project
 * inside it can use the packages of a folder above, but never of one outside `root`.
 * Give a project only when the user trusts it, because its `cf` is code of the project.
 */
export function resolveCfCommand(
  project?: { readonly dir: string; readonly root: string },
  env: NodeJS.ProcessEnv = process.env,
): CfResolution {
  const file = isWindows ? "cf.cmd" : "cf";
  const entries = pathEntries(env);
  // Relative PATH entries are left out, so a file inside the opened project can never be picked.
  const onPath = entries.filter((entry) => path.isAbsolute(entry));
  const dir = [...onPath, ...usualInstallDirs(env)].find((d) => isCloudflareCf(path.join(d, file)));
  if (dir) {
    // The terminal does look in relative entries, and there they are folders of the project.
    const startsHere = onPath.length === entries.length && onPath.find((d) => ["cf", "cf.cmd", "cf.exe"].some((name) => isFile(path.join(d, name)))) === dir;
    return { source: "global", binaryPath: path.join(dir, file), ...(startsHere ? {} : { env: withPathFirst([dir], env) }) };
  }
  if (!project) return { source: "missing", declared: false };
  for (const modules of nodeModulesDirs(project.dir, project.root)) {
    const binaryPath = path.join(modules, ".bin", file);
    if (isFile(binaryPath) && isInside(binaryPath, project.root)) {
      return { source: "local", binaryPath, env: withPathFirst([path.dirname(binaryPath)], env) };
    }
  }
  return { source: "missing", declared: hasDependency(project.dir, "cf") };
}
