import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import {
  CF_DEV_DEPENDENCIES,
  DEPLOY_PROVIDERS,
  buildCfVicodeProjectBundle,
  buildDeployConfigFiles,
  isDeployProviderId,
  scanFilesForLeakedSecrets,
  type DeployProviderId,
} from "@vibecode/deployers";
import {
  generateVscodeDebugAndTasks,
  type VirtualFile,
  tr,
} from "@vibecode/studio-ui";
import { resolveCfCommand, withPathFirst } from "./cf-cli.ts";
import { createProjectFiles, readIfPresent, type CreatedFiles } from "./diff-apply.ts";
import { confirmInstall, inspectPackageDependencies, nodeModulesDirs } from "./package-install.ts";

/** Built files count too: they are what really goes online, with keys that the build put in. */
const DEPLOY_SECRET_SCAN_GLOBS = [
  "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte,astro,json,map,toml,yml,yaml,env,html,css,xml,svg,txt,md,sh,py,go,rs,cs,php}",
  // A build puts the public values from .env.production and the like into the pages.
  "**/.env*",
  // Everything in these goes online, whatever its name is.
  "**/{dist,build,out,.cloudflare/output,.vercel/output}/**",
];
/** No key can be read out of these as text. */
const MEDIA_FILE = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp[34]|webm|ogg|wav|mov|pdf|zip|gz|br|wasm)$/i;
const DEPLOY_SECRET_SCAN_EXCLUDE =
  "**/{node_modules,.git,.wrangler,.cloudflare/state,.vercel/cache,target,bin,obj,.venv,.next/cache}/**";
const MAX_SECRET_SCAN_FILES = 5_000;
const MAX_SECRET_SCAN_BYTES = 5 * 1024 * 1024;
const SECRET_SCAN_BATCH = 16;

const terminals = new Map<string, vscode.Terminal>();

/**
 * With a folder or environment it always starts a new terminal: an open one can be in another
 * folder by now, and would for example put the wrong project online.
 */
export function runInVibecodeTerminal(
  name: string,
  command: string | readonly string[],
  options: { readonly cwd?: vscode.Uri; readonly env?: Record<string, string> } = {},
): void {
  const key = `${name}\n${options.cwd?.toString() ?? ""}`;
  let term = terminals.get(key);
  if (term && (options.cwd || options.env)) {
    term.dispose();
    term = undefined;
  }
  if (!term || term.exitStatus !== undefined) {
    term = vscode.window.createTerminal({ name, ...options });
    terminals.set(key, term);
  }
  term.show(true);
  for (const line of typeof command === "string" ? [command] : command) term.sendText(line, true);
}

/** Puts commands on screen and runs them. Studio has one of its own, which also learns how they end. */
export type RunCommands = (name: string, commands: readonly string[], options: { readonly cwd?: vscode.Uri; readonly env?: Record<string, string> }) => unknown;

const INSTALL_CF_COMMAND = "npm install -g cf";

interface CfSetup {
  /** The user said yes to installing the packages of the project first. */
  readonly install?: string;
  readonly env?: Record<string, string>;
}

/**
 * Finds Cloudflare's `cf`. It never downloads anything without asking: neither the packages of the
 * project nor `cf` itself. Null when `cf` cannot run now.
 */
export async function prepareCf(dir: vscode.Uri | undefined, needsPackages = true, run: RunCommands = runInVibecodeTerminal): Promise<CfSetup | null> {
  // The config of the project is code, and cf runs it.
  if (vscode.workspace.isTrusted === false) {
    throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi chạy lệnh Cloudflare."));
  }
  const project = dir && { dir: dir.fsPath, root: vscode.workspace.getWorkspaceFolder(dir)?.uri.fsPath ?? dir.fsPath };
  const cf = resolveCfCommand(project);
  const packages = project && (needsPackages || cf.source === "missing") ? inspectPackageDependencies(project.dir, project.root) : undefined;
  // Installing the packages of the project only helps when cf is one that is missing. With Yarn's own files, it is not.
  if (cf.source === "missing" && !(cf.declared && packages?.missing.includes("cf"))) {
    const answer = await vscode.window.showInformationMessage(
      tr("Máy chưa có công cụ cf của Cloudflare. Cài bây giờ?"),
      { modal: true, detail: tr`App sẽ cài công cụ chính thức của Cloudflare bằng lệnh:\n\n${INSTALL_CF_COMMAND}\n\nCài xong, hãy bấm lại nút vừa rồi.` },
      tr("Cài"),
    );
    if (answer === tr("Cài")) await run("Install cf", [INSTALL_CF_COMMAND], {});
    return null;
  }
  let install: string | undefined;
  if (packages && packages.missing.length > 0) {
    const answer = await confirmInstall(packages, cf.source !== "missing");
    if (!answer) return null;
    if (answer === "install") install = packages.command;
  }
  // Not installed yet: the install puts it in one of these.
  const env =
    cf.source === "missing"
      ? project && withPathFirst(nodeModulesDirs(project.dir, project.root).map((modules) => path.join(modules, ".bin")))
      : cf.env;
  return { install, env };
}

