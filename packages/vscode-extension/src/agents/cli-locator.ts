import { tr } from "@vibecode/studio-ui";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runProcess } from "./cli-process.ts";
import { probeAcp, type AcpProbe } from "./acp-backend.ts";
import { isAcpAgentId, type AcpAgentId, type CliAgentId } from "./types.ts";

export interface CliInfo {
  readonly id: CliAgentId;
  readonly label: string;
  readonly binary: string;
  /** Empty where the maker has no command for it. */
  readonly installCommand: { readonly win32: string; readonly posix: string };
  /** The page to open where there is no command. */
  readonly installUrl?: string;
  readonly loginArgs: readonly string[];
  readonly statusArgs: readonly string[];
  readonly quotaArgs?: readonly string[];
  readonly usageUrl: string;
  /** With one of these set, the CLI may bill per API call instead of using the subscription. */
  readonly billingEnvVars: readonly string[];
}

export const CLI_INFO: Readonly<Record<CliAgentId, CliInfo>> = {
  "claude-code": {
    id: "claude-code",
    label: "Claude Code",
    binary: "claude",
    installCommand: {
      win32: "irm https://claude.ai/install.ps1 | iex",
      posix: "curl -fsSL https://claude.ai/install.sh | bash",
    },
    loginArgs: ["auth", "login"],
    statusArgs: ["auth", "status", "--json"],
    usageUrl: "https://claude.ai/settings/usage",
    billingEnvVars: ["ANTHROPIC_API_KEY"],
  },
  codex: {
    id: "codex",
    label: "Codex",
    binary: "codex",
    installCommand: {
      win32: "irm https://chatgpt.com/codex/install.ps1 | iex",
      posix: "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
    },
    loginArgs: ["login"],
    statusArgs: ["login", "status"],
    usageUrl: "https://chatgpt.com/codex",
    billingEnvVars: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  },
  antigravity: {
    id: "antigravity",
    label: "Antigravity",
    binary: "agy",
    installCommand: {
      win32: "irm https://antigravity.google/cli/install.ps1 | iex",
      posix: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
    },
    loginArgs: ["login"],
    statusArgs: ["login", "--status"],
    quotaArgs: ["usage", "--json"],
    usageUrl: "https://antigravity.google/",
    billingEnvVars: ["GEMINI_API_KEY"],
  },
  grok: {
    id: "grok",
    label: "Grok Build",
    binary: "grok",
    installCommand: {
      win32: "irm https://x.ai/cli/unified/install.ps1 | iex",
      posix: "curl -fsSL https://x.ai/cli/unified/install.sh | bash",
    },
    loginArgs: ["login"],
    statusArgs: [],
    usageUrl: "https://grok.com/",
    billingEnvVars: ["XAI_API_KEY"],
  },
  opencode: {
    id: "opencode",
    label: "OpenCode",
    binary: "opencode",
    installCommand: { win32: "", posix: "curl -fsSL https://opencode.ai/v2/install | bash" },
    installUrl: "https://opencode.ai/download",
    loginArgs: ["auth", "login"],
    statusArgs: [],
    usageUrl: "https://opencode.ai/",
    billingEnvVars: ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"],
  },
  kiro: {
    id: "kiro",
    label: "Kiro CLI",
    binary: "kiro-cli",
    installCommand: {
      win32: "irm 'https://cli.kiro.dev/install.ps1' | iex",
      posix: "curl -fsSL https://cli.kiro.dev/install | bash",
    },
    installUrl: "https://kiro.dev/cli/",
    loginArgs: ["login"],
    statusArgs: [],
    usageUrl: "https://kiro.dev/",
    billingEnvVars: ["KIRO_API_KEY"],
  },
  copilot: {
    id: "copilot",
    label: "GitHub Copilot CLI",
    binary: "copilot",
    installCommand: {
      win32: "winget install --id GitHub.Copilot -e",
      posix: "curl -fsSL https://gh.io/copilot-install | bash",
    },
    installUrl: "https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli",
    loginArgs: ["login"],
    statusArgs: [],
    usageUrl: "https://github.com/settings/copilot",
    billingEnvVars: ["COPILOT_PROVIDER_API_KEY"],
  },
  // The program that the user names in the settings.
  acp: {
    id: "acp",
    label: "ACP",
    binary: "",
    installCommand: { win32: "", posix: "" },
    installUrl: "https://agentclientprotocol.com/get-started/agents",
    loginArgs: [],
    statusArgs: [],
    usageUrl: "https://agentclientprotocol.com/get-started/agents",
    billingEnvVars: [],
  },
};

