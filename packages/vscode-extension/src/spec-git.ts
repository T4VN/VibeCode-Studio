import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { findOnPath } from "./agents/cli-locator.ts";
import { runProcess } from "./agents/cli-process.ts";
import { isSecretFile } from "./agents/workspace-copy.ts";
import { slugifySpecName } from "./specs.ts";

/** What Git knows about the project, as text for the AI. Reads only. */

/** Suggests a valid Multi-Spec slug derived from a Git branch name (e.g. "feat/checkout-v2" -> "checkout-v2"). */
export function suggestSpecSlugFromBranch(branchName: string): string {
  const stripped = branchName.trim().replace(/^(?:refs\/(?:heads|remotes\/[^/]+)\/)?/, "");
  return slugifySpecName(stripped) || "branch-spec";
}

const MAX_DIFF_CHARS = 60_000;
const MAX_LOG_CHARS = 30_000;
const MAX_OUTPUT_CHARS = 8 * 1024 * 1024;
/** Long, and they say nothing about what the program does. */
const NOISE = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "*.lock", "*.min.js", "*.map", "*.snap"];

async function git(root: string, args: readonly string[]): Promise<string | null> {
  const command = findOnPath("git");
  if (!command) throw new Error(tr("Máy chưa cài Git."));
  let stdout = "";
  const result = await runProcess({
    command,
    // Settings of a project must not start other programs here.
    args: ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", "--no-pager", ...args],
    cwd: root,
    env: { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
    timeoutMs: 30_000,
    onStdout: (chunk) => {
      if (stdout.length < MAX_OUTPUT_CHARS) stdout += chunk;
    },
  });
  return result.ending === "exit" && result.exitCode === 0 ? stdout : null;
}

const listLines = (text: string | null): string[] => (text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

async function needRepository(root: string): Promise<void> {
  if ((await git(root, ["rev-parse", "--verify", "HEAD"])) === null) throw new Error(tr("Dự án này chưa dùng Git hoặc chưa có commit nào."));
}

export interface BranchList {
  readonly current: string;
  /** The most likely one to compare with is the first. */
  readonly others: readonly string[];
}

export async function listBranches(root: string): Promise<BranchList> {
  await needRepository(root);
  const [current = "HEAD"] = listLines(await git(root, ["rev-parse", "--abbrev-ref", "HEAD"]));
  const [main = ""] = listLines(await git(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]));
  const names = listLines(
    await git(root, ["for-each-ref", "--sort=-committerdate", "--format=%(refname) %(refname:short) %(symref)", "refs/heads", "refs/remotes"]),
  )
    .map((line) => line.split(" "))
    .filter(([, name, symref]) => !symref && name !== current)
    .map(([, name]) => name);
  const likely = [main, main.replace(/^[^/]+\//, ""), "main", "master", "develop"].filter((name) => name && names.includes(name));
  return { current, others: [...new Set([...likely, ...names])] };
}

export async function listTags(root: string): Promise<string[]> {
  await needRepository(root);
  return listLines(await git(root, ["tag", "--merged", "HEAD", "--sort=-creatordate"])).slice(0, 30);
}

const hasSecret = (text: string): boolean => scanFilesForLeakedSecrets([{ path: "changes.diff", content: text }]).length > 0;

/** Names and mail addresses of people do not belong in what the AI gets. */
const cleanLog = (log: string): string =>
  log
    .split(/\r?\n/)
    .filter((line) => !/^\s*[\w-]+-by:/i.test(line) && !hasSecret(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}\n[cut: the rest is too long]` : text);

export interface BranchChanges {
  readonly text: string;
  /** Something in the change looks like a key, so only names and commit messages are in `text`. */
  readonly withoutCode: boolean;
}

/** Everything that is different since the branch left `base`, also what is not committed yet. */
export async function describeBranch(root: string, base: string): Promise<BranchChanges> {
  const [from] = listLines(await git(root, ["merge-base", base, "HEAD"]));
  if (!from) throw new Error(tr`Nhánh này và ${base} không có điểm chung.`);
  const split = (text: string | null) => (text ?? "").split("\0").filter((file) => file && !isSecretFile(file));
  const [changed, fresh, log] = await Promise.all([
    git(root, ["diff", "--no-ext-diff", "--name-only", "--relative", "-z", from]).then(split),
    git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).then(split),
    git(root, ["log", "--no-merges", "--format=- %s", `${from}..HEAD`, "--", "."]),
  ]);
  if (changed.length + fresh.length === 0) throw new Error(tr`Nhánh này chưa có thay đổi nào so với ${base}.`);
  const hidden = [".env", ".env.*", ".dev.vars*", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".npmrc", ".netrc"];
  const skip = [...hidden, ...NOISE].map((glob) => `:(exclude,glob,icase)**/${glob}`);
  const diff = await git(root, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--relative", from, "--", ".", ...skip, ":(exclude).vibecode/specs"]);
  const withoutCode = diff === null || hasSecret(diff);
  return {
    withoutCode,
    text: [
      `Commits:\n${cut(cleanLog(log ?? ""), 8_000) || "(none yet)"}`,
      `Changed files:\n${changed.slice(0, 200).join("\n") || "(none)"}`,
      fresh.length ? `New files that Git does not track yet:\n${fresh.slice(0, 100).join("\n")}` : "",
      withoutCode ? "The change itself is not shown here, because it may hold a secret." : `Change:\n${cut(diff, MAX_DIFF_CHARS)}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

/** Commit messages since `from`, or all of them. Empty when there are none. */
export async function readCommits(root: string, from: string | null): Promise<string> {
  const log = await git(root, ["log", "--no-merges", "--format=- %s%n%w(0,2,2)%b", from ? `${from}..HEAD` : "HEAD", "--", "."]);
  return cut(cleanLog(log ?? ""), MAX_LOG_CHARS);
}
