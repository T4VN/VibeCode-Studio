import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findOnPath } from "../agents/cli-locator.ts";
import { childEnv } from "../agents/cli-process.ts";

export interface N8nLocalEnvStatus {
  readonly nodeVersion: string | null;
  readonly nodeSupported: boolean; // See MIN_N8N_NODE_MAJOR
  readonly npmAvailable: boolean;
  readonly n8nVersion: string | null;
  readonly n8nPath: string | null;
  readonly dockerAvailable: boolean;
  readonly serverRunning: boolean; // GET http://localhost:5678/healthz (or configured local URL) returns 200 within 1.5s timeout
  readonly dockerContainerRunning: boolean;
  /** Our container was made by an older version, which let the whole network in. */
  readonly dockerExposed: boolean;
  /** The port on this computer that our container uses, or null without a container. */
  readonly dockerPort: number | null;
  /** Its data is in our volume, so the container can be made again without losing anything. */
  readonly dockerDataInVolume: boolean;
}

/** What n8n 2.x asks for in its package.json. */
export const MIN_N8N_NODE_MAJOR = 24;

const DEFAULT_LOCAL_N8N_ORIGIN = "http://localhost:5678";
const CLI_PROBE_TIMEOUT_MS = 2500;
const HEALTH_TIMEOUT_MS = 1500;

export function parseNodeMajorMinor(
  versionOutput: string,
): { major: number; minor: number } | null {
  const match = /v?(\d+)\.(\d+)/i.exec(versionOutput.trim());
  if (!match) return null;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return null;
  return { major, minor };
}

export function isNodeVersionSupportedForN8n(versionOutput: string): boolean {
  const parsed = parseNodeMajorMinor(versionOutput);
  if (!parsed) return false;
  return parsed.major >= MIN_N8N_NODE_MAJOR;
}

export function buildNodeInstallCommand(
  platform: NodeJS.Platform = process.platform,
): { command: string; fallbackUrl: string } {
  const fallbackUrl = "https://nodejs.org/";
  if (platform === "win32") {
    return {
      command:
        "winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements",
      fallbackUrl,
    };
  }
  if (platform === "darwin") {
    return {
      // A numbered formula such as node@24 is not put on the PATH.
      command: "brew install node",
      fallbackUrl,
    };
  }
  return {
    // The nodejs package of the distribution itself is usually too old.
    command:
      `curl -fsSL https://deb.nodesource.com/setup_${MIN_N8N_NODE_MAJOR}.x | sudo -E bash - && sudo apt-get install -y nodejs`,
    fallbackUrl,
  };
}

export function buildN8nGlobalInstallCommand(): string {
  return "npm install -g n8n";
}

export function buildN8nStartCommand(hasGlobalN8n: boolean): string {
  return hasGlobalN8n ? "n8n start" : "npx --yes n8n";
}

/** n8n counts in New York time unless told otherwise, and "8 AM" would come at night. */
const timeZone = (): string => process.env.GENERIC_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone;

/** For the terminal that runs n8n: only this computer can reach it, at the address that the app checks and opens. */
export function buildN8nStartEnv(port: number, n8nPath: string | null): Record<string, string> {
  return {
    N8N_LISTEN_ADDRESS: "127.0.0.1",
    N8N_PORT: String(port),
    N8N_SECURE_COOKIE: "false",
    GENERIC_TIMEZONE: timeZone(),
    // n8n can be installed in a folder that the terminal does not search.
    ...(n8nPath ? { PATH: [path.dirname(n8nPath), process.env.PATH ?? ""].join(path.delimiter) } : {}),
  };
}

export function portOfUrl(url: string): number {
  const { port, protocol } = new URL(url);
  return Number(port) || (protocol === "https:" ? 443 : 80);
}

const N8N_VOLUME = "vibecode_n8n_data";
const N8N_DATA_DIR = "/home/node/.n8n";

