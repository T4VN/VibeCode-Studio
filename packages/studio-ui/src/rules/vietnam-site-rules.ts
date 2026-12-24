import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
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
    "A shop with online ordering must notify the state authority before it starts (Law 122/2025/QH15, Article 14).",
  ],
  "ai-tool": [],
  game: [
    "Licence or notice for the game, and the time limits for players under 18, also have to work on the server.",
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
  if (!title) add("problem", "The <title> is missing.");
  else if (title.length > 60) add("suggestion", `The <title> has ${title.length} characters. Search results may cut it after about 60.`);

  const description = metas.find((m) => attr(m, "name")?.toLowerCase() === "description");
  const length = (description && attr(description, "content")?.trim().length) || 0;
  if (length === 0) add("problem", "The meta description is missing.");
  else if (length < 70 || length > 160) add("suggestion", `The meta description has ${length} characters. Aim for 70 to 160.`);

  if (!tagsOf(html, "html").some((t) => attr(t, "lang"))) add("problem", "The <html> tag has no lang.");
  if (!metas.some((m) => attr(m, "name")?.toLowerCase() === "viewport"))
    add("problem", "The viewport meta tag is missing, so the page does not fit phones.");
  const headings = tagsOf(html, "h1").length;
  // An empty body is filled by a script, so its headings are not in the file.
  const body = /<body\b[^>]*>([\s\S]*)/i.exec(html)?.[1].replace(/<noscript\b[\s\S]*?<\/noscript>|<[^>]*>/gi, "").trim();
  if (headings > 1 || (headings === 0 && body)) add("problem", `The page has ${headings} <h1> tags. Use exactly one.`);
  if (!tagsOf(html, "link").some((l) => attr(l, "rel")?.toLowerCase() === "canonical"))
    add("suggestion", "The canonical link is missing.");

  const images = tagsOf(html, "img");
  const noSize = images.filter((i) => attr(i, "width") === null || attr(i, "height") === null).length;
  if (noSize > 0) add("problem", `${noSize} image(s) have no width and height, so the page jumps while it loads.`);
  const noAlt = images.filter((i) => attr(i, "alt") === null).length;
  if (noAlt > 0) add("problem", `${noAlt} image(s) have no alt text.`);

  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? "";
  const blocking = tagsOf(head, "script").filter(
    (s) => attr(s, "src") !== null && attr(s, "defer") === null && attr(s, "async") === null && attr(s, "type") !== "module",
  ).length;
  if (blocking > 0) add("problem", `${blocking} script(s) in <head> block the page. Add defer or async.`);

  for (const form of html.match(/<form\b[\s\S]*?<\/form>/gi) ?? []) {
    const inputs = tagsOf(form, "input");
    const boxes = inputs.filter((i) => attr(i, "type")?.toLowerCase() === "checkbox");
    const asksConsent = boxes.length > 0 && CONSENT_WORDS.test(form);
    if (asksConsent && boxes.some((b) => attr(b, "checked") !== null && (boxes.length === 1 || CONSENT_WORDS.test(b))))
      add("problem", "A consent checkbox is ticked in advance. People must tick it themselves (Law 91/2025/QH15).");
    const personal = inputs.some(
      (i) =>
        /^(email|tel)$/i.test(attr(i, "type") ?? "") ||
        (!/^(hidden|checkbox|radio|submit|button|search)$/i.test(attr(i, "type") ?? "") && PERSONAL_FIELD.test(attr(i, "name") ?? "")),
    );
    if (personal && !asksConsent)
      add("suggestion", "A form seems to collect personal data without a consent checkbox (Law 91/2025/QH15).");
  }
  return found;
}

