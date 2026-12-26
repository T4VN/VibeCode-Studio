import { scanFilesForLeakedSecrets, tr } from "@vibecode/deployers";
import type { VirtualFile } from "../types.ts";

/**
 * Law, policy page and SEO rules for websites. Off unless the user turns them on for a project.
 * Sources were reviewed on the dates below. When a law changes, change the text and its date together.
 */
export const SITE_RULES_REVIEWED = { vietnam: "2026-12-24", global: "2026-12-26" } as const;

/** Where the visitors are. Decides which laws are mentioned. */
export const SITE_REGIONS = {
  all: "Vietnam and other countries",
  vietnam: "Vietnam only",
  global: "Other countries only",
} as const;

export type SiteRegion = keyof typeof SITE_REGIONS;

/** Names shown to the user. */
export const SITE_REGION_NAMES: Readonly<Record<SiteRegion, string>> = {
  all: "Việt Nam và quốc tế",
  vietnam: "Chỉ Việt Nam",
  global: "Chỉ quốc tế",
};

export function isSiteRegion(value: unknown): value is SiteRegion {
  return typeof value === "string" && Object.hasOwn(SITE_REGIONS, value);
}

/** One entry for each set of laws. A region uses one of them or both. */
type ByLaw<T> = Readonly<Record<keyof typeof SITE_RULES_REVIEWED, T>>;

function forRegion<T>(region: SiteRegion, values: ByLaw<T>): T[] {
  return region === "all" ? [values.vietnam, values.global] : [values[region]];
}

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

const REGION_RULES: ByLaw<readonly string[]> = {
  vietnam: [
    "Vietnam, Personal Data Protection Law 91/2025/QH15 and Decree 356/2025/ND-CP: ask for consent for each purpose separately. Silence is not consent.",
  ],
  global: [
    "EU and UK, GDPR and ePrivacy: the privacy page also names the data controller, the legal basis for each purpose, transfers to other countries and the right to complain to a data protection authority. Load analytics, ads and other non-essential cookies only after the visitor agrees. Rejecting is as easy as accepting, and the choice can be changed later from the footer.",
    "Google tags for visitors in the EEA, the UK and Switzerland: set Consent Mode defaults to denied before any tag loads. Personalised AdSense ads there need a consent platform certified by Google, and the privacy page explains the advertising cookies and how to opt out.",
    "California, CCPA, when the business is covered and sells or shares personal data: a 'Do Not Sell or Share My Personal Information' link, and honour the Global Privacy Control signal.",
    "United States, COPPA: a site for children under 13 needs verifiable consent from a parent before it collects their data.",
    "Pages in several languages link to each other with hreflang, including x-default.",
  ],
};

const CATEGORY_RULES: Readonly<Record<SiteCategory, ByLaw<readonly string[]>>> = {
  showcase: { vietnam: [], global: [] },
  ecommerce: {
    vietnam: [
      "Vietnam, E-commerce Law 122/2025/QH15 and Decree 248/2026/ND-CP: publish the owner's identity, the price, payment, delivery, and return and refund policies, and how complaints are received and handled.",
      "Before the customer orders, show the goods, the price with tax, shipping and other fees listed separately, the delivery time and the payment method. Show prices in VND to visitors in Vietnam.",
    ],
    global: [
      "Publish pages for prices, payment, delivery, and returns and refunds that open without signing in, and show a way to contact the shop before checkout. Show the total price with taxes and fees before the customer orders.",
      "EU, Directive 2011/83/EU Article 11a: during the withdrawal period (usually 14 days), offer a clearly visible 'withdraw from contract here' function, then a 'confirm withdrawal' step, then send a receipt by email.",
      "EU, Accessibility Act (Directive 2019/882): follow WCAG 2.2 AA and publish an accessibility statement.",
    ],
  },
  "ai-tool": {
    vietnam: [
      "Vietnam, AI Law 134/2025/QH15 and Decree 142/2026/ND-CP: tell people clearly that they are talking to an AI, for example with the label 'Trợ lý ảo AI'.",
      "Label AI-made audio, images and video that imitate real people or events, for example 'Nội dung được tạo bởi AI'. Say so when AI content could be mistaken for real.",
    ],
    global: [
      "EU, AI Act Article 50: tell people that they are talking to an AI at the first contact, on the screen and not only in the terms. Visibly label deepfakes, and mark AI-made content in a machine-readable way.",
      "The privacy page says which AI provider receives what people enter, and whether it is used for training. The disclaimer says that AI answers can be wrong and do not replace a professional.",
    ],
  },
  game: {
    vietnam: [
      "Vietnam, Decree 147/2024/ND-CP: show the age rating (00+, 12+, 16+ or 18+) and the warning 'Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe' where players easily see them.",
      "Vietnam, players under 18: at most 60 minutes a day for each game and 180 minutes a day for all games of the same provider.",
    ],
    global: [
      "Show the age rating the game really has (for example IARC, PEGI or ESRB), never an invented one. Show the real price of paid items before the player buys.",
    ],
  },
};