/** Runs `cf` in a terminal. False when nothing was started. */
export async function runCf(
  name: string,
  args: string,
  dir = vscode.workspace.workspaceFolders?.[0]?.uri,
  needsPackages = true,
  run: RunCommands = runInVibecodeTerminal,
): Promise<boolean> {
  const setup = await prepareCf(dir, needsPackages, run);
  if (!setup) return false;
  await run(name, [...(setup.install ? [setup.install] : []), `cf ${args}`], { cwd: dir, env: setup.env });
  return true;
}

export async function collectWorkspaceFileInventory(
  maxFiles = 80,
): Promise<VirtualFile[]> {
  const uris = await vscode.workspace.findFiles(
    "**/*",
    "**/{node_modules,.git,dist,build,.cloudflare,.wrangler,target,bin,obj,.venv}/**",
    maxFiles,
  );

  const files: VirtualFile[] = [];
  for (const uri of uris) {
    const rel = vscode.workspace.asRelativePath(uri, false);
    let content = "";
    if (
      rel === "package.json" ||
      rel === "cloudflare.config.ts" ||
      rel === "Cargo.toml" ||
      rel === "pyproject.toml" ||
      rel.endsWith(".csproj") ||
      rel.endsWith(".sln")
    ) {
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        content = Buffer.from(bytes).toString("utf8");
      } catch {
        content = "";
      }
    }
    files.push({ path: rel, content });
  }
  return files;
}

/** Null when the user cancels. */
export async function autoConfigureVscodeDebug(
  startImmediately = false,
): Promise<{ detectedStack: string; requiredExtensionId: string } | null> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error(tr("Hãy mở một thư mục trước khi thiết lập debug."));
  }

  const files = await collectWorkspaceFileInventory();
  const blueprint = generateVscodeDebugAndTasks(files);

  // Starting right away uses the found settings anyway, so there is nothing to ask then.
  const created = await createProjectFiles([
    {
      path: ".vscode/launch.json",
      content: `${JSON.stringify(blueprint.launchJson, null, 2)}\n`,
    },
    {
      path: ".vscode/tasks.json",
      content: `${JSON.stringify(blueprint.tasksJson, null, 2)}\n`,
    },
  ], startImmediately ? "keep" : "ask");
  if (!created) return null;

  if (
    blueprint.requiredExtensionId &&
    !vscode.extensions.getExtension(blueprint.requiredExtensionId)
  ) {
    const choice = await vscode.window.showInformationMessage(
      tr`Đã thiết lập cho ${blueprint.detectedStack}. Cài thêm trình debug "${blueprint.requiredExtensionId}"?`,
      tr("Cài extension"),
      tr("Để sau"),
    );
    if (choice === tr("Cài extension")) {
      await vscode.commands.executeCommand(
        "workbench.extensions.installExtension",
        blueprint.requiredExtensionId,
      );
    }
  }

  if (startImmediately) {
    const own = created.kept.includes(".vscode/launch.json")
      ? vscode.workspace.getConfiguration("launch", folder.uri).get<vscode.DebugConfiguration[]>("configurations")?.[0]
      : undefined;
    const generated = Array.isArray(blueprint.launchJson.configurations)
      ? (blueprint.launchJson.configurations as vscode.DebugConfiguration[])[0]
      : undefined;
    // Our configuration needs our task, which a tasks.json that was there before may not have.
    const task: unknown = own ? undefined : generated?.preLaunchTask;
    if (task && created.kept.includes(".vscode/tasks.json")) {
      const tasks = vscode.workspace.getConfiguration("tasks", folder.uri).get<{ label?: string }[]>("tasks") ?? [];
      if (!tasks.some((t) => t.label === task)) {
        throw new Error(tr`Tệp .vscode/tasks.json chưa có tác vụ "${String(task)}". Hãy thêm tác vụ này, hoặc chạy lệnh thiết lập debug rồi chọn Ghi đè.`);
      }
    }
    const config = own ?? generated;
    if (config) await vscode.debug.startDebugging(folder, config);
  }

  return {
    detectedStack: blueprint.detectedStack,
    requiredExtensionId: blueprint.requiredExtensionId,
  };
}

