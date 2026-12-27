import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";

/** What is missing in node_modules, and the command that would bring it. Nothing here installs by itself. */
export interface DependencyStatus {
  /** Named in package.json, but not in node_modules. */
  readonly missing: readonly string[];
  /** The whole command, as the user sees it before saying yes. */
  readonly command: string;
  /** Scripts of the project itself that run during the install. */
  readonly scripts: readonly string[];
}

const INSTALL_SCRIPTS = [
  "preinstall", "install", "postinstall", "prepublish", "preprepare", "prepare", "postprepare",
];

const LOCK_FILES = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["package-lock.json", "npm"]] as const;

/** Also follows links, so that a link cannot lead out of the folder. */
export function isInside(file: string, root: string): boolean {
  try {
    const rel = path.relative(fs.realpathSync(root), fs.realpathSync(file));
    return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

/** The folder itself and those above it, up to the opened folder. */
function foldersUpTo(dir: string, root: string): string[] {
  const dirs = [path.resolve(dir)];
  const top = path.resolve(root);
  while (dirs.at(-1) !== top && path.dirname(dirs.at(-1)!) !== dirs.at(-1)) dirs.push(path.dirname(dirs.at(-1)!));
  return dirs.at(-1) === top ? dirs : dirs.slice(0, 1);
}

/** Where Node.js looks for the packages of a project. In a monorepo they are often in the folder above. */
export const nodeModulesDirs = (dir: string, root: string): string[] =>
  foldersUpTo(dir, root).map((d) => path.join(d, "node_modules"));

type PackageJson = Record<string, Record<string, unknown> | undefined>;

function readPackageJson(dir: string): PackageJson {
  try {
    const pkg: unknown = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8").replace(/^\uFEFF/, ""));
    return pkg && typeof pkg === "object" ? (pkg as PackageJson) : {};
  } catch {
    return {};
  }
}

export function hasDependency(dir: string, name: string): boolean {
  const pkg = readPackageJson(dir);
  return name in { ...pkg.dependencies, ...pkg.devDependencies };
}

export function inspectPackageDependencies(dir: string, root: string): DependencyStatus {
  const pkg = readPackageJson(dir);
  const folders = foldersUpTo(dir, root);
  const has = (file: string): boolean => folders.some((d) => fs.existsSync(path.join(d, file)));
  const modules = nodeModulesDirs(dir, root);
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  // The nearest lock file counts: a project can lie inside another one that uses something else.
  const locks = folders.flatMap((d) => LOCK_FILES.filter(([file]) => fs.existsSync(path.join(d, file))));
  const runner = locks[0]?.[1] ?? "npm";
  return {
    // Yarn and pnpm can keep the packages in files of their own, without node_modules. npm cannot.
    missing: locks[0]?.[1] !== "npm" && has(".pnp.cjs") ? [] : names.filter((name) => !modules.some((m) => fs.existsSync(path.join(m, name, "package.json")))),
    command: `${runner} install`,
    scripts: INSTALL_SCRIPTS.filter((name) => typeof pkg.scripts?.[name] === "string"),
  };
}

/** Installing runs code from the internet, so it always asks. "skip" only where the caller can go on without it. */
export async function confirmInstall(
  { missing, command, scripts }: DependencyStatus,
  canSkip = false,
): Promise<"install" | "skip" | null> {
  if (vscode.workspace.isTrusted === false) {
    throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi cài thư viện."));
  }
  const names = missing.length > 5 ? `${missing.slice(0, 5).join(", ")}...` : missing.join(", ");
  const choice = await vscode.window.showWarningMessage(
    tr`Dự án còn thiếu ${missing.length} thư viện. Cài bây giờ?`,
    {
      modal: true,
      detail: [
        names,
        tr`App sẽ chạy lệnh này trong terminal:\n\n${command}`,
        tr("Thư viện được tải từ mạng và có thể chạy mã riêng khi cài."),
        scripts.length ? tr`Dự án này cũng tự chạy script khi cài: ${scripts.join(", ")}. Hãy xem chúng trong package.json nếu dự án không phải của bạn.` : "",
      ].filter(Boolean).join("\n\n"),
    },
    tr("Cài thư viện"),
    ...(canSkip ? [tr("Chạy luôn, không cài")] : []),
  );
  if (choice === tr("Cài thư viện")) return "install";
  return choice === tr("Chạy luôn, không cài") ? "skip" : null;
}