const REGION_CONFIRM: ByLaw<readonly string[]> = {
  vietnam: [],
  global: [
    "Nội dung các trang chính sách phải đúng với cách website thực sự thu thập và dùng dữ liệu. App không đọc hiểu được điều này.",
    "Mỗi nước có luật riêng. Ví dụ Đức yêu cầu trang thông tin chủ website (Impressum), và doanh nghiệp ngoài EU có thể phải có người đại diện tại EU theo GDPR.",
    "Luật CCPA của California chỉ áp dụng cho doanh nghiệp đạt các ngưỡng về doanh thu hoặc lượng dữ liệu. Hãy kiểm tra bạn có thuộc diện này không.",
  ],
};

/** What no scan of the code can confirm. */
const CATEGORY_CONFIRM: Readonly<Record<SiteCategory, ByLaw<readonly string[]>>> = {
  showcase: { vietnam: [], global: [] },
  ecommerce: {
    vietnam: [
      "Cửa hàng có đặt hàng trực tuyến phải thông báo với cơ quan nhà nước trước khi hoạt động (Luật 122/2025/QH15, Điều 14).",
    ],
    global: [
      "Bán cho khách EU: kiểm tra nghĩa vụ thuế VAT và nút rút khỏi hợp đồng có chạy thật. Doanh nghiệp dịch vụ siêu nhỏ (dưới 10 người và doanh thu hoặc tổng tài sản không quá 2 triệu euro) được miễn yêu cầu tiếp cận của Chỉ thị 2019/882.",
    ],
  },
  "ai-tool": { vietnam: [], global: [] },
  game: {
    vietnam: [
      "Kiểm tra giấy phép hoặc thông báo của trò chơi. Giới hạn giờ chơi cho người dưới 18 tuổi phải được áp dụng cả trên máy chủ.",
    ],
    global: ["Trò chơi có người chơi dưới 13 tuổi ở Mỹ phải có sự đồng ý của cha mẹ trước khi thu thập dữ liệu (COPPA)."],
  },
};

