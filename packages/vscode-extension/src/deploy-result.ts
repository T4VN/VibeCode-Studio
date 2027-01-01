import type { DeployProviderId } from "@vibecode/deployers";
import { plainOutput } from "./terminal-failure.ts";

/** What a deploy command did, read from what it wrote. Nothing here needs the editor. */

/** How a command in a terminal ended, when the app could follow it. */
export type Ran =
  | { readonly kind: "ended"; readonly exitCode: number; readonly output: string }
  /** The shell does not tell the app about its commands. The command still runs. */
  | { readonly kind: "unknown" }
  | { readonly kind: "closed" };

export type DeployOutcome =
  | { readonly state: "done"; readonly url: string }
  /** GitHub got the code and builds the page on its own computers. */
  | { readonly state: "building"; readonly nothingNew: boolean }
  /** `ended`: the command worked, but it did not say where the page is. */
  | { readonly state: "unsure"; readonly ended: boolean }
  | { readonly state: "signed-out" }
  | { readonly state: "failed" };

const OWN_DOMAINS: Readonly<Record<DeployProviderId, readonly string[]>> = {
  cloudflare: ["workers.dev", "pages.dev"],
  vercel: ["vercel.app"],
  netlify: ["netlify.app"],
  "github-pages": ["github.io"],
};

/** The address of the page, or "". A page of another site in the output never counts. */
export function readAddress(provider: DeployProviderId, output: string): string {
  const hosts = (plainOutput(output).match(/https:\/\/[^\s"'<>()[\]{}|`\\]+/g) ?? []).flatMap((found) => {
    try {
      const url = new URL(found.replace(/[.,;:!?]+$/, ""));
      const isOwn = OWN_DOMAINS[provider].some((domain) => url.hostname.endsWith(`.${domain}`));
      return isOwn && !url.username && !url.password && !url.port ? [url.hostname] : [];
    } catch {
      return [];
    }
  });
  // They also print an address for only this version. It has the name of the project and more in it.
  const shortest = hosts.toSorted((a, b) => a.length - b.length)[0];
  return shortest ? `https://${shortest}` : "";
}

const SIGNED_OUT = /not (?:logged|signed) in|not authenticated|log ?in required|must (?:be logged|log) in|please (?:log|sign) in|unauthorized|authentication (?:error|failed|required)|no (?:existing )?credentials|(?:token|credentials)[^\n]{0,30} (?:is |are )?(?:not valid|invalid|expired)|\bauth login\b/i;

export function readOutcome(provider: DeployProviderId, ran: Ran): DeployOutcome {
  if (ran.kind !== "ended") return { state: "unsure", ended: false };
  // A command that failed can print an address too, so that comes second.
  if (ran.exitCode !== 0) return { state: provider !== "github-pages" && SIGNED_OUT.test(plainOutput(ran.output)) ? "signed-out" : "failed" };
  if (provider === "github-pages") return { state: "building", nothingNew: /Everything up-to-date/i.test(ran.output) };
  const url = readAddress(provider, ran.output);
  return url ? { state: "done", url } : { state: "unsure", ended: true };
}

/** `owner/name` of a remote on GitHub, or null. */
export function githubRepo(remote: string): string | null {
  const [, owner, name] = /^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote.trim()) ?? [];
  return owner && name ? `${owner}/${name}` : null;
}
