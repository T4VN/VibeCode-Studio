import { tr } from "@vibecode/studio-ui";
import path from "node:path";
import { findBrowser } from "./agents/browser.ts";
import { findOnPath } from "./agents/cli-locator.ts";
import { candidatePathDirs, execFileSafe, extractSemver, isFileRunnable, locateNodeBinary, parseNodeMajorMinor } from "./automation/n8n-runtime.ts";
import { resolveCfCommand } from "./cf-cli.ts";

/** Which programs this computer has for websites. It only looks: it installs nothing. */

export interface MachineTool {
  readonly id: "node" | "git" | "cf" | "browser";
  readonly label: string;
  readonly state: "ready" | "outdated" | "missing";
  /** The version or name that was found. */
  readonly found: string;
  readonly purpose: string;
  /** The maker's own download page. */
  readonly url?: string;
  /** For the user to run. */
  readonly command?: string;
}

/** What `cf` asks for. Vite needs less. */
const MIN_NODE = { major: 22, minor: 19 };

export function nodeState(version: string): MachineTool["state"] {
  const found = parseNodeMajorMinor(version);
  if (!found) return "missing";
  return found.major > MIN_NODE.major || (found.major === MIN_NODE.major && found.minor >= MIN_NODE.minor) ? "ready" : "outdated";
}

async function versionOf(file: string): Promise<string> {
  const { ok, stdout } = await execFileSafe(file, ["--version"]);
  return ok ? (extractSemver(stdout) ?? "") : "";
}

async function gitVersion(): Promise<string> {
  const name = process.platform === "win32" ? "git.exe" : "git";
  const dirs = [...candidatePathDirs(), ...(process.platform === "win32" ? [path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "cmd")] : [])];
  const file = findOnPath("git") ?? dirs.map((dir) => path.join(dir, name)).find(isFileRunnable);
  if (!file) return "";
  // On a Mac without the developer tools this file is only a stand-in, and starting it opens an installer.
  if (process.platform === "darwin" && file === "/usr/bin/git" && !(await execFileSafe("/usr/bin/xcode-select", ["-p"])).ok) return "";
  return versionOf(file);
}

export async function checkMachine(browserPath = "", project?: { readonly dir: string; readonly root: string }): Promise<MachineTool[]> {
  const [node, git] = await Promise.all([versionOf(locateNodeBinary()), gitVersion()]);
  const cf = resolveCfCommand(project);
  const browser = findBrowser(browserPath);
  return [
    { id: "node", label: "Node.js", state: nodeState(node), found: node, purpose: tr("Để chạy dự án React, Vite và cài thư viện."), url: "https://nodejs.org/" },
    { id: "git", label: "Git", state: git ? "ready" : "missing", found: git, purpose: tr("Để lưu lịch sử thay đổi và đưa web lên GitHub Pages."), url: "https://git-scm.com/downloads" },
    {
      id: "cf", label: "Cloudflare cf", state: cf.source === "missing" ? "missing" : "ready",
      found: cf.source === "local" ? tr("Có trong dự án này") : "",
      purpose: tr("Để chạy thử và đưa web lên Cloudflare. Cần có Node.js trước."), command: "npm install -g cf",
    },
    { id: "browser", label: "Edge / Chrome", state: browser ? "ready" : "missing", found: browser?.name ?? "", purpose: tr("Để UI Check mở thử trang web."), url: "https://www.google.com/chrome/" },
  ];
}