/** Null when the user cancels. */
export async function scaffoldCfVicodeStarter(): Promise<CreatedFiles | null> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error(tr("Hãy mở một thư mục trước."));
  }

  const starterFiles = buildCfVicodeProjectBundle(folder.name, [
    {
      path: "index.html",
      content: `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${folder.name} - CF-ViCode Cloudflare Starter</title>
  <meta name="description" content="Website chuẩn SEO PageSpeed 95-100 điểm và tuân thủ pháp lý Việt Nam trên Cloudflare Free Tier." />
</head>
<body style="font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;">
  <main>
    <h1>${folder.name}</h1>
    <p>Khởi tạo với CF-ViCode &amp; Vibecode Studio (t4vn.vibecode-studio).</p>
  </main>
</body>
</html>
`,
    },
  ]);

  return createProjectFiles(starterFiles);
}

export function getConfiguredDeployProvider(): DeployProviderId {
  const raw = vscode.workspace.getConfiguration("vibecode").get<unknown>("deploy.provider");
  return isDeployProviderId(raw) ? raw : "cloudflare";
}

export async function setConfiguredDeployProvider(provider: DeployProviderId): Promise<void> {
  const target = vscode.workspace.workspaceFolders?.length
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
  await vscode.workspace.getConfiguration("vibecode").update("deploy.provider", provider, target);
}

export interface DeploySecretScan {
  readonly findings: readonly string[];
  /** Files that were not looked at: too large or unreadable. */
  readonly skipped: readonly string[];
  /** There were more files than one scan reads. */
  readonly truncated: boolean;
}

/** Values that a build copies into the pages. The rest of a .env file stays on this computer, so a key there is fine. */
const PUBLIC_ENV_LINE = /^\s*(?:export\s+)?(?:VITE|PUBLIC|NEXT_PUBLIC|NUXT_PUBLIC|REACT_APP|VUE_APP|GATSBY|EXPO_PUBLIC)_/;

/** Everything in here goes online as it is. */
const BUILT_OUTPUT = /(^|\/)(dist|build|out|public|\.cloudflare\/output|\.vercel\/output)\//;

/** What of a file can go online. */
function deployedPart(path: string, content: string): string {
  const isOwnEnv = /(^|\/)\.env[^/]*$/.test(path) && !BUILT_OUTPUT.test(path);
  return isOwnEnv ? content.split("\n").filter((line) => PUBLIC_ENV_LINE.test(line)).join("\n") : content;
}

export async function scanWorkspaceForDeploySecrets(
  maxFiles = MAX_SECRET_SCAN_FILES,
): Promise<DeploySecretScan> {
  if (!vscode.workspace.workspaceFolders?.length) return { findings: [], skipped: [], truncated: false };
  const found = await Promise.all(
    DEPLOY_SECRET_SCAN_GLOBS.map((glob) =>
      vscode.workspace.findFiles(glob, DEPLOY_SECRET_SCAN_EXCLUDE, maxFiles + 1),
    ),
  );
  // Counted before the pictures go: they can fill a search, and then other files were left out of it.
  const searchWasCut = found.some((uris) => uris.length > maxFiles);
  const uris = [...new Map(found.flat().map((uri) => [uri.toString(), uri])).values()].filter((uri) => !MEDIA_FILE.test(uri.path));
  const findings: string[] = [];
  const skipped: string[] = [];
  const decoder = new TextDecoder();
  const scan = async (uri: vscode.Uri): Promise<void> => {
    const path = vscode.workspace.asRelativePath(uri, false);
    try {
      const { size } = await vscode.workspace.fs.stat(uri);
      if (size > MAX_SECRET_SCAN_BYTES) {
        skipped.push(path);
        return;
      }
      const content = decoder.decode(await vscode.workspace.fs.readFile(uri));
      findings.push(...scanFilesForLeakedSecrets([{ path, content: deployedPart(path, content) }]));
    } catch {
      skipped.push(path);
    }
  };
  const read = uris.slice(0, maxFiles);
  for (let i = 0; i < read.length; i += SECRET_SCAN_BATCH) {
    await Promise.all(read.slice(i, i + SECRET_SCAN_BATCH).map(scan));
  }
  return { findings, skipped, truncated: searchWasCut || uris.length > maxFiles };
}

const listSome = (items: readonly string[]): string =>
  `${items.slice(0, 5).join("\n")}${items.length > 5 ? tr`\n...và ${items.length - 5} chỗ khác` : ""}`;

