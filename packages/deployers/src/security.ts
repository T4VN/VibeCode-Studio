import { tr } from "./texts.ts";
import { toSlug } from "./slug.ts";
import type { DeployFile } from "./types.ts";

interface SecretPattern {
  name: string;
  regex: RegExp;
  /** Matches that are only an example, or work on no other computer. */
  ignore?: RegExp;
  /** Whether `ignore` also skips redaction in `hideSecrets()`. Default false so real local/Docker DB passwords are always masked. */
  ignoreInHide?: boolean;
}

/**
 * They also run in `grep -E` (see SECRET_GREP_PATTERN), so: no single quote, no lookahead, no \d or \w,
 * and [/] for a slash. `ignore` does not reach grep.
 */
const SECRET_PATTERNS: readonly SecretPattern[] = [
  { name: "OpenAI API Key", regex: /\bsk-(?:proj|svcacct)-[A-Za-z0-9_-]{16,}/g },
  { name: "Anthropic API Key", regex: /\bsk-ant-[A-Za-z0-9_-]{16,}/g },
  { name: "Google/Gemini API Key", regex: /\bAIzaSy[0-9A-Za-z_-]{20,}/g },
  { name: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "GitHub Token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g },
  { name: "GitHub Fine-Grained PAT", regex: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
  { name: "Slack Token", regex: /\bxox[baprs]-[A-Za-z0-9-]{15,}/g },
  { name: "OpenRouter API Key", regex: /\bsk-or-v1-[A-Za-z0-9]{32,}/g },
  {
    name: "Stripe Live Key",
    regex: /\b(?:sk|rk)[_-](?:live|test)[_-][A-Za-z0-9]{16,}/g,
    // Plain lowercase hyphenated slugs (e.g. sk-test-internationalization) are identifiers, not Stripe keys.
    ignore: /^(?:sk|rk)-(?:live|test)-[a-z]+$/,
    ignoreInHide: true,
  },
  { name: "xAI API Key", regex: /\bxai-[A-Za-z0-9]{32,}/g },
  { name: "Groq API Key", regex: /\bgsk_[A-Za-z0-9]{32,}/g },
  { name: "Hugging Face Token", regex: /\bhf_[A-Za-z0-9]{30,}/g },
  { name: "npm Token", regex: /\bnpm_[A-Za-z0-9]{36}/g },
  { name: "GitLab Token", regex: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { name: "SendGrid API Key", regex: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{32,}/g },
  { name: "Private Key Block", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
  { name: "OpenAI Legacy API Key", regex: /\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}\b/g },
  {
    name: "Database Connection URI",
    regex: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?):[/][/][A-Za-z0-9._%+-]*:[A-Za-z0-9._~%!*+=&^#?,;$-]{6,}@[A-Za-z0-9.-]+/g,
    // A stand-in for the password, or a host without a dot: localhost or a Docker service.
    ignore: /:(?:[$][A-Z0-9_]+|(?:your|my)?[-_]?(?:db[-_]?)?(?:password|passwd|pass|secret))@|@(?:127\.0\.0\.1|host\.docker\.internal|[A-Za-z0-9-]+)$/i,
  },
  { name: "Supabase Secret Key", regex: /\b(?:sbp_[a-f0-9]{40}|sb_secret_[A-Za-z0-9_-]{20,})/g },
  // "service_role" in base64, at each of its three positions. The public "anon" key does not match.
  // The lengths have a limit, or a long text without an end would take minutes. grep on a Mac allows 255.
  {
    name: "Supabase Service Role JWT",
    regex: /\beyJ[A-Za-z0-9_-]{10,200}\.eyJ[A-Za-z0-9_-]{0,255}(?:c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbGU)[A-Za-z0-9_-]{0,255}\.[A-Za-z0-9_-]{20,}/g,
  },
  { name: "Telegram Bot Token", regex: /\b[0-9]{8,10}:AA[A-Za-z0-9_-]{33}/g },
  // A bot token starts with the number of the bot in base64, so only a few letters can stand at each place.
  {
    name: "Discord Bot or Webhook",
    regex: /https:[/][/](?:ptb\.|canary\.)?discord(?:app)?\.com[/]api[/]webhooks[/][0-9]{17,20}[/][A-Za-z0-9_-]{60,}|\b(?:[MNO][DTjz][AEIMQUYcgk][w-z0-5]){5}[A-Za-z0-9]{3,7}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,38}/g,
  },
  { name: "Google OAuth Token", regex: /\bya29\.[A-Za-z0-9_-]{24,}/g },
];

/** The same patterns for `grep -E`, for checks that run without the app. */
export const SECRET_GREP_PATTERN = SECRET_PATTERNS.map((p) => p.regex.source.replaceAll("(?:", "(")).join("|");

/**
 * Scans deployment files for accidentally embedded API keys or private keys.
 * Returns a list of human-readable violation strings; empty array means clean.
 */
export function scanFilesForLeakedSecrets(files: readonly DeployFile[]): string[] {
  const findings: string[] = [];
  for (const file of files) {
    if (!file.content) continue;
    for (const { name, regex, ignore } of SECRET_PATTERNS) {
      if ([...file.content.matchAll(regex)].some(([match]) => !ignore?.test(match))) {
        findings.push(tr`${file.path}: có ${name}`);
      }
    }
  }
  return findings;
}

/** The scan needs only the first line of a private key, but the key itself is in the lines after it. */
const PRIVATE_KEY_BLOCK =
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----(?:[\s\S]{0,20000}?-----END [A-Z ]*PRIVATE KEY-----|[A-Za-z0-9+/=\s\\]*)/g;

/** For code that an AI should look at: the keys in it are replaced, the code around them stays. */
export function hideSecrets(text: string): string {
  return SECRET_PATTERNS.reduce(
    (out, { name, regex, ignore, ignoreInHide }) =>
      out.replace(regex, (match) => (ignoreInHide && ignore?.test(match) ? match : `[${name} hidden]`)),
    text.replace(PRIVATE_KEY_BLOCK, "[Private Key Block hidden]"),
  );
}

/**
 * Sanitizes a project name into a valid lowercase slug for package/worker names.
 */
export function sanitizeProjectSlug(rawName: string): string {
  return toSlug(rawName) || "vibecode-app";
}
