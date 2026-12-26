import { scanFilesForLeakedSecrets, tr } from "@vibecode/deployers";
import type { VirtualFile } from "../types.ts";

/**
 * Vietnam law and SEO rules for websites. Off unless the user turns them on for a project.
 * Sources were reviewed on the date below. When a law changes, change the text and the date together.
 */
export const SITE_RULES_REVIEWED = "2026-12-24";

export const SITE_CATEGORIES = {
  showcase: "Company site, portfolio or blog",
  ecommerce: "Online shop",
  "ai-tool": "AI tool",
  game: "Online game",
} as const;

export type SiteCategory = keyof typeof SITE_CATEGORIES;

/** Names shown to the user. The English ones above go into prompts. */
export const SITE_CATEGORY_NAMES: Readonly<Record<SiteCategory, string>> = {
  showcase: "Trang công ty, portfolio hoặc blog",
  ecommerce: "Cửa hàng trực tuyến",
  "ai-tool": "Công cụ AI",
  game: "Trò chơi trực tuyến",
};

export function isSiteCategory(value: unknown): value is SiteCategory {
  return typeof value === "string" && Object.hasOwn(SITE_CATEGORIES, value);
}

const CATEGORY_RULES: Readonly<Record<SiteCategory, readonly string[]>> = {
  showcase: [],
  ecommerce: [
    "E-commerce Law 122/2025/QH15 and Decree 248/2026/ND-CP: publish the owner's identity, the price, payment, delivery, and return and refund policies, and how complaints are received and handled.",
    "Before the customer orders, show the goods, the price with tax, shipping and other fees listed separately, the delivery time and the payment method. Show prices in VND.",
  ],
  "ai-tool": [
    "AI Law 134/2025/QH15 and Decree 142/2026/ND-CP: tell people clearly that they are talking to an AI, for example with the label 'Trợ lý ảo AI'.",
    "Label AI-made audio, images and video that imitate real people or events, for example 'Nội dung được tạo bởi AI'. Say so when AI content could be mistaken for real.",
  ],
  game: [
    "Decree 147/2024/ND-CP: show the age rating (00+, 12+, 16+ or 18+) and the warning 'Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe' where players easily see them.",
    "Players under 18: at most 60 minutes a day for each game and 180 minutes a day for all games of the same provider.",
  ],
};

/** What no scan of the code can confirm. */
const CONFIRM_YOURSELF: Readonly<Record<SiteCategory, readonly string[]>> = {
  showcase: [],
  ecommerce: [
    "Cửa hàng có đặt hàng trực tuyến phải thông báo với cơ quan nhà nước trước khi hoạt động (Luật 122/2025/QH15, Điều 14).",
  ],
  "ai-tool": [],
  game: [
    "Kiểm tra giấy phép hoặc thông báo của trò chơi. Giới hạn giờ chơi cho người dưới 18 tuổi phải được áp dụng cả trên máy chủ.",
  ],
};

/** Added to the instructions of every agent while the rules are on. */
export function buildSiteRulesPrompt(category: SiteCategory): string {
  const rules = [
    "Every page: <html lang>, a viewport meta tag, one <h1>, a unique <title> (up to 60 characters), a meta description (70 to 160 characters), a canonical link, Open Graph tags and semantic HTML. The home page also has JSON-LD.",
    "Speed: system fonts, no render-blocking scripts (use defer, async or type=module), width and height on every <img>, fetchpriority=high on the main image and loading=lazy on images further down.",
    "Provide /robots.txt and /sitemap.xml.",
    "Personal Data Protection Law 91/2025/QH15 and Decree 356/2025/ND-CP: a form that collects personal data asks for consent for each purpose with its own checkbox that is not ticked in advance. Silence is not consent.",
    "Provide a privacy page (what is collected, why, how long it is kept, who receives it, and how people can view, correct or delete their data and withdraw consent) and a terms page. Link both, and the owner's contact details, in the footer.",
    ...CATEGORY_RULES[category],
    "Never invent the owner's name, address, tax code, licence numbers or certifications. Leave a clearly marked placeholder and tell the user to fill it in.",
  ];
  return [
    `Website rules the user turned on (${SITE_CATEGORIES[category]}, for visitors in Vietnam). Apply them when you create or change web pages, and ignore them for other work. Do not claim that the site is legally compliant.`,
    ...rules.map((rule) => `- ${rule}`),
  ].join("\n");
}

export interface SiteFinding {
  readonly level: "problem" | "suggestion";
  readonly file: string;
  readonly message: string;
}

export interface SiteReport {
  readonly category: SiteCategory;
  readonly pages: number;
  readonly findings: readonly SiteFinding[];
  /** The project has more files than were read. */
  readonly incomplete?: boolean;
}