const PRIVACY_PAGE = /privacy|bao-mat|quyen-rieng-tu/;
const TERMS_PAGE = /terms|dieu-khoan/;
const SHOP_PAGES: readonly (readonly [string, RegExp])[] = [
  ["price policy", /pric(e|ing)|bang-gia|chinh-sach-gia/],
  ["payment policy", /payment|thanh-toan/],
  ["delivery policy", /shipping|delivery|van-chuyen|giao-hang/],
  ["return and refund policy", /refund|return|doi-tra|hoan-tien/],
  ["way to send complaints", /complaint|khieu-nai|contact|lien-he/],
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
    findings.push({ level: "suggestion", file: home.path, message: "The home page has no JSON-LD." });

  // A page is a page file, or a route folder of a framework, with this name.
  const names = paths
    .filter((p) => /\.(html?|md|mdx|tsx|jsx|vue|svelte|astro|php|cshtml)$/.test(p))
    .flatMap((p) => p.split("/").slice(-2));
  const hasPage = (name: RegExp) => names.some((n) => name.test(n));
  if (!hasPage(PRIVACY_PAGE)) problem("No privacy page was found (Law 91/2025/QH15).");
  if (!hasPage(TERMS_PAGE)) problem("No terms page was found.");
  for (const file of ["robots", "sitemap"]) {
    if (!paths.some((p) => new RegExp(`(^|/)${file}[^/]*\\.(txt|xml|ts|js)([./]|$)`).test(p)))
      problem(`No /${file}.${file === "robots" ? "txt" : "xml"} was found.`);
  }

  const text = files.map((f) => f.content).join("\n");
  if (category === "ecommerce") {
    for (const [label, name] of SHOP_PAGES)
      if (!hasPage(name)) problem(`No page for the ${label} was found (Law 122/2025/QH15, Article 11).`);
  }
  if (category === "ai-tool" && !/trợ lý (ảo )?ai|(tạo|viết|trả lời) (ra )?bởi ai\b|do ai tạo|ai[- ]generated|ai assistant/i.test(text))
    problem("No label tells people that they are using AI (Law 134/2025/QH15), for example 'Trợ lý ảo AI'.");
  if (category === "game") {
    if (!/180 phút/i.test(text)) problem("The health warning about playing more than 180 minutes a day is missing (Decree 147/2024/ND-CP).");
    if (!/\b(00|12|16|18)\+/.test(text)) problem("The age rating (00+, 12+, 16+ or 18+) is missing (Decree 147/2024/ND-CP).");
  }
  for (const leak of scanFilesForLeakedSecrets(files)) problem(`Secret key in ${leak}`);
  return { category, pages: pages.length, findings };
}

export function formatSiteReport(report: SiteReport): string {
  const section = (title: string, level: SiteFinding["level"]) => {
    const rows = report.findings.filter((f) => f.level === level);
    if (rows.length === 0) return [];
    const shown = rows.slice(0, 30).map((f) => `- ${f.file ? `\`${f.file}\`: ` : ""}${f.message}`);
    if (rows.length > shown.length) shown.push(`- and ${rows.length - shown.length} more`);
    return [`**${title} (${rows.length}):**\n${shown.join("\n")}`];
  };
  const confirm = CONFIRM_YOURSELF[report.category];
  return [
    `**Website check: ${SITE_CATEGORIES[report.category]}.** ${report.pages} HTML page(s) read, no AI used.`,
    ...(report.pages === 0
      ? ["No finished HTML page was found. Pages that a framework builds are only checked by file name."]
      : []),
    ...(report.incomplete ? ["The project is large and not every file was read, so some findings may be wrong."] : []),
    ...(report.findings.length === 0 ? ["Nothing found."] : []),
    ...section("Problems", "problem"),
    ...section("Suggestions", "suggestion"),
    ...(confirm.length > 0 ? [`**Confirm yourself:**\n${confirm.map((c) => `- ${c}`).join("\n")}`] : []),
    `This looks for common gaps and is not legal advice. Rules reviewed on ${SITE_RULES_REVIEWED}.`,
  ].join("\n\n");
}

export function buildSiteFixPrompt(report: SiteReport): string {
  return `Fix these problems of the website. Do not invent facts about the owner, such as the name, address, tax code or licences: leave a clearly marked placeholder and list what I have to fill in.\n${report.findings
    .slice(0, 30)
    .map((f) => `- ${f.file ? `${f.file}: ` : ""}${f.message}`)
    .join("\n")}`;
}
