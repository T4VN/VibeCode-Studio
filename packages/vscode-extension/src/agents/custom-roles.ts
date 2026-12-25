import { isAgentId, type AgentAccess, type AgentId } from "./types.ts";

export type CustomRoleStage = "before-plan" | "after-code" | "review";

export interface CustomRoleConfig {
  readonly id: string;
  readonly name: string;
  readonly stage: CustomRoleStage;
  readonly access: AgentAccess;
  readonly agent: AgentId | "";
  readonly instructions: string;
  readonly enabled: boolean;
}

export const CUSTOM_ROLE_STAGE_LABELS: Readonly<Record<CustomRoleStage, string>> = {
  "before-plan": "Trước khi lập kế hoạch",
  "after-code": "Sau khi viết code",
  review: "Cùng lúc rà soát",
};

export const PRESET_CUSTOM_ROLES: readonly CustomRoleConfig[] = [
  {
    id: "ui-ux-designer",
    name: "UI/UX Designer",
    stage: "before-plan",
    access: "read",
    agent: "",
    instructions:
      "Define clear visual hierarchy, responsive mobile/desktop breakpoints, dark/light contrast, typography, and accessible interactive states before planning.",
    enabled: true,
  },
  {
    id: "ui-polish",
    name: "UI Polish",
    stage: "after-code",
    access: "edit",
    agent: "",
    instructions:
      "Refine CSS spacing, transitions, hover/focus states, responsive rules, and dark/light mode styling without breaking existing logic.",
    enabled: true,
  },
  {
    id: "qa-tester",
    name: "QA Tester",
    stage: "review",
    access: "read",
    agent: "",
    instructions:
      "Audit edge cases, empty/loading/error states, broken user flows, and missing unit or integration tests.",
    enabled: true,
  },
  {
    id: "security-auditor",
    name: "Security Auditor",
    stage: "review",
    access: "read",
    agent: "",
    instructions:
      "Check for XSS, injection, leaked secrets, path traversal, missing auth/access checks, and unsafe redirects.",
    enabled: true,
  },
  {
    id: "seo-vn-legal",
    name: "SEO & Legal VN",
    stage: "review",
    access: "read",
    agent: "",
    instructions:
      "Check semantic headings, meta/OG tags, Core Web Vitals, and Vietnam Law 91/2025 privacy, terms, and consent compliance.",
    enabled: true,
  },
  {
    id: "n8n-architect",
    name: "n8n Architect",
    stage: "before-plan",
    access: "read",
    agent: "",
    instructions:
      "Design reliable n8n workflow JSON graphs (triggers, HTTP/AI nodes, error handling, retry, and environment/credential references with zero hardcoded secrets).",
    enabled: true,
  },
];

const MAX_CUSTOM_ROLES = 10;

export function isCustomRoleStage(value: unknown): value is CustomRoleStage {
  return value === "before-plan" || value === "after-code" || value === "review";
}

function slugifyRoleName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "custom-role";
}

export function createCustomRoleId(name: string, existingIds: ReadonlySet<string>): string {
  const base = slugifyRoleName(name);
  if (!existingIds.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}-${i}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

/** Sanitizes persisted or user-submitted custom roles, enforcing read-only outside after-code. */
export function sanitizeCustomRoles(raw: unknown): CustomRoleConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomRoleConfig[] = [];
  for (let i = 0; i < raw.length && out.length < MAX_CUSTOM_ROLES; i++) {
    const item = raw[i];
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 60) : "";
    if (!name) continue;
    const stage: CustomRoleStage = isCustomRoleStage(rec.stage) ? rec.stage : "review";
    // Only after-code may edit files; before-plan and review are strictly read-only in the sandbox.
    const access: AgentAccess = stage === "after-code" && rec.access === "edit" ? "edit" : "read";
    const agent: AgentId | "" = isAgentId(rec.agent) ? rec.agent : "";
    const instructions =
      typeof rec.instructions === "string" ? rec.instructions.trim().slice(0, 2000) : "";
    const enabled = rec.enabled !== false;
    const rawId = typeof rec.id === "string" ? slugifyRoleName(rec.id) : "";
    const id =
      rawId && !seen.has(rawId)
        ? rawId
        : createCustomRoleId(name || `role-${i + 1}`, seen);
    seen.add(id);
    out.push({ id, name, stage, access, agent, instructions, enabled });
  }
  return out;
}