function isRunnable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Looks a program up in PATH. Relative PATH entries are ignored, so a file inside the opened
 * project can never be picked. On Windows only `.exe` counts: `.cmd` shims need a shell.
 */
export function findOnPath(binary: string): string | null {
  const file = process.platform === "win32" ? `${binary}.exe` : binary;
  for (const entry of (process.env.PATH ?? "").split(path.delimiter)) {
    const dir = entry.trim().replace(/^"|"$/g, "");
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, file);
    if (isRunnable(candidate)) return candidate;
  }
  return null;
}

/** An editor that is already open does not see PATH changes made by an installer. */
function defaultInstallDirs(id: CliAgentId): string[] {
  const dirs = [path.join(os.homedir(), ".local", "bin")];
  if (id === "grok") dirs.unshift(path.join(process.env.GROK_HOME ?? path.join(os.homedir(), ".grok"), "bin"));
  if (id === "opencode") dirs.unshift(path.join(os.homedir(), ".opencode", "bin"));
  if (id === "kiro") dirs.unshift(path.join(os.homedir(), ".kiro", "bin"));
  if (id === "copilot") dirs.unshift(path.join(os.homedir(), ".copilot", "bin"));
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
    const roaming = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
    if (id === "codex") dirs.unshift(path.join(local, "Programs", "OpenAI", "Codex", "bin"));
    if (id === "antigravity") dirs.unshift(path.join(local, "agy", "bin"));
    if (id === "kiro") dirs.unshift(path.join(local, "Programs", "Kiro", "bin"));
    if (id === "copilot") {
      dirs.unshift(
        path.join(local, "Microsoft", "WinGet", "Links"),
        path.join(roaming, "npm", "node_modules", "@github", `copilot-win32-${process.arch}`),
        path.join(roaming, "npm", "node_modules", "@github", "copilot", "node_modules", "@github", `copilot-win32-${process.arch}`),
        path.join(local, "Programs", "GitHub Copilot", "bin"),
      );
    }
  } else {
    dirs.push("/opt/homebrew/bin", "/usr/local/bin");
  }
  return dirs;
}

function compareSemverDesc(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10));
  const pb = b.split(".").map((n) => Number.parseInt(n, 10));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = Number.isFinite(pa[i]) ? pa[i] : 0;
    const nb = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (nb !== na) return nb - na;
  }
  return b.localeCompare(a);
}

