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
        findings.push(`${file.path}: có ${pattern.name}`);
      }
    }
  }
  return findings;
}

/**
 * Sanitizes a project name into a valid lowercase slug for package/worker names.
 */
export function sanitizeProjectSlug(rawName: string): string {
  const slug = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "vibecode-app";
}