/** Added to the instructions of every agent while the rules are on. */
export function buildSiteRulesPrompt(category: SiteCategory, region: SiteRegion = "all"): string {
  const rules = [
    "Every page: <html lang>, a viewport meta tag, one <h1>, a unique <title> (up to 60 characters), a meta description (70 to 160 characters), a canonical link, Open Graph tags and semantic HTML. The home page also has JSON-LD.",
    "Speed: system fonts, no render-blocking scripts (use defer, async or type=module), width and height on every <img>, fetchpriority=high on the main image and loading=lazy on images further down.",
    "Provide /robots.txt and /sitemap.xml.",
    "A form that collects personal data asks for consent with a checkbox that is not ticked in advance. Marketing email has its own checkbox, and every such email has an unsubscribe link.",
    "Provide these pages and link them in the footer of every page: privacy (what is collected, why, how long it is kept, who receives it, and how people can view, correct or delete their data and withdraw consent), cookies (a page or a part of the privacy page: each cookie, its purpose and how long it lasts), terms, disclaimer (a page or a part of the terms), about, and contact.",
    "The disclaimer fits what the site really does: the limits of its information, links to other sites, and paid or affiliate links, which are also labelled next to the link. Health, money and legal content says that it does not replace a professional. A disclaimer cannot take away rights that the law gives to consumers.",
    "Security: HTTPS only, the headers Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options and Referrer-Policy, and /.well-known/security.txt with Contact and Expires. Describe only protection that the site really has.",
    "Articles show their author and date. If visitors can post content, provide a way to report it, including copyright complaints.",
    ...forRegion(region, REGION_RULES).flat(),
    ...forRegion(region, CATEGORY_RULES[category]).flat(),
    "Never invent the owner's name, address, tax code, licence numbers, certifications or data practices. Leave a clearly marked placeholder and tell the user to fill it in.",
  ];
  return [
    `Website rules the user turned on (${SITE_CATEGORIES[category]}, visitors: ${SITE_REGIONS[region]}). Apply them when you create or change web pages, and ignore them for other work. Do not claim that the site is legally compliant.`,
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
  readonly region: SiteRegion;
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

/** The laws named in a finding. */
const lawNote = (region: SiteRegion, laws: ByLaw<string>): string => ` (${forRegion(region, laws).map((l) => tr(l)).join(", ")})`;
const DATA_LAWS: ByLaw<string> = { vietnam: "Luật 91/2025/QH15", global: "GDPR" };

function checkPage(file: string, source: string, region: SiteRegion): SiteFinding[] {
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
      add("problem", tr`Ô đồng ý đã được đánh dấu sẵn. Người dùng phải tự đánh dấu${lawNote(region, DATA_LAWS)}.`);
    const personal = inputs.some(
      (i) =>
        /^(email|tel)$/i.test(attr(i, "type") ?? "") ||
        (!/^(hidden|checkbox|radio|submit|button|search)$/i.test(attr(i, "type") ?? "") && PERSONAL_FIELD.test(attr(i, "name") ?? "")),
    );
    if (personal && !asksConsent)
      add("suggestion", tr`Có biểu mẫu dường như thu thập dữ liệu cá nhân mà không có ô đồng ý${lawNote(region, DATA_LAWS)}.`);
  }
  return found;
}

const PAGE_FILE = /\.(html?|md|mdx|tsx|jsx|vue|svelte|astro|php|cshtml)$/;
const PRIVACY_PAGE = /privacy|bao-mat|quyen-rieng-tu/;
const TERMS_PAGE = /terms|dieu-khoan/;
// A cookie banner component is not a page about cookies.
const COOKIE_PAGE = /^cookies?([-_]?(policy|notice))?(\.|$)|chinh-sach-cookie/;
const DISCLAIMER_PAGE = /disclaimer|mien-tru/;
const DISCLAIMER_WORDS = /disclaimer|limitation of liability|miễn trừ|giới hạn trách nhiệm/i;
const CONTACT_PAGE = /contact|lien-he/;
const ABOUT_PAGE = /about|gioi-thieu|ve-chung-toi/;
const TRACKER =
  /googletagmanager\.com|google-analytics\.com|googlesyndication\.com|connect\.facebook\.net|clarity\.ms|hotjar\.com|analytics\.tiktok\.com/i;
const CONSENT_TOOL =
  /gtag\(\s*["']consent["']|cookie[-_ ]?(consent|banner|bot|yes)|consent[-_ ]?(banner|manager)|onetrust|usercentrics|iubenda|klaro|didomi|osano|fundingchoices/i;
const SHOP_PAGES: readonly (readonly [string, RegExp])[] = [
  ["chính sách giá", /pric(e|ing)|bang-gia|chinh-sach-gia/],
  ["chính sách thanh toán", /payment|thanh-toan/],
  ["chính sách giao hàng", /shipping|delivery|van-chuyen|giao-hang/],
  ["chính sách đổi trả và hoàn tiền", /refund|return|doi-tra|hoan-tien/],
  ["cách gửi khiếu nại", /complaint|khieu-nai|contact|lien-he/],
];

/** Checks static HTML and file names. Uses no AI. Pages built by a framework are only checked by name. */
export function checkSite(files: readonly VirtualFile[], category: SiteCategory, region: SiteRegion = "all"): SiteReport {
  const findings: SiteFinding[] = [];
  const paths = files.map((f) => f.path.replaceAll("\\", "/").toLowerCase());
  const pages = files.filter((f) => /\.html?$/i.test(f.path) && /<(!doctype|html|head|body)\b/i.test(f.content));
  for (const page of pages) findings.push(...checkPage(page.path, page.content, region));

  const problem = (message: string) => findings.push({ level: "problem", file: "", message });
  const suggest = (message: string) => findings.push({ level: "suggestion", file: "", message });
  const home = pages.find((p) => /(^|\/)index\.html?$/i.test(p.path));
  if (home && !/<script\b[^>]*application\/ld\+json/i.test(home.content))
    findings.push({ level: "suggestion", file: home.path, message: tr("Trang chủ chưa có JSON-LD.") });

  // A page is a page file, or a route folder of a framework, with this name.
  const namesOf = (path: string) => path.split("/").slice(-2);
  const names = paths.filter((p) => PAGE_FILE.test(p)).flatMap(namesOf);
  const hasPage = (name: RegExp) => names.some((n) => name.test(n));
  const pageSays = (name: RegExp, words: RegExp) =>
    files.some((f, i) => PAGE_FILE.test(paths[i]) && namesOf(paths[i]).some((n) => name.test(n)) && words.test(f.content));
  if (!hasPage(PRIVACY_PAGE)) problem(tr`Không thấy trang chính sách quyền riêng tư${lawNote(region, DATA_LAWS)}.`);
  if (!hasPage(TERMS_PAGE)) problem(tr("Không thấy trang điều khoản."));
  if (!hasPage(COOKIE_PAGE) && !pageSays(PRIVACY_PAGE, /cookie/i))
    suggest(tr("Không thấy chính sách cookie. Có thể viết thành trang riêng hoặc một mục trong trang quyền riêng tư."));
  if (!hasPage(DISCLAIMER_PAGE) && !pageSays(TERMS_PAGE, DISCLAIMER_WORDS))
    suggest(tr("Không thấy phần miễn trừ trách nhiệm. Có thể viết thành trang riêng hoặc một mục trong trang điều khoản."));
  if (!hasPage(CONTACT_PAGE)) suggest(tr("Không thấy trang liên hệ. Người dùng và Google cần biết cách liên hệ với bạn."));
  if (!hasPage(ABOUT_PAGE)) suggest(tr("Không thấy trang giới thiệu. Google khuyên cho biết ai đứng sau website."));
  if (!paths.some((p) => /(^|\/)security\.txt([./]|$)/.test(p)))
    suggest(tr("Không thấy /.well-known/security.txt, nơi người khác biết cách báo lỗ hổng bảo mật cho bạn."));
  const code = files.filter((_, i) => !/\.(md|mdx|txt)$/.test(paths[i])).map((f) => f.content).join("\n");
  if (TRACKER.test(code) && !CONSENT_TOOL.test(code)) {
    findings.push({
      level: region === "vietnam" ? "suggestion" : "problem",
      file: "",
      message: tr`Có mã theo dõi hoặc quảng cáo nhưng không thấy bảng xin đồng ý cookie${lawNote(region, { vietnam: DATA_LAWS.vietnam, global: "GDPR, chính sách của Google với khách châu Âu" })}.`,
    });
  }
  for (const file of ["robots", "sitemap"]) {
    if (!paths.some((p) => new RegExp(`(^|/)${file}[^/]*\\.(txt|xml|ts|js)([./]|$)`).test(p)))
      problem(tr`Không thấy /${file}.${file === "robots" ? "txt" : "xml"}.`);
  }

  const text = files.map((f) => f.content).join("\n");
  if (category === "ecommerce") {
    const law = region === "global" ? "" : ` (${tr("Luật 122/2025/QH15, Điều 11")})`;
    for (const [label, name] of SHOP_PAGES) if (!hasPage(name)) problem(tr`Không thấy trang về ${tr(label)}${law}.`);
    if (region !== "vietnam") {
      if (!/withdraw(al)? from (the |this )?contract|confirm withdrawal|rút khỏi hợp đồng/i.test(code))
        suggest(tr("Bán cho khách EU cần có nút rút khỏi hợp đồng (Chỉ thị 2011/83/EU, Điều 11a)."));
      if (!hasPage(/accessibility|tiep-can/))
        suggest(tr("Bán cho khách EU cần có tuyên bố về khả năng tiếp cận (Chỉ thị 2019/882)."));
    }
  }
  if (category === "ai-tool" && !/trợ lý (ảo )?ai|(tạo|viết|trả lời) (ra )?bởi ai\b|do ai tạo|ai[- ]generated|ai assistant/i.test(text))
    problem(
      tr`Chưa có nhãn cho biết đang dùng AI${lawNote(region, { vietnam: "Luật 134/2025/QH15", global: "Đạo luật AI của EU, Điều 50" })}, ví dụ '${region === "global" ? "AI assistant" : "Trợ lý ảo AI"}'.`,
    );
  if (category === "game" && region !== "vietnam" && !/\b(PEGI|ESRB|IARC|USK)\b/.test(text))
    suggest(tr("Không thấy phân loại độ tuổi quốc tế, ví dụ IARC, PEGI hoặc ESRB."));
  if (category === "game" && region !== "global") {
    if (!/180 phút/i.test(text)) problem(tr("Thiếu cảnh báo sức khỏe khi chơi quá 180 phút một ngày (Nghị định 147/2024/NĐ-CP)."));
    if (!/\b(00|12|16|18)\+/.test(text)) problem(tr("Thiếu nhãn độ tuổi 00+, 12+, 16+ hoặc 18+ (Nghị định 147/2024/NĐ-CP)."));
  }
  for (const leak of scanFilesForLeakedSecrets(files)) problem(tr`Có khóa bí mật trong ${leak}`);
  return { category, region, pages: pages.length, findings };
}

export function formatSiteReport(report: SiteReport): string {
  const section = (title: string, level: SiteFinding["level"]) => {
    const rows = report.findings.filter((f) => f.level === level);
    if (rows.length === 0) return [];
    const shown = rows.slice(0, 30).map((f) => `- ${f.file ? `\`${f.file}\`: ` : ""}${f.message}`);
    if (rows.length > shown.length) shown.push(tr`- và ${rows.length - shown.length} mục khác`);
    return [`**${title} (${rows.length}):**\n${shown.join("\n")}`];
  };
  const confirm = [
    ...forRegion(report.region, REGION_CONFIRM).flat(),
    ...forRegion(report.region, CATEGORY_CONFIRM[report.category]).flat(),
  ];
  const reviewed = forRegion(report.region, {
    vietnam: tr`luật Việt Nam ngày ${SITE_RULES_REVIEWED.vietnam}`,
    global: tr`quy định quốc tế ngày ${SITE_RULES_REVIEWED.global}`,
  });
  return [
    tr`**Kiểm tra website: ${tr(SITE_CATEGORY_NAMES[report.category])}, khách truy cập: ${tr(SITE_REGION_NAMES[report.region])}.** Đã đọc ${report.pages} trang HTML, không gọi AI.`,
    ...(report.pages === 0
      ? [tr("Không thấy trang HTML hoàn chỉnh. Trang do framework dựng chỉ được kiểm tra theo tên tệp.")]
      : []),
    ...(report.incomplete ? [tr("Dự án lớn nên app chưa đọc hết tệp, vài kết quả có thể chưa đúng.")] : []),
    ...(report.findings.length === 0 ? [tr("Không phát hiện vấn đề nào.")] : []),
    ...section(tr("Cần sửa"), "problem"),
    ...section(tr("Gợi ý"), "suggestion"),
    ...(confirm.length > 0 ? [tr`**Bạn cần tự xác nhận:**\n${confirm.map((c) => `- ${tr(c)}`).join("\n")}`] : []),
    tr`App chỉ tìm các thiếu sót thường gặp, đây không phải tư vấn pháp lý. Lần rà soát gần nhất: ${reviewed.join(", ")}.`,
  ].join("\n\n");
}

export function buildSiteFixPrompt(report: SiteReport): string {
  return tr`Sửa các vấn đề sau của website. Không tự bịa thông tin về chủ website như tên, địa chỉ, mã số thuế, giấy phép hay cách xử lý dữ liệu: hãy để chỗ trống có đánh dấu rõ và liệt kê những gì tôi cần điền.\n${report.findings
    .slice(0, 30)
    .map((f) => `- ${f.file ? `${f.file}: ` : ""}${f.message}`)
    .join("\n")}`;
}
