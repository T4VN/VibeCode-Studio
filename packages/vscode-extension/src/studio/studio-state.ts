import { type StarterId, sanitizeProjectSlug, scanFilesForLeakedSecrets, toSlug } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";

/** What Studio shows and how it gets from one screen to the next. Nothing here needs the editor. */

export type StudioScreen = "home" | "connect" | "name" | "build" | "verify" | "live";
export const STUDIO_SCREENS: readonly StudioScreen[] = ["home", "connect", "name", "build", "verify", "live"];
export const isStudioScreen = (value: unknown): value is StudioScreen => STUDIO_SCREENS.some((s) => s === value);

/** These three belong to an open project. */
export const isProjectScreen = (screen: StudioScreen): boolean => screen === "build" || screen === "verify" || screen === "live";

export const MAX_IDEA_CHARS = 4_000;
const MAX_NAME_CHARS = 60;
/** After that the user has gone on to something else. */
export const PENDING_MS = 60 * 60_000;

/** A project that is made when its folder is open. Opening a folder starts the extension again. */
export interface PendingProject {
  readonly idea: string;
  readonly name: string;
  readonly folder: string;
  /** Null: the folder stays empty until the AI writes something. */
  readonly starter: StarterId | null;
  readonly at: number;
}

export const isFresh = (pending: PendingProject, now = Date.now()): boolean => now - pending.at >= 0 && now - pending.at < PENDING_MS;

export interface Suggestion {
  readonly label: string;
  readonly idea: string;
}

export const suggestions = (): readonly Suggestion[] => [
  { label: tr("Cửa hàng online"), idea: tr("Trang bán cà phê có giỏ hàng, khách nhập email để đặt món") },
  { label: tr("Trang giới thiệu"), idea: tr("Trang giới thiệu quán cà phê, có thực đơn và giờ mở cửa") },
  { label: tr("Công cụ cho nhóm"), idea: tr("Lịch nội dung để cả nhóm phân công bài viết") },
  { label: tr("Trang sự kiện"), idea: tr("Trang sự kiện thử cà phê, khách đăng ký và gửi câu hỏi") },
];

/** The first line that fits wins. A shop that also introduces itself is still a shop. */
const STARTER_WORDS: readonly (readonly [StarterId, RegExp])[] = [
  ["online-shop", /\b(cua hang|gio hang|dat mon|dat hang|san pham|shop|store|cart|sell|order|product)\b/],
  ["team-event-hub", /\b(su kien|dang ky tham|hoi thao|event|workshop|webinar|conference)\b/],
  ["team-content-planner", /\b(lich noi dung|phan cong|ca nhom|noi bo|content plan|planner|team)\b/],
  ["landing", /./],
];

const plain = (text: string): string => toSlug(text, MAX_IDEA_CHARS).replaceAll("-", " ");

/** The ready-made project nearest to what the user wrote. */
export function matchStarter(idea: string): StarterId {
  // Without its marks "bán" (sell) is the same as "bạn" (you), so this one word keeps them.
  const words = `${plain(idea)} ${/(?:^|\s)bán(?=\s|$)/i.test(idea.normalize("NFC")) ? "cua hang" : ""}`;
  return STARTER_WORDS.find(([, pattern]) => pattern.test(words))?.[0] ?? "landing";
}

/** A name for the project out of the first words of the wish, without asking an AI. */
export function guessProjectName(idea: string): string {
  const first = idea
    .split(/[\n.,;:!?]/)[0]
    .replace(/^\s*(?:hãy\s+)?(?:làm|tạo|viết|xây)\s+(?:cho\s+(?:tôi|mình)\s+)?|^\s*(?:please\s+)?(?:make|build|create|write)\s+(?:me\s+)?(?:an?\s+|the\s+)?/i, "")
    .replace(/\s+(?:có|với|để|cho phép|with|that|where|which)\s.*$/i, "")
    .trim()
    .split(/\s+/)
    .slice(0, 6)
    .join(" ");
  const name = first.slice(0, MAX_NAME_CHARS).trim();
  return name ? name[0].toUpperCase() + name.slice(1) : tr("Dự án mới");
}

export const cleanName = (raw: unknown): string => String(raw ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_CHARS);
export const cleanIdea = (raw: unknown): string => String(raw ?? "").trim().slice(0, MAX_IDEA_CHARS);

/** The name of the folder. With a number when `taken` says that there is one already. */
export function freeFolderName(name: string, taken: (folder: string) => boolean): string {
  const base = sanitizeProjectSlug(name);
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base}-${i}`)) return `${base}-${i}`;
}

/** A wish with a secret key in it is not kept on the disk. */
export const holdsSecret = (idea: string): boolean => scanFilesForLeakedSecrets([{ path: "idea.txt", content: idea }]).length > 0;

export type CheckState = "idle" | "running" | "passed" | "problems" | "not-run";

/** How far the cactus has grown. */
export type Growth = 1 | 2 | 3;
export const growthOf = (pageRuns: boolean, check: CheckState, stale: boolean): Growth =>
  !pageRuns ? 1 : check === "passed" && !stale ? 3 : 2;