/** Only this computer can reach the port. `recreate` replaces our old container, its data stays in the volume. */
export function buildN8nDockerRunCommand(
  platform: NodeJS.Platform = process.platform,
  recreate = false,
  port = 5678,
): string {
  const runCmd =
    `docker run -d --restart unless-stopped --name vibecode-n8n -p 127.0.0.1:${port}:5678 -e N8N_SECURE_COOKIE=false -e GENERIC_TIMEZONE=${timeZone().replace(/[^\w+/-]/g, "")} -v ${N8N_VOLUME}:${N8N_DATA_DIR} docker.n8n.io/n8nio/n8n`;
  if (recreate) return `docker rm -f vibecode-n8n; ${runCmd}`;
  if (platform === "win32") {
    return `docker start vibecode-n8n 2>$null; if ($LASTEXITCODE -ne 0) { ${runCmd} }`;
  }
  return `docker start vibecode-n8n >/dev/null 2>&1 || ${runCmd}`;
}

export function buildN8nDockerStopCommand(): string {
  return "docker stop vibecode-n8n";
}

export function isFileRunnable(filePath: string): boolean {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    if (process.platform !== "win32") fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function isFilePresent(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function execFileSafe(
  file: string,
  args: readonly string[],
  timeoutMs = CLI_PROBE_TIMEOUT_MS,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      file,
      [...args],
      {
        timeout: timeoutMs,
        windowsHide: true,
        shell: false,
        env: childEnv(),
        maxBuffer: 64 * 1024,
      },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout ?? "").trim(),
          stderr: String(stderr ?? "").trim(),
        });
      },
    );
    child.unref?.();
  });
}

export function extractSemver(raw: string): string | null {
  return /\d+\.\d+\.\d+[\w.-]*/.exec(raw.trim())?.[0] ?? null;
}

export function candidatePathDirs(): string[] {
  const dirs: string[] = [];
  for (const raw of (process.env.PATH ?? "").split(path.delimiter)) {
    const trimmed = raw.trim().replace(/^"|"$/g, "");
    if (path.isAbsolute(trimmed)) dirs.push(trimmed);
  }
  if (process.platform === "win32") {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
    const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
    const progFiles = process.env.ProgramFiles ?? "C:\\Program Files";
    dirs.push(
      path.join(appData, "npm"),
      path.join(progFiles, "nodejs"),
      path.join(localAppData, "Programs", "nodejs"),
      path.join(localAppData, "Volta", "bin"),
      path.join(localAppData, "pnpm"),
    );
  } else {
    dirs.push(
      "/opt/homebrew/bin",
      "/usr/local/bin",
      "/usr/bin",
      path.join(os.homedir(), ".npm-global", "bin"),
      path.join(os.homedir(), ".local", "bin"),
    );
  }
  return [...new Set(dirs)];
}

export function locateNodeBinary(): string {
  const fromPath = findOnPath("node");
  if (fromPath) return fromPath;
  const binName = process.platform === "win32" ? "node.exe" : "node";
  for (const dir of candidatePathDirs()) {
    const candidate = path.join(dir, binName);
    if (isFileRunnable(candidate)) return candidate;
  }
  return "node";
}

function locateDockerBinary(): string {
  const fromPath = findOnPath("docker");
  if (fromPath) return fromPath;
  if (process.platform === "win32") {
    const progFiles = process.env.ProgramFiles ?? "C:\\Program Files";
    const winDocker = path.join(progFiles, "Docker", "Docker", "resources", "bin", "docker.exe");
    if (isFileRunnable(winDocker)) return winDocker;
  } else {
    for (const dir of ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin"]) {
      const candidate = path.join(dir, "docker");
      if (isFileRunnable(candidate)) return candidate;
    }
  }
  return "docker";
}

