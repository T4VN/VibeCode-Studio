import type { TeamRole } from "./orchestrator.ts";

/** Ready-made teams. A template only adds focus to each role; who fills a role is set separately. */

export interface TeamTemplate {
  readonly label: string;
  readonly focus: Readonly<Partial<Record<TeamRole, string>>>;
}

export const TEAM_TEMPLATES = {
  standard: { label: "Thông thường", focus: {} },
  bugfix: {
    label: "Sửa lỗi",
    focus: {
      planner:
        "This is a bug fix. Find the cause in the code first and name it in the summary. Plan the smallest change that removes the cause, and a test that fails without it if the project has tests.",
      coder: "This is a bug fix. Change as little as possible and do not refactor unrelated code.",
      reviewer:
        "This is a bug fix. Check that the cause is fixed and not only the symptom, and that other callers still work.",
    },
  },
  ui: {
    label: "Giao diện web",
    focus: {
      planner: "This is interface work. Reuse the project's existing components and styles. Cover small screens.",
      coder:
        "This is interface work. Use semantic HTML, labels, keyboard access and visible focus. Handle the empty, loading and error states.",
      reviewer:
        "This is interface work. Check accessibility, small screens, long text, and the empty, loading and error states.",
    },
  },
  security: {
    label: "Bảo mật",
    focus: {
      planner:
        "This is security work. Follow untrusted input to where it is used and name each weakness in the summary.",
      coder: "This is security work. Validate at the trust boundary. Never weaken an existing check.",
      reviewer:
        "This is security work. Look for injection, missing access checks, leaked secrets, unsafe redirects and path traversal. Say how each could be used.",
    },
  },
  tests: {
    label: "Viết test",
    focus: {
      planner: "The task is to add tests. List the behaviours and edge cases to cover. Use the project's test tools.",
      coder:
        "The task is to add tests. Do not change product code to make a test pass. If a test shows a real bug, say so in your summary.",
      reviewer: "The task is to add tests. Check that each test can really fail and tests behaviour, not details.",
    },
  },
} as const satisfies Record<string, TeamTemplate>;

export type TeamTemplateId = keyof typeof TEAM_TEMPLATES;

export function isTeamTemplateId(value: unknown): value is TeamTemplateId {
  return typeof value === "string" && Object.hasOwn(TEAM_TEMPLATES, value);
}