function readDirNames(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

/**
 * Finds Claude Desktop MSIX bundled `claude.exe` on Windows
 * (`%LOCALAPPDATA%\Claude-Data\*\claude-code\<version>\*\claude.exe` or `%APPDATA%\Claude\claude-code\<version>\claude.exe`).
 */
export function findClaudeDesktopBundledBinary(localAppData?: string, appData?: string): string | null {
  if (process.platform !== "win32" && localAppData === undefined && appData === undefined) {
    return null;
  }
  const localRoot = localAppData ?? process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
  const roamingRoot = appData ?? process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
  const candidates: Array<{ version: string; filePath: string }> = [];

  const claudeDataDir = path.join(localRoot, "Claude-Data");
  for (const pkg of readDirNames(claudeDataDir)) {
    const ccDir = path.join(claudeDataDir, pkg, "claude-code");
    for (const ver of readDirNames(ccDir)) {
      const verDir = path.join(ccDir, ver);
      const direct = path.join(verDir, "claude.exe");
      if (isRunnable(direct)) {
        candidates.push({ version: ver, filePath: direct });
      }
      for (const build of readDirNames(verDir)) {
        const nested = path.join(verDir, build, "claude.exe");
        if (isRunnable(nested)) {
          candidates.push({ version: ver, filePath: nested });
        }
      }
    }
  }

  const roamingCcDir = path.join(roamingRoot, "Claude", "claude-code");
  for (const ver of readDirNames(roamingCcDir)) {
    const candidate = path.join(roamingCcDir, ver, "claude.exe");
    if (isRunnable(candidate)) {
      candidates.push({ version: ver, filePath: candidate });
    }
  }

  candidates.sort((a, b) => compareSemverDesc(a.version, b.version));
  return candidates[0]?.filePath ?? null;
}

export function locateCli(id: CliAgentId, configuredPath = ""): string | null {
  const override = configuredPath.trim();
  if (override) {
    const usable =
      path.isAbsolute(override) &&
      isRunnable(override) &&
      (process.platform !== "win32" || /\.exe$/i.test(override));
    return usable ? override : null;
  }
  const { binary } = CLI_INFO[id];
  if (!binary) return null;
  const file = process.platform === "win32" ? `${binary}.exe` : binary;
  return (
    findOnPath(binary) ??
    defaultInstallDirs(id)
      .map((dir) => path.join(dir, file))
      .find(isRunnable) ??
    (id === "claude-code" && process.platform === "win32" ? findClaudeDesktopBundledBinary() : null) ??
    null
  );
}

export interface CliStatus {
  readonly id: CliAgentId;
  readonly path: string | null;
  readonly version: string | null;
  readonly auth: "signed-in" | "signed-out" | "unknown";
  readonly account?: string | null;
  readonly plan?: string | null;
  readonly quotaSummary?: string | null;
}

type JsonRecord = Record<string, unknown>;

const ANSI_ESCAPE_RE = /\x1B\[[0-9;]*[A-Za-z]/g;
const SECRET_TOKEN_RE =
  /^(?:sk-|rk-|pk-|ant-|gh[pousr]_|github_pat_|xox[abprs]-|AKIA[0-9A-Z]{8,}|AIza[0-9A-Za-z_-]{10,}|ya29\.|eyJ[A-Za-z0-9_-]{6,}\.|Bearer\b)/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IGNORED_ACCOUNT_WORDS = new Set([
  "true",
  "false",
  "null",
  "none",
  "unknown",
  "anonymous",
  "guest",
  "user",
  "account",
  "default",
  "chatgpt",
  "claude",
  "claude.ai",
  "antigravity",
  "google",
  "openai",
  "anthropic",
  "api",
  "apikey",
  "api_key",
  "api-key",
  "oauth",
  "firstparty",
]);

const IGNORED_PLAN_WORDS = new Set([
  "true",
  "false",
  "null",
  "none",
  "unknown",
  "default",
  "firstparty",
  "claude.ai",
  "oauth",
  "google oauth",
  "browser",
  "stored",
]);

const PLAN_PRETTY_NAMES: Readonly<Record<string, string>> = {
  free: "Free",
  pro: "Pro",
  plus: "Plus",
  max: "Max",
  max_5x: "Max 5x",
  "max-5x": "Max 5x",
  max_20x: "Max 20x",
  "max-20x": "Max 20x",
  team: "Team",
  team_standard: "Team Standard",
  "team-standard": "Team Standard",
  team_premium: "Team Premium",
  "team-premium": "Team Premium",
  enterprise: "Enterprise",
  ultra: "Ultra",
  google_ai_pro: "Google AI Pro",
  google_ai_ultra: "Google AI Ultra",
  google_ai_plus: "Google AI Plus",
  chatgpt_plus: "ChatGPT Plus",
  chatgpt_pro: "ChatGPT Pro",
  chatgpt_team: "ChatGPT Team",
  api: "API Key",
  api_key: "API Key",
  "api-key": "API Key",
  console: "API Console",
  payg: "Pay-As-You-Go",
  pay_as_you_go: "Pay-As-You-Go",
};

function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, "");
}

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

