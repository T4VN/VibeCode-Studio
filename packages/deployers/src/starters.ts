import { sanitizeProjectSlug } from "./security.ts";
import { fdeAutomationHybrid, fdeOpsPortal, fdeRagChatbot } from "./starters/fde-starters.ts";
import { starterFlows } from "./starters/flows.ts";
import type { StarterLanguage } from "./starters/shared.ts";
import { teamContentPlanner } from "./starters/team-content-planner.ts";
import { teamEventHub } from "./starters/team-event-hub.ts";
import { teamMoodBoard } from "./starters/team-mood-board.ts";
import { landing, onlineShop, reactVite } from "./starters/web-starters.ts";
import { tr } from "./texts.ts";
import type { DeployFile } from "./types.ts";

export type { StarterLanguage } from "./starters/shared.ts";

/** Small projects that work at once, for someone who starts with an empty folder. */

export type StarterId =
  | "landing"
  | "react-vite"
  | "online-shop"
  | "team-content-planner"
  | "team-mood-board"
  | "team-event-hub"
  | "fde-rag-chatbot"
  | "fde-automation-hybrid"
  | "fde-ops-portal";

export type StarterCategory = "basic" | "team" | "fde";

export interface Starter {
  readonly id: StarterId;
  readonly title: string;
  readonly hint: string;
  readonly folderName: string;
  readonly category?: StarterCategory;
}

export const listStarters = (): readonly Starter[] => [
  { id: "landing", title: tr("Trang giới thiệu"), hint: tr("HTML, CSS và JS gọn nhẹ, có giao diện sáng và tối."), folderName: "my-website", category: "basic" },
  { id: "react-vite", title: tr("Web app React"), hint: tr("React, TypeScript và Vite. Cần cài thư viện."), folderName: "my-app", category: "basic" },
  { id: "online-shop", title: tr("Cửa hàng online"), hint: tr("Sản phẩm, giỏ hàng và khung các trang chính sách."), folderName: "my-shop", category: "basic" },
  { id: "team-content-planner", title: tr("Lịch nội dung & phân công nhóm"), hint: tr("Bảng kế hoạch bài viết 4 cột, lưu trên Cloudflare D1 + đồng bộ n8n."), folderName: "team-content-space", category: "team" },
  { id: "team-mood-board", title: tr("Bảng chốt thiết kế & phương án"), hint: tr("So sánh phương án, bình chọn và khóa quyết định của nhóm trên Cloudflare D1."), folderName: "team-design-board", category: "team" },
  { id: "team-event-hub", title: tr("Trang sự kiện & gom câu hỏi Q&A"), hint: tr("Đăng ký tham dự, bình chọn câu hỏi trực tiếp trên Cloudflare D1 và đồng bộ n8n."), folderName: "team-event-hub", category: "team" },
  { id: "fde-rag-chatbot", title: tr("RAG Chatbot tài liệu nội bộ"), hint: tr("Giao diện hỏi đáp, tài liệu mẫu và bộ kiểm thử Golden Dataset sẵn sàng."), folderName: "fde-rag-chatbot", category: "fde" },
  { id: "fde-automation-hybrid", title: tr("Tự động hóa Hybrid (0-token)"), hint: tr("Form nhận đơn, Cloudflare Worker webhook và mẫu quy trình n8n."), folderName: "fde-automation", category: "fde" },
  { id: "fde-ops-portal", title: tr("Cổng vận hành nội bộ (Ops Portal)"), hint: tr("Bảng điều khiển nội bộ, dữ liệu mẫu và bài kiểm thử Eval cục bộ."), folderName: "fde-ops-portal", category: "fde" },
];

export const isStarterId = (value: unknown): value is StarterId =>
  value === "landing" ||
  value === "react-vite" ||
  value === "online-shop" ||
  value === "team-content-planner" ||
  value === "team-mood-board" ||
  value === "team-event-hub" ||
  value === "fde-rag-chatbot" ||
  value === "fde-automation-hybrid" ||
  value === "fde-ops-portal";

const escapeText = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const buildStarterFiles = (id: StarterId, projectName: string, language: StarterLanguage): DeployFile[] => [...buildProject(id, projectName, language), ...starterFlows(id, language)];

function buildProject(id: StarterId, projectName: string, language: StarterLanguage): DeployFile[] {
  const name = escapeText(projectName.trim().slice(0, 60) || "My project");
  const slug = sanitizeProjectSlug(projectName);
  if (id === "react-vite") return reactVite(name, slug, language);
  if (id === "team-content-planner") return teamContentPlanner(name, slug, language);
  if (id === "team-mood-board") return teamMoodBoard(name, slug, language);
  if (id === "team-event-hub") return teamEventHub(name, slug, language);
  if (id === "fde-rag-chatbot") return fdeRagChatbot(name, language);
  if (id === "fde-automation-hybrid") return fdeAutomationHybrid(name, slug, language);
  if (id === "fde-ops-portal") return fdeOpsPortal(name, language);
  return id === "landing" ? landing(name, language) : onlineShop(name, language);
}