const tagsOf = (html: string, name: string): string[] =>
  html.match(new RegExp(`<${name}(?=[\\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>`, "gi")) ?? [];

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+)))?(?=[\\s/>])`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
}

const CONSENT_WORDS = /consent|agree|accept|privacy|dong-?_?y|đồng ý|chính sách/i;
const PERSONAL_FIELD = /mail|phone|tel|name|address|ho-?_?ten|sdt|dien-?_?thoai|dia-?_?chi/i;

function checkPage(file: string, source: string): SiteFinding[] {
  const found: SiteFinding[] = [];
  const add = (level: SiteFinding["level"], message: string) => found.push({ level, file, message });
  const withoutComments = source.replace(/<!--[\s\S]*?-->/g, "");
  // Markup inside scripts is not part of the page, but the script tags themselves are.
  const html = withoutComments.replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2>/gi, "$1</$2>");
  const metas = tagsOf(html, "meta");

  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1].trim();
  if (!title) add("problem", tr("Thiếu thẻ <title>."));
  else if (title.length > 60) add("suggestion", tr`Thẻ <title> dài ${title.length} ký tự. Kết quả tìm kiếm có thể cắt sau khoảng 60 ký tự.`);

  const description = metas.find((m) => attr(m, "name")?.toLowerCase() === "description");
  const length = (description && attr(description, "content")?.trim().length) || 0;
  if (length === 0) add("problem", tr("Thiếu thẻ mô tả (meta description)."));
  else if (length < 70 || length > 160) add("suggestion", tr`Thẻ mô tả dài ${length} ký tự. Nên từ 70 đến 160.`);

  if (!tagsOf(html, "html").some((t) => attr(t, "lang"))) add("problem", tr("Thẻ <html> chưa có thuộc tính lang."));
  if (!metas.some((m) => attr(m, "name")?.toLowerCase() === "viewport"))
    add("problem", tr("Thiếu thẻ viewport nên trang không vừa màn hình điện thoại."));
  const headings = tagsOf(html, "h1").length;
  // An empty body is filled by a script, so its headings are not in the file.
  const body = /<body\b[^>]*>([\s\S]*)/i.exec(html)?.[1].replace(/<noscript\b[\s\S]*?<\/noscript>|<[^>]*>/gi, "").trim();
  if (headings > 1 || (headings === 0 && body)) add("problem", tr`Trang có ${headings} thẻ <h1>. Chỉ nên có đúng một.`);
  if (!tagsOf(html, "link").some((l) => attr(l, "rel")?.toLowerCase() === "canonical"))
    add("suggestion", tr("Thiếu liên kết canonical."));

  const images = tagsOf(html, "img");
  const noSize = images.filter((i) => attr(i, "width") === null || attr(i, "height") === null).length;
  if (noSize > 0) add("problem", tr`${noSize} ảnh chưa có width và height nên trang bị giật khi tải.`);
  const noAlt = images.filter((i) => attr(i, "alt") === null).length;
  if (noAlt > 0) add("problem", tr`${noAlt} ảnh chưa có chữ mô tả (alt).`);

  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? "";
  const blocking = tagsOf(head, "script").filter(
    (s) => attr(s, "src") !== null && attr(s, "defer") === null && attr(s, "async") === null && attr(s, "type") !== "module",
  ).length;
  if (blocking > 0) add("problem", tr`${blocking} script trong <head> làm trang tải chậm. Hãy thêm defer hoặc async.`);

  for (const form of html.match(/<form\b[\s\S]*?<\/form>/gi) ?? []) {
    const inputs = tagsOf(form, "input");
    const boxes = inputs.filter((i) => attr(i, "type")?.toLowerCase() === "checkbox");
    const asksConsent = boxes.length > 0 && CONSENT_WORDS.test(form);
    if (asksConsent && boxes.some((b) => attr(b, "checked") !== null && (boxes.length === 1 || CONSENT_WORDS.test(b))))
      add("problem", tr("Ô đồng ý đã được đánh dấu sẵn. Người dùng phải tự đánh dấu (Luật 91/2025/QH15)."));
    const personal = inputs.some(
      (i) =>
        /^(email|tel)$/i.test(attr(i, "type") ?? "") ||
        (!/^(hidden|checkbox|radio|submit|button|search)$/i.test(attr(i, "type") ?? "") && PERSONAL_FIELD.test(attr(i, "name") ?? "")),
    );
    if (personal && !asksConsent)
      add("suggestion", tr("Có biểu mẫu dường như thu thập dữ liệu cá nhân mà không có ô đồng ý (Luật 91/2025/QH15)."));
  }
  return found;
}

const PRIVACY_PAGE = /privacy|bao-mat|quyen-rieng-tu/;
const TERMS_PAGE = /terms|dieu-khoan/;
const SHOP_PAGES: readonly (readonly [string, RegExp])[] = [
  ["chính sách giá", /pric(e|ing)|bang-gia|chinh-sach-gia/],
  ["chính sách thanh toán", /payment|thanh-toan/],
  ["chính sách giao hàng", /shipping|delivery|van-chuyen|giao-hang/],
  ["chính sách đổi trả và hoàn tiền", /refund|return|doi-tra|hoan-tien/],
  ["cách gửi khiếu nại", /complaint|khieu-nai|contact|lien-he/],
];

/** Checks static HTML and file names. Uses no AI. Pages built by a framework are only checked by name. */
export function checkSite(files: readonly VirtualFile[], category: SiteCategory): SiteReport {
  const findings: SiteFinding[] = [];
  const paths = files.map((f) => f.path.replaceAll("\\", "/").toLowerCase());
  const pages = files.filter((f) => /\.html?$/i.test(f.path) && /<(!doctype|html|head|body)\b/i.test(f.content));
  for (const page of pages) findings.push(...checkPage(page.path, page.content));

  const problem = (message: string) => findings.push({ level: "problem", file: "", message });
  const home = pages.find((p) => /(^|\/)index\.html?$/i.test(p.path));
  if (home && !/<script\b[^>]*application\/ld\+json/i.test(home.content))
    findings.push({ level: "suggestion", file: home.path, message: tr("Trang chủ chưa có JSON-LD.") });

  // A page is a page file, or a route folder of a framework, with this name.
  const names = paths
    .filter((p) => /\.(html?|md|mdx|tsx|jsx|vue|svelte|astro|php|cshtml)$/.test(p))
    .flatMap((p) => p.split("/").slice(-2));
  const hasPage = (name: RegExp) => names.some((n) => name.test(n));
  if (!hasPage(PRIVACY_PAGE)) problem(tr("Không thấy trang chính sách bảo mật (Luật 91/2025/QH15)."));
  if (!hasPage(TERMS_PAGE)) problem(tr("Không thấy trang điều khoản."));
  for (const file of ["robots", "sitemap"]) {
    if (!paths.some((p) => new RegExp(`(^|/)${file}[^/]*\\.(txt|xml|ts|js)([./]|$)`).test(p)))
      problem(tr`Không thấy /${file}.${file === "robots" ? "txt" : "xml"}.`);
  }

  const text = files.map((f) => f.content).join("\n");
  if (category === "ecommerce") {
    for (const [label, name] of SHOP_PAGES)
      if (!hasPage(name)) problem(tr`Không thấy trang về ${tr(label)} (Luật 122/2025/QH15, Điều 11).`);
  }
  if (category === "ai-tool" && !/trợ lý (ảo )?ai|(tạo|viết|trả lời) (ra )?bởi ai\b|do ai tạo|ai[- ]generated|ai assistant/i.test(text))
    problem(tr("Chưa có nhãn cho biết đang dùng AI (Luật 134/2025/QH15), ví dụ 'Trợ lý ảo AI'."));
  if (category === "game") {
    if (!/180 phút/i.test(text)) problem(tr("Thiếu cảnh báo sức khỏe khi chơi quá 180 phút một ngày (Nghị định 147/2024/NĐ-CP)."));
    if (!/\b(00|12|16|18)\+/.test(text)) problem(tr("Thiếu nhãn độ tuổi 00+, 12+, 16+ hoặc 18+ (Nghị định 147/2024/NĐ-CP)."));
  }
  for (const leak of scanFilesForLeakedSecrets(files)) problem(tr`Có khóa bí mật trong ${leak}`);
  return { category, pages: pages.length, findings };
}

export function formatSiteReport(report: SiteReport): string {
  const section = (title: string, level: SiteFinding["level"]) => {
    const rows = report.findings.filter((f) => f.level === level);
    if (rows.length === 0) return [];
    const shown = rows.slice(0, 30).map((f) => `- ${f.file ? `\`${f.file}\`: ` : ""}${f.message}`);
    if (rows.length > shown.length) shown.push(tr`- và ${rows.length - shown.length} mục khác`);
    return [`**${title} (${rows.length}):**\n${shown.join("\n")}`];
  };
  const confirm = CONFIRM_YOURSELF[report.category];
  return [
    tr`**Kiểm tra website: ${tr(SITE_CATEGORY_NAMES[report.category])}.** Đã đọc ${report.pages} trang HTML, không gọi AI.`,
    ...(report.pages === 0
      ? [tr("Không thấy trang HTML hoàn chỉnh. Trang do framework dựng chỉ được kiểm tra theo tên tệp.")]
      : []),
    ...(report.incomplete ? [tr("Dự án lớn nên app chưa đọc hết tệp, vài kết quả có thể chưa đúng.")] : []),
    ...(report.findings.length === 0 ? [tr("Không phát hiện vấn đề nào.")] : []),
    ...section(tr("Cần sửa"), "problem"),
    ...section(tr("Gợi ý"), "suggestion"),
    ...(confirm.length > 0 ? [tr`**Bạn cần tự xác nhận:**\n${confirm.map((c) => `- ${tr(c)}`).join("\n")}`] : []),
    tr`App chỉ tìm các thiếu sót thường gặp, đây không phải tư vấn pháp lý. Quy tắc được rà soát ngày ${SITE_RULES_REVIEWED}.`,
  ].join("\n\n");
}

export function buildSiteFixPrompt(report: SiteReport): string {
  return tr`Sửa các vấn đề sau của website. Không tự bịa thông tin về chủ website như tên, địa chỉ, mã số thuế hay giấy phép: hãy để chỗ trống có đánh dấu rõ và liệt kê những gì tôi cần điền.\n${report.findings
    .slice(0, 30)
    .map((f) => `- ${f.file ? `${f.file}: ` : ""}${f.message}`)
    .join("\n")}`;
}