export function looksLikeToken(raw: string): boolean {
  const clean = raw.trim().replace(/^["'`(<[]+|["'`.)>\],;:!?]+$/g, "");
  if (!clean) return false;
  if (SECRET_TOKEN_RE.test(clean)) return true;
  if (UUID_RE.test(clean)) return true;
  if (!clean.includes("@") && clean.length > 64) return true;
  if (
    !clean.includes("@") &&
    clean.length >= 32 &&
    /^[A-Za-z0-9+/=_.:-]+$/.test(clean) &&
    (/[0-9]/.test(clean) || /[A-Z].*[a-z]|[a-z].*[A-Z]/.test(clean) || /[_+/=-]/.test(clean))
  ) {
    return true;
  }
  return false;
}

function sanitizeAccount(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripAnsi(raw)
    .trim()
    .replace(/^["'`(<[]+|["'`,;)>\]!?]+$/g, "")
    .replace(/\.+$/, "")
    .trim();
  if (cleaned.length < 2 || cleaned.length > 96) return null;
  if (/[\r\n\t]/.test(cleaned)) return null;
  if (IGNORED_ACCOUNT_WORDS.has(cleaned.toLowerCase())) return null;
  if (cleaned.split(/\s+/).some(looksLikeToken) || looksLikeToken(cleaned)) return null;
  if (cleaned.includes("@")) {
    return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(cleaned) ? cleaned : null;
  }
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(cleaned) ? cleaned : null;
}

function sanitizePlan(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripAnsi(raw)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'`(<[]+|["'`.)>\],;:!?]+$/g, "")
    .trim();
  if (!cleaned || cleaned.length > 40) return null;
  const lower = cleaned.toLowerCase();
  if (IGNORED_PLAN_WORDS.has(lower)) return null;
  if (cleaned.includes("@")) return null;
  if (cleaned.split(/\s+/).some(looksLikeToken) || looksLikeToken(cleaned)) return null;
  if (PLAN_PRETTY_NAMES[lower]) return PLAN_PRETTY_NAMES[lower];
  if (/^[a-z][a-z0-9_-]*$/.test(cleaned)) {
    return cleaned
      .split(/[_-]+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }
  return /^[A-Za-z0-9][A-Za-z0-9 +/_.-]{0,39}$/.test(cleaned) ? cleaned : null;
}

function sanitizeQuotaSummary(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripAnsi(raw).replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  const safeWords = cleaned.split(" ").filter((w) => !looksLikeToken(w));
  if (safeWords.length === 0) return null;
  const joined = safeWords.join(" ").trim();
  if (!joined) return null;
  return joined.length > 120 ? `${joined.slice(0, 117)}...` : joined;
}

function formatQuotaWindowLabel(windowRaw: string, nameRaw: string): string {
  const combined = `${windowRaw} ${nameRaw}`.toLowerCase();
  if (windowRaw.toLowerCase() === "5h" || /five[- ]hour|5[- ]?h(?:our)?/.test(combined)) return "5h";
  if (windowRaw.toLowerCase() === "weekly" || /weekly/.test(combined)) return tr("tuần");
  if (windowRaw.toLowerCase() === "daily" || /daily/.test(combined)) return tr("ngày");
  if (windowRaw.toLowerCase() === "monthly" || /monthly/.test(combined)) return tr("tháng");
  return (windowRaw || nameRaw || tr("giới hạn")).trim().slice(0, 20);
}

function extractAgyUsageQuota(json: JsonRecord): string | null {
  const cmd = asRecord(json.command);
  const data = cmd ? asRecord(cmd.data) : null;
  const groups = data && Array.isArray(data.groups) ? data.groups : null;
  if (!groups) return null;
  const parts: string[] = [];
  for (const g of groups) {
    const group = asRecord(g);
    const buckets = group && Array.isArray(group.buckets) ? group.buckets : [];
    for (const b of buckets) {
      const bucket = asRecord(b);
      if (!bucket || typeof bucket.remaining_fraction !== "number") continue;
      const pct = Math.round(Math.max(0, Math.min(1, bucket.remaining_fraction)) * 100);
      const label = formatQuotaWindowLabel(
        typeof bucket.window === "string" ? bucket.window : "",
        typeof bucket.name === "string" ? bucket.name : "",
      );
      parts.push(tr`${label} còn ${pct}%`);
    }
  }
  return parts.length > 0 ? sanitizeQuotaSummary(tr`Hạn mức: ${parts.slice(0, 4).join(", ")}`) : null;
}

function extractJsonObjects(raw: string): { objects: JsonRecord[]; nonJsonLines: string[] } {
  const objects: JsonRecord[] = [];
  const nonJsonLines: string[] = [];
  const trimmed = raw.trim();
  if (!trimmed) return { objects, nonJsonLines };

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = asRecord(JSON.parse(trimmed));
      if (parsed) return { objects: [parsed], nonJsonLines: [] };
    } catch {
      // Fall through to line-by-line extraction (e.g. text line + JSON line).
    }
  }

  const lines = raw.split(/\r?\n/);
  let block = "";
  let depth = 0;
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (depth === 0 && t.startsWith("{")) {
      try {
        const single = asRecord(JSON.parse(t));
        if (single) {
          objects.push(single);
          continue;
        }
      } catch {
        // Might be multi-line pretty-printed JSON.
      }
      block = line;
      for (const ch of t) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
      }
      if (depth <= 0) {
        depth = 0;
        nonJsonLines.push(line);
        block = "";
      }
      continue;
    }
    if (depth > 0) {
      block += `\n${line}`;
      for (const ch of t) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
      }
      if (depth <= 0) {
        depth = 0;
        try {
          const multi = asRecord(JSON.parse(block));
          if (multi) objects.push(multi);
          else nonJsonLines.push(block);
        } catch {
          nonJsonLines.push(block);
        }
        block = "";
      }
      continue;
    }
    nonJsonLines.push(line);
  }
  if (block) nonJsonLines.push(block);
  return { objects, nonJsonLines };
}

/**
 * Extracts signed-in account, subscription plan/tier, and CLI-reported quota summary
 * from official CLI status/usage outputs while scrubbing any token-like values.
 */
export function parseCliStatusDetails(
  id: CliAgentId,
  stdout: string,
  stderr = "",
): { account: string | null; plan: string | null; quotaSummary: string | null } {
  const combined = [stripAnsi(stdout), stripAnsi(stderr)].filter(Boolean).join("\n");
  if (!combined.trim()) return { account: null, plan: null, quotaSummary: null };

  const { objects, nonJsonLines } = extractJsonObjects(combined);
  let account: string | null = null;
  let plan: string | null = null;
  let quotaSummary: string | null = null;

  for (const json of objects) {
    if (json.loggedIn === false || json.authenticated === false || json.signedIn === false) {
      continue;
    }
    const accountObj = asRecord(json.account);
    const userObj = asRecord(json.user);
    const subObj = asRecord(json.subscription);
    const orgObj = asRecord(json.organization);

    if (!account) {
      const accountCandidates = [
        json.email,
        accountObj?.email,
        userObj?.email,
        json.username,
        accountObj?.username,
        userObj?.username,
        json.login,
        userObj?.login,
        typeof json.account === "string" ? json.account : null,
        typeof json.user === "string" ? json.user : null,
      ];
      for (const candidate of accountCandidates) {
        const clean = sanitizeAccount(candidate);
        if (clean) {
          account = clean;
          break;
        }
      }
    }

    if (!plan) {
      const planCandidates = [
        json.planTier,
        json.subscriptionType,
        json.plan,
        json.tier,
        subObj?.plan,
        subObj?.tier,
        subObj?.type,
        accountObj?.plan,
        accountObj?.tier,
        orgObj?.plan,
        json.billingType,
      ];
      for (const candidate of planCandidates) {
        const clean = sanitizePlan(candidate);
        if (clean) {
          plan = clean;
          break;
        }
      }
      if (!plan && id === "claude-code" && typeof json.authMethod === "string") {
        if (/api[_-]?key|console/i.test(json.authMethod)) {
          plan = sanitizePlan(json.authMethod);
        }
      }
    }

    if (!quotaSummary) {
      quotaSummary =
        extractAgyUsageQuota(json) ??
        sanitizeQuotaSummary(json.quotaSummary) ??
        sanitizeQuotaSummary(json.quota) ??
        sanitizeQuotaSummary(json.credits);
      if (!quotaSummary && typeof json.response === "string") {
        nonJsonLines.push(json.response);
      }
    }
  }

  const text = nonJsonLines.join("\n");
  if (text.trim()) {
    if (!account) {
      const asMatch =
        /(?:logged in|signed in|authenticated)\s+as\s+([^\s,()]+)(?:\s*\([^)]*\))?[.!]?/i.exec(text) ??
        /(?:^|\n)\s*(?:account|email|user(?:name)?)\s*:\s*([^\s,()]+)/i.exec(text);
      if (asMatch?.[1]) {
        account = sanitizeAccount(asMatch[1]);
      }
      if (!account) {
        const emailMatch = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(text);
        if (emailMatch?.[0]) {
          account = sanitizeAccount(emailMatch[0]);
        }
      }
    }

    if (!plan) {
      const labelledPlan = /(?:^|\n)\s*(?:plan|tier|subscription)\s*:\s*([^\r\n(]+)/i.exec(text);
      if (labelledPlan?.[1]) {
        plan = sanitizePlan(labelledPlan[1]);
      }
      if (!plan) {
        const namedPlan =
          /\b(Google AI (?:Pro|Ultra|Plus)|ChatGPT (?:Plus|Pro|Team|Enterprise|Free)|Claude (?:Pro|Max|Team|Enterprise|Free)|Team (?:Standard|Premium))\b/i.exec(
            text,
          ) ??
          /\(\s*(Pro|Max(?:\s*\d+x)?|Plus|Team|Enterprise|Free|Ultra)\s*(?:plan|tier)?\s*\)/i.exec(text) ??
          /\b(Pro|Max|Plus|Team|Enterprise|Free|Ultra)\s+(?:plan|tier|subscription)\b/i.exec(text);
        if (namedPlan?.[1]) {
          plan = sanitizePlan(namedPlan[1]);
        }
      }
      if (!plan && id === "codex") {
        if (/logged in using an? api key/i.test(text)) plan = "API Key";
        else if (/logged in using chatgpt/i.test(text)) plan = "ChatGPT";
      }
    }

    if (!quotaSummary) {
      const tsvParts: string[] = [];
      const tsvRe = /([^\t\r\n]+)\t+(Weekly|Five Hour|5-Hour|5h|Daily|Monthly)\s+Limit\s+Remaining\t+(\d+%)/gi;
      let match: RegExpExecArray | null;
      while ((match = tsvRe.exec(text)) !== null) {
        tsvParts.push(tr`${formatQuotaWindowLabel(match[2], match[2])} còn ${match[3]}`);
      }
      if (tsvParts.length > 0) {
        quotaSummary = sanitizeQuotaSummary(tr`Hạn mức: ${tsvParts.slice(0, 4).join(", ")}`);
      } else {
        const quotaLine =
          /(?:^|\n)\s*(quota|credits|remaining|usage(?:\s+limit)?)\s*:\s*([^\r\n]+)/i.exec(text);
        if (quotaLine?.[1] && quotaLine?.[2]) {
          const prefix =
            quotaLine[1].charAt(0).toUpperCase() + quotaLine[1].slice(1).toLowerCase();
          quotaSummary = sanitizeQuotaSummary(`${prefix}: ${quotaLine[2]}`);
        }
      }
    }
  }

  return { account, plan, quotaSummary };
}

const recentProbes = new Map<string, { at: number; answer: Promise<AcpProbe> }>();

/** The sign-in and the models come with the same greeting, so asking for both starts the agent once. */
export function askAcpAgent(id: AcpAgentId, command: string, args: readonly string[]): Promise<AcpProbe> {
  const key = JSON.stringify([id, command, args]);
  const known = recentProbes.get(key);
  if (known && Date.now() - known.at < 5_000) return known.answer;
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-acp-"));
  const answer = probeAcp({ id, command, args }, cwd).finally(() => {
    const entry = recentProbes.get(key);
    if (entry) entry.at = Date.now();
    fs.rm(cwd, { recursive: true, force: true, maxRetries: 3 }, () => {});
  });
  // While it runs, everyone waits for the same answer.
  recentProbes.set(key, { at: Number.MAX_SAFE_INTEGER, answer });
  return answer;
}

export async function readCliStatus(id: CliAgentId, configuredPath = "", acpArgs: readonly string[] = []): Promise<CliStatus> {
  const cliPath = locateCli(id, configuredPath);
  if (!cliPath) return { id, path: null, version: null, auth: "unknown" };

  const capture = async (args: readonly string[], timeoutMs = 15_000) => {
    let stdout = "";
    const result = await runProcess({
      command: cliPath,
      args,
      cwd: os.homedir(),
      timeoutMs,
      onStdout: (chunk) => {
        stdout = (stdout + chunk).slice(0, 20_000);
      },
    });
    return { ...result, stdout };
  };
  if (isAcpAgentId(id)) {
    // What the version option of the user's own agent is called is not known.
    const version = id === "acp" ? null : await capture(["--version"]);
    const { auth } = await askAcpAgent(id, cliPath, acpArgs);
    return { id, path: cliPath, version: /\d+\.\d+\.\d+[\w.-]*/.exec(version?.stdout ?? "")?.[0] ?? null, auth };
  }
  const quotaArgs = CLI_INFO[id].quotaArgs;
  const [version, status, quota] = await Promise.all([
    capture(["--version"]),
    capture(CLI_INFO[id].statusArgs),
    quotaArgs ? capture(quotaArgs, 10_000) : Promise.resolve(null),
  ]);

  // These CLIs document exit code 0 as signed in and 1 as signed out.
  const auth =
    status.ending !== "exit"
      ? "unknown"
      : status.exitCode === 0
        ? "signed-in"
        : status.exitCode === 1
          ? "signed-out"
          : "unknown";
  const quotaOk = quota && quota.ending === "exit" && quota.exitCode === 0;
  const details =
    auth === "signed-in"
      ? parseCliStatusDetails(
          id,
          [status.stdout, quotaOk ? quota.stdout : ""].filter(Boolean).join("\n"),
          [status.stderr, quotaOk ? quota.stderr : ""].filter(Boolean).join("\n"),
        )
      : { account: null, plan: null, quotaSummary: null };
  return {
    id,
    path: cliPath,
    version: /\d+\.\d+\.\d+[\w.-]*/.exec(version.stdout)?.[0] ?? null,
    auth,
    account: details.account,
    plan: details.plan,
    quotaSummary: details.quotaSummary,
  };
}