async function detectNodeAndN8n(): Promise<{
  nodeVersion: string | null;
  nodeSupported: boolean;
  npmAvailable: boolean;
  n8nVersion: string | null;
  n8nPath: string | null;
}> {
  const nodeBin = locateNodeBinary();
  const nodeRes = await execFileSafe(nodeBin, ["--version"]);
  if (!nodeRes.ok || !nodeRes.stdout) {
    return {
      nodeVersion: null,
      nodeSupported: false,
      npmAvailable: false,
      n8nVersion: null,
      n8nPath: null,
    };
  }

  const rawNodeVer = extractSemver(nodeRes.stdout);
  const nodeVersion = rawNodeVer ? `v${rawNodeVer}` : nodeRes.stdout.split(/\r?\n/)[0].trim();
  const nodeSupported = isNodeVersionSupportedForN8n(nodeRes.stdout);

  const searchDirs = path.isAbsolute(nodeBin)
    ? [path.dirname(nodeBin), ...candidatePathDirs()]
    : candidatePathDirs();

  // Detect npm without invoking shell (.cmd shims on Windows throw EINVAL under shell:false)
  let npmAvailable = false;
  const directNpm = findOnPath("npm");
  if (directNpm) {
    const npmRes = await execFileSafe(directNpm, ["--version"]);
    npmAvailable = npmRes.ok && Boolean(npmRes.stdout);
  }
  if (!npmAvailable && process.platform !== "win32") {
    for (const dir of searchDirs) {
      const candidate = path.join(dir, "npm");
      if (isFileRunnable(candidate)) {
        const npmRes = await execFileSafe(candidate, ["--version"]);
        if (npmRes.ok && Boolean(npmRes.stdout)) {
          npmAvailable = true;
          break;
        }
      }
    }
  }
  if (!npmAvailable) {
    for (const dir of searchDirs) {
      const npmCliJs =
        process.platform === "win32"
          ? path.join(dir, "node_modules", "npm", "bin", "npm-cli.js")
          : path.join(dir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
      if (isFilePresent(npmCliJs)) {
        const npmRes = await execFileSafe(nodeBin, [npmCliJs, "--version"]);
        if (npmRes.ok && Boolean(npmRes.stdout)) {
          npmAvailable = true;
          break;
        }
      }
    }
  }

  // Detect global n8n CLI
  let n8nVersion: string | null = null;
  let n8nPath: string | null = null;

  const directN8n = findOnPath("n8n");
  if (directN8n) {
    const n8nRes = await execFileSafe(directN8n, ["--version"]);
    if (n8nRes.ok && n8nRes.stdout) {
      n8nVersion = extractSemver(n8nRes.stdout) ?? n8nRes.stdout.split(/\r?\n/)[0].trim();
      n8nPath = directN8n;
    }
  }

  if (!n8nVersion && process.platform !== "win32") {
    for (const dir of searchDirs) {
      const candidate = path.join(dir, "n8n");
      if (isFileRunnable(candidate)) {
        const n8nRes = await execFileSafe(candidate, ["--version"]);
        if (n8nRes.ok && n8nRes.stdout) {
          n8nVersion = extractSemver(n8nRes.stdout) ?? n8nRes.stdout.split(/\r?\n/)[0].trim();
          n8nPath = candidate;
          break;
        }
      }
    }
  }

  if (!n8nVersion) {
    for (const dir of searchDirs) {
      const moduleRoots =
        process.platform === "win32"
          ? [path.join(dir, "node_modules", "n8n")]
          : [path.join(dir, "..", "lib", "node_modules", "n8n"), path.join(dir, "node_modules", "n8n")];
      for (const modRoot of moduleRoots) {
        const n8nJsBin = path.join(modRoot, "bin", "n8n");
        if (!isFilePresent(n8nJsBin)) continue;
        const shimPath =
          process.platform === "win32" && isFilePresent(path.join(dir, "n8n.cmd"))
            ? path.join(dir, "n8n.cmd")
            : n8nJsBin;
        const n8nRes = await execFileSafe(nodeBin, [n8nJsBin, "--version"]);
        if (n8nRes.ok && n8nRes.stdout) {
          n8nVersion = extractSemver(n8nRes.stdout) ?? n8nRes.stdout.split(/\r?\n/)[0].trim();
          n8nPath = shimPath;
          break;
        }
        // Fallback to reading global n8n package.json if cold startup exceeded 2.5s timeout
        const pkgJsonPath = path.join(modRoot, "package.json");
        if (isFilePresent(pkgJsonPath)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as Record<string, unknown>;
            if (typeof parsed.version === "string" && parsed.version.trim()) {
              n8nVersion = parsed.version.trim();
              n8nPath = shimPath;
              break;
            }
          } catch {
            // Ignore malformed package.json
          }
        }
      }
      if (n8nVersion) break;
    }
  }

  return {
    nodeVersion,
    nodeSupported,
    npmAvailable,
    n8nVersion,
    n8nPath,
  };
}