/** Every way of putting the project online goes through here first. */
export async function confirmDeploy(label: string): Promise<boolean> {
  const { findings, skipped, truncated } = await scanWorkspaceForDeploySecrets();
  const unread = [
    truncated ? tr`Dự án có hơn ${MAX_SECRET_SCAN_FILES} tệp nên chưa quét hết.` : "",
    skipped.length ? tr`Chưa đọc được các tệp này (quá 5 MB hoặc bị khóa):\n${listSome(skipped)}` : "",
  ].filter(Boolean);
  if (findings.length === 0 && unread.length === 0) return true;
  const choice = await vscode.window.showWarningMessage(
    findings.length ? tr`Có thể lộ khóa bí mật nếu đưa lên ${label}.` : tr`Chưa quét hết khóa bí mật trước khi đưa lên ${label}.`,
    { modal: true, detail: [findings.length ? listSome(findings) : "", ...unread].filter(Boolean).join("\n\n") },
    tr("Vẫn đưa lên"),
  );
  return choice === tr("Vẫn đưa lên");
}

/** Null when the user cancels. */
export async function initDeployConfigForProvider(
  provider: DeployProviderId,
  siteName = "",
): Promise<(CreatedFiles & { readonly missing: readonly string[]; readonly viteConfig?: string }) | null> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error(tr("Hãy mở một thư mục trước."));
  }
  let files = buildDeployConfigFiles(provider, siteName || folder.name);
  // A project with a Vite config of its own keeps it: it has the plugins of React or Vue. The one
  // that this app wrote earlier can be replaced, because it left files of plain sites out.
  const found = provider === "cloudflare" ? await findViteConfig(folder.uri) : undefined;
  const ownConfig = found?.text.includes('publicDir: "src/public"') ? undefined : found;
  if (ownConfig) files = files.filter((file) => file.path !== "vite.config.ts");
  const result = await createProjectFiles(files);
  if (!result) return null;
  const viteConfig = ownConfig && !ownConfig.text.includes("@cloudflare/vite-plugin") ? ownConfig.name : undefined;
  const missing =
    provider === "cloudflare" && result.kept.includes("package.json") ? await missingCfPackages(folder.uri) : [];
  return { ...result, missing, viteConfig };
}

/** The config that Vite would use: it takes the first of these. */
async function findViteConfig(root: vscode.Uri): Promise<{ readonly name: string; readonly text: string } | undefined> {
  for (const ending of ["js", "mjs", "ts", "cjs", "mts", "cts"]) {
    const name = `vite.config.${ending}`;
    const text = await readIfPresent(vscode.Uri.joinPath(root, name));
    if (text !== null) return { name, text };
  }
  return undefined;
}

/** An existing package.json is never replaced, so it can lack what the config imports. */
async function missingCfPackages(root: vscode.Uri): Promise<string[]> {
  try {
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, "package.json"));
    const pkg = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, Record<string, string> | undefined>;
    const has = { ...pkg.dependencies, ...pkg.devDependencies };
    return Object.keys(CF_DEV_DEPENDENCIES).filter((name) => !(name in has));
  } catch {
    return [];
  }
}

export async function runDeployProviderLogin(provider: DeployProviderId, run: RunCommands = runInVibecodeTerminal): Promise<void> {
  const spec = DEPLOY_PROVIDERS[provider];
  if (provider === "cloudflare") {
    await runCf(`Vibecode ${spec.label} Login`, "auth login", undefined, false, run);
    return;
  }
  await run(`Vibecode ${spec.label} Login`, [spec.loginCommand], {});
}

export async function runDeployProviderDev(provider: DeployProviderId): Promise<void> {
  const spec = DEPLOY_PROVIDERS[provider];
  if (provider === "cloudflare") {
    await runCf(`Vibecode ${spec.label} Dev`, "dev");
    return;
  }
  runInVibecodeTerminal(`Vibecode ${spec.label} Dev`, spec.devCommand);
}

/** The build runs here and is checked for keys, and then exactly that goes online. */
interface DeployPlan {
  /** Run one after the other. The first one that fails stops everything. */
  readonly build: readonly string[];
  readonly deploy: string;
  readonly env?: Record<string, string>;
}

