import { tr } from "./texts.ts";
import { toSlug } from "./slug.ts";
import type { DeployFile } from "./types.ts";

interface SecretPattern {
  name: string;
  regex: RegExp;
}

const SECRET_PATTERNS: readonly SecretPattern[] = [
  { name: "OpenAI API Key", regex: /\bsk-(?:proj|svcacct)-[A-Za-z0-9_-]{16,}/g },
  { name: "Anthropic API Key", regex: /\bsk-ant-[A-Za-z0-9_-]{16,}/g },
  { name: "Google/Gemini API Key", regex: /\bAIzaSy[0-9A-Za-z_-]{20,}/g },
  { name: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "GitHub Token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g },
  { name: "GitHub Fine-Grained PAT", regex: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
  { name: "Slack Token", regex: /\bxox[baprs]-[A-Za-z0-9-]{15,}/g },
  { name: "OpenRouter API Key", regex: /\bsk-or-v1-[A-Za-z0-9]{32,}/g },
  { name: "Stripe Live Key", regex: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}/g },
  { name: "xAI API Key", regex: /\bxai-[A-Za-z0-9]{32,}/g },
  { name: "Groq API Key", regex: /\bgsk_[A-Za-z0-9]{32,}/g },
  { name: "Hugging Face Token", regex: /\bhf_[A-Za-z0-9]{30,}/g },
  { name: "npm Token", regex: /\bnpm_[A-Za-z0-9]{36}/g },
  { name: "GitLab Token", regex: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { name: "SendGrid API Key", regex: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{32,}/g },
  { name: "Private Key Block", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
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
    for (const pattern of SECRET_PATTERNS) {
      pattern.regex.lastIndex = 0;
      if (pattern.regex.test(file.content)) {
        findings.push(tr`${file.path}: có ${pattern.name}`);
      }
    }
  }
  return findings;
}

/** For code that an AI should look at: the keys in it are replaced, the code around them stays. */
export function hideSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((out, { name, regex }) => out.replace(regex, `[${name} hidden]`), text);
}

/**
 * Sanitizes a project name into a valid lowercase slug for package/worker names.
 */
export function sanitizeProjectSlug(rawName: string): string {
  return toSlug(rawName) || "vibecode-app";
}