async function detectDocker(): Promise<{
  dockerAvailable: boolean;
  dockerContainerRunning: boolean;
  dockerExposed: boolean;
  dockerPort: number | null;
  dockerDataInVolume: boolean;
}> {
  const dockerBin = locateDockerBinary();
  const verRes = await execFileSafe(dockerBin, ["--version"]);
  if (!verRes.ok || !verRes.stdout) {
    return {
      dockerAvailable: false, dockerContainerRunning: false, dockerExposed: false, dockerPort: null, dockerDataInVolume: false,
    };
  }
  const [psRes, portsRes, mountsRes] = await Promise.all([
    execFileSafe(dockerBin, ["ps", "--filter", "name=^/vibecode-n8n$", "--format", "{{.Names}}"]),
    execFileSafe(dockerBin, ["inspect", "--format", "{{json .HostConfig.PortBindings}}", "vibecode-n8n"]),
    execFileSafe(dockerBin, ["inspect", "--format", "{{json .Mounts}}", "vibecode-n8n"]),
  ]);
  const dockerContainerRunning =
    psRes.ok &&
    psRes.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .includes("vibecode-n8n");
  return {
    dockerAvailable: true,
    dockerContainerRunning,
    dockerExposed: portsRes.ok && isExposedPortBinding(portsRes.stdout),
    dockerPort: portsRes.ok ? hostPortOf(portsRes.stdout) : null,
    dockerDataInVolume: mountsRes.ok && isDataInVolume(mountsRes.stdout),
  };
}

/** Reads what `docker inspect` says about the ports of a container. */
export function isExposedPortBinding(json: string): boolean {
  try {
    const bindings = JSON.parse(json) as Record<string, { HostIp?: string }[] | null> | null;
    return Object.values(bindings ?? {})
      .flatMap((list) => list ?? [])
      .some(({ HostIp }) => !HostIp || !/^(127\.|::1$)/.test(HostIp));
  } catch {
    return false;
  }
}

export function hostPortOf(json: string): number | null {
  try {
    const bindings = JSON.parse(json) as Record<string, { HostPort?: string }[] | null> | null;
    return Number(bindings?.["5678/tcp"]?.[0]?.HostPort) || null;
  } catch {
    return null;
  }
}

export function isDataInVolume(json: string): boolean {
  try {
    const mounts = JSON.parse(json) as { Type?: string; Name?: string; Destination?: string }[] | null;
    return (mounts ?? []).some((m) => m.Type === "volume" && m.Name === N8N_VOLUME && m.Destination === N8N_DATA_DIR);
  } catch {
    return false;
  }
}

function resolveHealthOrigin(localUrl?: string): string {
  if (!localUrl?.trim()) return DEFAULT_LOCAL_N8N_ORIGIN;
  try {
    const parsed = new URL(localUrl.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // Fall back to default local origin
  }
  return DEFAULT_LOCAL_N8N_ORIGIN;
}

export async function checkN8nServerHealth(
  localUrl?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const origin = resolveHealthOrigin(localUrl);
  try {
    const res = await fetchImpl(`${origin}/healthz`, {
      method: "GET",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

export async function detectN8nLocalEnv(
  localUrl?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<N8nLocalEnvStatus> {
  const [nodeAndN8n, docker, serverRunning] = await Promise.all([
    detectNodeAndN8n(),
    detectDocker(),
    checkN8nServerHealth(localUrl, fetchImpl),
  ]);
  return {
    ...nodeAndN8n,
    ...docker,
    serverRunning,
  };
}