/** Null when something has to be set up first, which the user was told. */
async function planDeploy(provider: DeployProviderId, dir: vscode.Uri | undefined, run: RunCommands): Promise<DeployPlan | null> {
  const { label, buildCommand, deployCommand } = DEPLOY_PROVIDERS[provider];
  if (provider === "cloudflare") {
    const setup = await prepareCf(dir, true, run);
    if (!setup) return null;
    const canBuildAhead = dir && fs.existsSync(path.join(dir.fsPath, "cloudflare.config.ts"));
    // Without the config, cf finds out by itself what the project is, and builds what it needs.
    const own = dir && !canBuildAhead ? ownBuildCommand(dir.fsPath, setup.install !== undefined) : undefined;
    const build = canBuildAhead ? buildCommand : own;
    return {
      build: [setup.install, build].filter((command) => command !== undefined),
      deploy: canBuildAhead ? deployCommand : "cf deploy",
      env: setup.env,
    };
  }
  if (provider === "vercel" && dir && !process.env.VERCEL_PROJECT_ID && !fs.existsSync(path.join(dir.fsPath, ".vercel", "project.json"))) {
    const link = tr("Chọn dự án trên Vercel");
    const answer = await vscode.window.showInformationMessage(
      tr("Thư mục này chưa gắn với dự án nào trên Vercel."),
      { modal: true, detail: tr("Trong terminal, hãy chọn tài khoản và dự án của bạn. Chỉ cần làm một lần. Xong thì bấm Đưa lên mạng lại.") },
      link,
    );
    if (answer === link) await run(`Vibecode ${label} Link`, ["npx vercel link"], { cwd: dir });
    return null;
  }
  // GitHub builds on its own computer, and its workflow looks for keys there.
  return { build: buildCommand ? [buildCommand] : [], deploy: deployCommand };
}

/** Every button that puts a project online. False when nothing was started. */
export async function deployProject(provider: DeployProviderId, name: string, dir?: vscode.Uri, run: RunCommands = runInVibecodeTerminal): Promise<boolean> {
  const { label } = DEPLOY_PROVIDERS[provider];
  const folder = (dir && vscode.workspace.getWorkspaceFolder(dir)) ?? vscode.workspace.workspaceFolders?.[0];
  const cwd = dir ?? folder?.uri;
  if (vscode.workspace.isTrusted === false) {
    throw new Error(tr("Hãy xác nhận tin cậy thư mục này trước khi đưa lên mạng."));
  }
  const plan = await planDeploy(provider, cwd, run);
  if (!plan) return false;
  for (const command of folder ? plan.build : []) {
    if (!(await runBuild(folder!, command, { cwd: cwd?.fsPath, env: plan.env }))) {
      throw new Error(tr`Build bị lỗi nên chưa đưa lên ${label}. Xem chi tiết trong terminal.`);
    }
  }
  // Of a site without a build Vercel takes every file, and these are only for the user and their AI.
  if (cwd && provider === "vercel") fs.rmSync(path.join(cwd.fsPath, ".vercel", "output", "static", ".vibecode"), { recursive: true, force: true });
  if (!(await confirmDeploy(label))) return false;
  await run(name, [plan.deploy], { cwd, env: plan.env });
  return true;
}

export const runDeployProviderProd = (provider: DeployProviderId, run?: RunCommands): Promise<boolean> =>
  deployProject(provider, `Vibecode ${DEPLOY_PROVIDERS[provider].label} Deploy`, undefined, run);

/** The project's own build, so that a key it puts into the pages is found before they go online. */
function ownBuildCommand(dir: string, willInstall: boolean): string | undefined {
  try {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8").replace(/^\uFEFF/, ""));
    if (typeof scripts?.build !== "string") return undefined;
    // Without its packages only the provider can build it.
    if (!willInstall && !fs.existsSync(path.join(dir, "node_modules"))) return undefined;
    return `${inspectPackageDependencies(dir, dir).command.split(" ")[0]} run build`;
  } catch {
    return undefined;
  }
}

/** Waits for the build, so that what it wrote can be checked for secret keys. */
async function runBuild(folder: vscode.WorkspaceFolder, command: string, options: vscode.ShellExecutionOptions): Promise<boolean> {
  const task = new vscode.Task({ type: "shell" }, folder, tr("Build trước khi đưa lên mạng"), "Vibecode", new vscode.ShellExecution(command, options));
  return new Promise((resolve, reject) => {
    let execution: vscode.TaskExecution | undefined;
    const ended = vscode.tasks.onDidEndTask((e) => {
      if (e.execution !== execution) return;
      processEnded.dispose();
      ended.dispose();
      resolve(false); // Closed before the build process gave a result.
    });
    const processEnded = vscode.tasks.onDidEndTaskProcess((e) => {
      if (e.execution !== execution) return;
      processEnded.dispose();
      ended.dispose();
      resolve(e.exitCode === 0);
    });
    vscode.tasks.executeTask(task).then((started) => (execution = started), reject);
  });
}
