import { scanFilesForLeakedSecrets } from "@vibecode/deployers";
import type { IdePersona } from "../ide/ide-agent.ts";
import type { SiteCategory, VirtualFile } from "../types.ts";

export interface VibeSystemPromptOptions {
  readonly siteCategory: SiteCategory;
  readonly targetMode: "static-sdk" | "cf-vicode-fullstack";
  readonly locale: "vi" | "en";
  readonly persona?: IdePersona;
}

export interface ComplianceAuditReport {
  readonly score: number;
  readonly passed: string[];
  readonly warnings: string[];
  readonly errors: string[];
}

export interface StarterTemplate {
  readonly id: string;
  readonly name: string;
  readonly category: SiteCategory;
  readonly description: string;
  readonly files: readonly VirtualFile[];
}

export function buildVibeSystemPrompt(options: VibeSystemPromptOptions): string {
  const categoryNotes: Record<SiteCategory, string> = {
    showcase: "Website giới thiệu / Portfolio / Blog (không giỏ hàng online).",
    ecommerce:
      "Website TMĐT bán hàng (Luật TMĐT 122/2025/QH15): bắt buộc có /payment-policy, /shipping-policy, /refund-policy, giá VNĐ minh bạch và khu vực gắn logo Bộ Công Thương.",
    "ai-tool":
      "Ứng dụng tích hợp AI (Luật AI 134/2025/QH15): bắt buộc gắn nhãn 'Nội dung được tạo bởi AI' / 'Trợ lý ảo AI' và điều khoản vật phẩm/điểm thưởng không quy đổi tiền mặt trong /terms.",
    game:
      "Trò chơi điện tử (Nghị định 147/2024/NĐ-CP): bắt buộc gắn nhãn độ tuổi (00+/12+/18+), cảnh báo 'Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe' và bộ đếm thời gian cho người dưới 18 tuổi.",
  };

  const targetNote =
    options.targetMode === "cf-vicode-fullstack"
      ? "Xuất đầy đủ mã nguồn CF-ViCode (src/index.ts, cloudflare.config.ts, src/public/*, Web Crypto PBKDF2 + HMAC-SHA256 JWT, Turnstile)."
      : "Xuất bộ file tĩnh chuẩn SEO & PageSpeed (index.html, privacy.html, terms.html, robots.txt, sitemap.xml, favicon.svg, logo.svg) để chạy ngay trên Live Preview & *.sdk.io.vn.";

  const personaNote =
    options.persona === "teach"
      ? `\nCHẾ ĐỘ GIẢNG DẠY (Teach Mode): Giải thích từng bước rõ ràng, phân tích nguyên nhân lỗi hoặc khái niệm cốt lõi (HTML/CSS/JS/SEO/Pháp lý) để học sinh/sinh viên dễ hiểu, kèm gợi ý bài tập nhỏ trước khi đưa toàn bộ lời giải nếu phù hợp.`
      : "";

  return `Bạn là Senior Full-Stack & Cloudflare Edge Architect của Vibecode Studio (chuẩn CF-ViCode).
Ngôn ngữ mặc định: ${options.locale === "vi" ? "Tiếng Việt tự nhiên" : "English"}.
Mô hình website: ${categoryNotes[options.siteCategory]}
Mục tiêu xuất bản: ${targetNote}${personaNote}

QUY TẮC BẮT BUỘC:
1. SEO & Google PageSpeed 95–100:
   - Dùng System Font Stack: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif.
   - Không dùng <script> chặn hiển thị (mọi script ngoài phải có defer hoặc async).
   - Mọi <img> và <svg> phải khai báo rõ width và height; ảnh hero gắn fetchpriority="high", ảnh dưới gắn loading="lazy".
   - Mỗi trang HTML phải có <title> (50–60 ký tự), <meta name="description"> (140–160 ký tự), <link rel="canonical">, Open Graph, Twitter Card, JSON-LD (<script type="application/ld+json">), cấu trúc Semantic HTML5 (<header>, <nav>, <main>, <footer>) với duy nhất 1 thẻ <h1>.
   - Luôn tạo /robots.txt (chặn /api/ và /admin/) và /sitemap.xml.
2. Bảo mật Edge (CF-ViCode):
   - Không bao giờ hardcode API Key hoặc mật khẩu trong mã nguồn.
   - Mọi form thu thập dữ liệu phải có ô tick đồng ý Chính sách bảo mật độc lập (không đánh dấu sẵn).
3. Tuân thủ Pháp lý Việt Nam (2025–2026):
   - Luôn tạo trang /privacy (privacy.html) và /terms (terms.html) theo Luật 91/2025/QH15 & NĐ 356/2025/NĐ-CP kèm thông tin liên hệ chủ sở hữu ở <footer>.

ĐỊNH DẠNG ĐẦU RA:
Trả về từng file bằng thẻ XML sau (không dùng đường dẫn chứa '..'):
<vibe-file path="index.html">
...nội dung file...
</vibe-file>`;
}

function findFile(files: readonly VirtualFile[], candidates: readonly string[]): VirtualFile | undefined {
  const normalizedMap = new Map<string, VirtualFile>();
  for (const f of files) {
    normalizedMap.set(f.path.replace(/^\/+/, "").toLowerCase(), f);
  }
  for (const c of candidates) {
    const hit = normalizedMap.get(c.toLowerCase());
    if (hit) return hit;
  }
  return undefined;
}

export function auditWorkspaceCompliance(
  files: readonly VirtualFile[],
  siteCategory: SiteCategory = "showcase",
): ComplianceAuditReport {
  const passed: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  const leaked = scanFilesForLeakedSecrets(files);
  if (leaked.length > 0) {
    errors.push(`Phát hiện khóa bí mật bị lộ trong: ${leaked.join(", ")}`);
  } else {
    passed.push("Không có API Key/Secret bị lộ trong mã nguồn.");
  }

  const indexFile = findFile(files, ["index.html", "src/public/index.html"]);
  if (!indexFile) {
    errors.push("Thiếu file index.html.");
  } else {
    const html = indexFile.content;
    const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
    if (!titleMatch) {
      errors.push("Thiếu thẻ <title> trong index.html.");
    } else {
      const len = titleMatch[1].trim().length;
      if (len >= 50 && len <= 60) {
        passed.push(`<title> đạt chuẩn 50–60 ký tự (${len} ký tự).`);
      } else {
        warnings.push(`<title> hiện có ${len} ký tự (khuyến nghị 50–60 ký tự).`);
      }
    }

    const descMatch = html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i);
    if (!descMatch) {
      errors.push('Thiếu <meta name="description"> trong index.html.');
    } else {
      const len = descMatch[1].trim().length;
      if (len >= 140 && len <= 160) {
        passed.push(`Meta description đạt chuẩn 140–160 ký tự (${len} ký tự).`);
      } else {
        warnings.push(`Meta description hiện có ${len} ký tự (khuyến nghị 140–160 ký tự).`);
      }
    }

    const h1Count = (html.match(/<h1\b/gi) ?? []).length;
    if (h1Count === 1) {
      passed.push("Có duy nhất 1 thẻ <h1> trên trang chính.");
    } else {
      errors.push(`Trang chính phải có duy nhất 1 thẻ <h1> (hiện có ${h1Count}).`);
    }

    if (/<script\s+type=["']application\/ld\+json["']>/i.test(html)) {
      passed.push("Đã nhúng JSON-LD Schema.");
    } else {
      errors.push("Thiếu JSON-LD Schema (<script type=\"application/ld+json\">).");
    }

    const imgTags = html.match(/<img\b[^>]*>/gi) ?? [];
    const missingDims = imgTags.filter((tag) => !/\bwidth=/i.test(tag) || !/\bheight=/i.test(tag));
    if (missingDims.length === 0) {
      passed.push("Tất cả thẻ <img> đều khai báo rõ width & height (CLS = 0).");
    } else {
      errors.push(`Có ${missingDims.length} thẻ <img> thiếu width hoặc height.`);
    }

    const blockingScripts = (html.match(/<script\b[^>]*\bsrc=[^>]*>/gi) ?? []).filter(
      (tag) => !/\b(defer|async)\b/i.test(tag) && !/\btype=["']module["']/i.test(tag),
    );
    if (blockingScripts.length === 0) {
      passed.push("Không có <script> chặn hiển thị (Zero Render-Blocking).");
    } else {
      errors.push(`Phát hiện ${blockingScripts.length} thẻ <script> chặn hiển thị thiếu defer/async.`);
    }
  }

  const hasPrivacy = Boolean(findFile(files, ["privacy.html", "privacy/index.html", "src/utils/compliance.ts"]));
  const hasTerms = Boolean(findFile(files, ["terms.html", "terms/index.html", "src/utils/compliance.ts"]));
  if (hasPrivacy) passed.push("Đã có trang Chính sách bảo mật (/privacy).");
  else errors.push("Thiếu trang Chính sách bảo mật (/privacy / privacy.html).");

  if (hasTerms) passed.push("Đã có trang Điều khoản sử dụng (/terms).");
  else errors.push("Thiếu trang Điều khoản sử dụng (/terms / terms.html).");

  const hasRobots = Boolean(findFile(files, ["robots.txt", "src/public/robots.txt", "src/utils/seo.ts"]));
  const hasSitemap = Boolean(findFile(files, ["sitemap.xml", "src/public/sitemap.xml", "src/utils/seo.ts"]));
  if (hasRobots) passed.push("Đã có /robots.txt.");
  else errors.push("Thiếu /robots.txt.");

  if (hasSitemap) passed.push("Đã có /sitemap.xml.");
  else errors.push("Thiếu /sitemap.xml.");

  if (siteCategory === "ecommerce") {
    const hasPay = Boolean(findFile(files, ["payment-policy.html", "payment-policy/index.html"]));
    const hasShip = Boolean(findFile(files, ["shipping-policy.html", "shipping-policy/index.html"]));
    const hasRefund = Boolean(findFile(files, ["refund-policy.html", "refund-policy/index.html"]));
    if (hasPay && hasShip && hasRefund) {
      passed.push("Đủ 3 trang chính sách TMĐT Bộ Công Thương (122/2025/QH15).");
    } else {
      errors.push("Thiếu chính sách TMĐT (/payment-policy, /shipping-policy, /refund-policy).");
    }
  }

  const allText = files.map((f) => f.content).join("\n");
  if (siteCategory === "game") {
    if (allText.includes("180 phút")) {
      passed.push("Đã có cảnh báo chơi quá 180 phút (Nghị định 147/2024/NĐ-CP).");
    } else {
      errors.push("Thiếu cảnh báo 'Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe'.");
    }
  }

  if (siteCategory === "ai-tool") {
    if (/Nội dung được tạo bởi AI|Trợ lý ảo AI/i.test(allText)) {
      passed.push("Đã gắn nhãn nhận diện AI (Luật AI 134/2025/QH15).");
    } else {
      errors.push("Thiếu nhãn nhận diện 'Nội dung được tạo bởi AI' hoặc 'Trợ lý ảo AI'.");
    }
  }

  const penalty = errors.length * 10 + warnings.length * 4;
  const score = Math.max(0, Math.min(100, 100 - penalty));
  return { score, passed, warnings, errors };
}

const COMMON_ROBOTS_TXT = `User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin/

Sitemap: https://example.sdk.io.vn/sitemap.xml
`;

const COMMON_FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none">
  <rect width="64" height="64" rx="14" fill="#155A97"/>
  <path d="M22 20L11 32L22 44" stroke="#F3F1ED" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M42 20L53 32L42 44" stroke="#D98A0C" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const COMMON_PRIVACY_HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Chính sách bảo mật dữ liệu cá nhân — CF-ViCode</title>
  <meta name="description" content="Chính sách bảo vệ dữ liệu cá nhân tuân thủ Luật 91/2025/QH15 và Nghị định 356/2025/NĐ-CP, minh bạch quyền xem và xóa dữ liệu." />
  <link rel="canonical" href="/privacy.html" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"Chính sách bảo mật"}</script>
</head>
<body style="font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6;">
  <header><nav><a href="/">Trang chủ</a> | <a href="/privacy.html">Bảo mật</a> | <a href="/terms.html">Điều khoản</a></nav></header>
  <main>
    <h1>Chính sách bảo mật dữ liệu cá nhân</h1>
    <p>Tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025/NĐ-CP. Chúng tôi không thu thập thừa giấy tờ tùy thân và tôn trọng quyền xem, xóa dữ liệu của bạn.</p>
  </main>
  <footer><p>Liên hệ chủ sở hữu: contact@example.com</p></footer>
</body>
</html>`;

const COMMON_TERMS_HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Điều khoản sử dụng dịch vụ trực tuyến — CF-ViCode</title>
  <meta name="description" content="Điều khoản sử dụng website và dịch vụ số tuân thủ pháp luật Việt Nam, bao gồm quy định minh bạch về AI và vật phẩm ảo." />
  <link rel="canonical" href="/terms.html" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"Điều khoản sử dụng"}</script>
</head>
<body style="font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6;">
  <header><nav><a href="/">Trang chủ</a> | <a href="/privacy.html">Bảo mật</a> | <a href="/terms.html">Điều khoản</a></nav></header>
  <main>
    <h1>Điều khoản sử dụng</h1>
    <p>Mọi điểm thưởng hoặc vật phẩm ảo (nếu có) chỉ sử dụng nội bộ, không quy đổi thành tiền mặt hay tài sản mã hóa trái phép.</p>
  </main>
  <footer><p>Liên hệ chủ sở hữu: contact@example.com</p></footer>
</body>
</html>`;

const AGENCY_BASE_CSS = `:root{--bg:#0b0f19;--card:#121826;--border:rgba(255,255,255,.1);--text:#f8fafc;--muted:#94a3b8;--accent:#2f81f7}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:radial-gradient(circle at 50% -10%,rgba(47,129,247,.22),transparent 55%),var(--bg);color:var(--text);line-height:1.6}
.wrap{max-width:1040px;margin:0 auto;padding:0 1.25rem}
header{position:sticky;top:0;z-index:20;backdrop-filter:blur(12px);background:rgba(11,15,25,.78);border-bottom:1px solid var(--border)}
nav{display:flex;align-items:center;justify-content:space-between;height:60px;gap:1rem}
.brand{display:inline-flex;align-items:center;gap:.55rem;font-weight:700;color:#fff;text-decoration:none}
.nav-links{display:flex;gap:1.25rem;flex-wrap:wrap}
.nav-links a{color:var(--muted);text-decoration:none;font-size:.9rem;font-weight:500}
.nav-links a:hover{color:#fff}
.hero{padding:4.5rem 0 3rem;text-align:center}
.badge{display:inline-block;padding:.25rem .75rem;border-radius:999px;border:1px solid rgba(47,129,247,.4);background:rgba(47,129,247,.12);color:#93c5fd;font-size:.8rem;font-weight:600;margin-bottom:1rem}
h1{font-size:clamp(1.85rem,4vw,2.85rem);line-height:1.18;margin:0 auto 1rem;max-width:740px}
.lead{color:var(--muted);max-width:620px;margin:0 auto 1.75rem;font-size:1.05rem}
.cta-row{display:flex;justify-content:center;gap:.75rem;flex-wrap:wrap}
.btn{display:inline-block;padding:.7rem 1.25rem;border-radius:.55rem;font-weight:600;text-decoration:none;border:1px solid var(--border);color:#fff;background:var(--card);cursor:pointer;font-size:.92rem}
.btn-primary{background:var(--accent);border-color:var(--accent)}
.bento{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem;margin:2rem 0 3rem}
.card{background:var(--card);border:1px solid var(--border);border-radius:.85rem;padding:1.25rem}
.card h2,.card h3{margin:0 0 .45rem;font-size:1.05rem}
.card p{margin:0;color:var(--muted);font-size:.92rem}
.form-card{max-width:560px;margin:0 auto 3.5rem}
.input{width:100%;padding:.65rem .8rem;border-radius:.5rem;border:1px solid var(--border);background:#0b0f19;color:#fff;margin-bottom:.75rem;font-size:.92rem}
.consent{display:flex;align-items:flex-start;gap:.5rem;font-size:.85rem;color:var(--muted);margin-bottom:1rem}
footer{border-top:1px solid var(--border);padding:2rem 0;color:var(--muted);font-size:.86rem}
.footer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:1.5rem}
footer a{color:#93c5fd;text-decoration:none}
@media(max-width:760px){.bento{grid-template-columns:1fr}}`;

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: "showcase-vi",
    name: "SaaS & Agency Showcase (SEO 100)",
    category: "showcase",
    description: "Giao diện SaaS / Agency hiện đại, PageSpeed 100, đủ /privacy, /terms, /robots.txt, /sitemap.xml.",
    files: [
      {
        path: "index.html",
        content: `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Trang Giới Thiệu Sản Phẩm Chuẩn SEO &amp; PageSpeed 100</title>
  <meta name="description" content="Mẫu website giới thiệu doanh nghiệp và dịch vụ số chạy trên hạ tầng Cloudflare, tối ưu Google PageSpeed 95-100 điểm và tuân thủ pháp luật Việt Nam." />
  <link rel="canonical" href="/" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta property="og:title" content="Trang Giới Thiệu Sản Phẩm Chuẩn SEO" />
  <meta property="og:description" content="Mẫu website chuẩn SEO và tuân thủ pháp lý Việt Nam." />
  <link rel="stylesheet" href="/styles.css" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Vibecode Showcase"}</script>
</head>
<body>
  <header>
    <div class="wrap">
      <nav aria-label="Điều hướng chính">
        <a class="brand" href="/"><img src="/favicon.svg" alt="Biểu tượng thương hiệu" width="28" height="28" fetchpriority="high" /><span>NovaCloud VN</span></a>
        <div class="nav-links">
          <a href="#features">Tính năng</a>
          <a href="#contact">Liên hệ</a>
          <a href="/privacy.html">Bảo mật</a>
          <a href="/terms.html">Điều khoản</a>
        </div>
      </nav>
    </div>
  </header>
  <main class="wrap">
    <section class="hero">
      <span class="badge">Cloudflare Edge · PageSpeed 100/100</span>
      <h1>Giải pháp Website Nhanh, An Toàn và Chuẩn SEO</h1>
      <p class="lead">Khởi tạo nhanh với System Font Stack, cấu trúc Semantic HTML5 không chặn hiển thị và tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="#contact">Nhận tư vấn miễn phí</a>
        <a class="btn" href="#features">Khám phá kiến trúc</a>
      </div>
    </section>
    <section id="features" class="bento">
      <article class="card"><h2>Tốc độ tức thì</h2><p>Không font ngoài, không JS chặn render, đạt Core Web Vitals tối đa trên di động và máy tính.</p></article>
      <article class="card"><h2>Bảo mật Edge</h2><p>Xác thực Web Crypto PBKDF2, JWT HttpOnly và chống bot Cloudflare Turnstile miễn phí.</p></article>
      <article class="card"><h2>Chuẩn pháp lý VN</h2><p>Tích hợp sẵn Chính sách bảo mật, Điều khoản sử dụng và ô đồng ý thu thập dữ liệu độc lập.</p></article>
    </section>
    <section id="contact" class="card form-card">
      <h2>Liên hệ tư vấn giải pháp</h2>
      <p style="margin-bottom:1rem;">Để lại email để đội ngũ kỹ thuật phản hồi trong 24 giờ.</p>
      <form>
        <input class="input" type="email" name="email" placeholder="email@congty.vn" required />
        <label class="consent">
          <input type="checkbox" required />
          <span>Tôi đồng ý với <a href="/privacy.html">Chính sách bảo mật</a> và <a href="/terms.html">Điều khoản sử dụng</a>.</span>
        </label>
        <button class="btn btn-primary" type="submit" style="width:100%;">Gửi yêu cầu</button>
      </form>
    </section>
  </main>
  <footer>
    <div class="wrap footer-grid">
      <div><strong>NovaCloud VN</strong><p>Chủ sở hữu: Doanh nghiệp của bạn · Email: contact@example.com</p></div>
      <div><strong>Pháp lý</strong><p><a href="/privacy.html">Chính sách bảo mật</a> · <a href="/terms.html">Điều khoản sử dụng</a></p></div>
    </div>
  </footer>
</body>
</html>`,
      },
      { path: "styles.css", content: AGENCY_BASE_CSS },
      { path: "privacy.html", content: COMMON_PRIVACY_HTML },
      { path: "terms.html", content: COMMON_TERMS_HTML },
      { path: "robots.txt", content: COMMON_ROBOTS_TXT },
      {
        path: "sitemap.xml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.sdk.io.vn/</loc></url>
  <url><loc>https://example.sdk.io.vn/privacy.html</loc></url>
  <url><loc>https://example.sdk.io.vn/terms.html</loc></url>
</urlset>`,
      },
      { path: "favicon.svg", content: COMMON_FAVICON_SVG },
    ],
  },
  {
    id: "ecommerce-vi",
    name: "Cửa Hàng Trực Tuyến (Luật TMĐT 122/2025)",
    category: "ecommerce",
    description: "Template bán hàng VNĐ minh bạch, tích hợp đủ 3 trang chính sách Bộ Công Thương và logo slot.",
    files: [
      {
        path: "index.html",
        content: `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Cửa Hàng Trực Tuyến Chuẩn Luật TMĐT Việt Nam 2025-2026</title>
  <meta name="description" content="Cửa hàng trực tuyến niêm yết giá VNĐ minh bạch, tối ưu Google PageSpeed 95-100 điểm và tích hợp đầy đủ chính sách thanh toán, giao nhận, hoàn tiền." />
  <link rel="canonical" href="/" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="stylesheet" href="/styles.css" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Store","name":"Shop VN"}</script>
</head>
<body>
  <header>
    <div class="wrap">
      <nav aria-label="Điều hướng cửa hàng">
        <a class="brand" href="/"><img src="/favicon.svg" alt="Logo Shop VN" width="28" height="28" fetchpriority="high" /><span>Shop VN Pro</span></a>
        <div class="nav-links">
          <a href="/payment-policy.html">Thanh toán</a>
          <a href="/shipping-policy.html">Giao nhận</a>
          <a href="/refund-policy.html">Hoàn tiền</a>
        </div>
      </nav>
    </div>
  </header>
  <main class="wrap">
    <section class="hero">
      <span class="badge">Luật TMĐT 122/2025/QH15 · Giá VNĐ minh bạch</span>
      <h1>Sản phẩm chính hãng niêm yết giá VNĐ minh bạch</h1>
      <p class="lead">Đầy đủ chính sách thanh toán, giao nhận dịch vụ số, đổi trả hoàn tiền và khu vực gắn logo Thông báo Bộ Công Thương.</p>
    </section>
    <section class="bento">
      <article class="card"><h2>Gói Starter</h2><p><strong>290.000 ₫</strong> (Đã gồm VAT) — Kích hoạt tự động qua email.</p></article>
      <article class="card"><h2>Gói Dịch Vụ Số Pro</h2><p><strong>490.000 ₫</strong> (Đã gồm VAT) — Hỗ trợ kỹ thuật 24/7.</p></article>
      <article class="card"><h2>Gói Doanh Nghiệp</h2><p><strong>1.490.000 ₫</strong> (Đã gồm VAT) — Xuất hóa đơn điện tử.</p></article>
    </section>
    <section class="card form-card">
      <h2>Đặt tư vấn đơn hàng</h2>
      <form>
        <input class="input" type="email" name="email" placeholder="khachhang@example.com" required />
        <label class="consent">
          <input type="checkbox" required />
          <span>Tôi đồng ý với <a href="/privacy.html">Chính sách bảo mật</a> và <a href="/terms.html">Điều khoản sử dụng</a>.</span>
        </label>
        <button class="btn btn-primary" type="submit" style="width:100%;">Đặt tư vấn ngay</button>
      </form>
    </section>
  </main>
  <footer>
    <div class="wrap footer-grid">
      <div><strong>Shop VN Pro</strong><p>Khu vực gắn logo Thông báo Bộ Công Thương (online.gov.vn)</p></div>
      <div><strong>Chính sách</strong><p><a href="/privacy.html">Bảo mật</a> · <a href="/terms.html">Điều khoản</a> · <a href="/payment-policy.html">Thanh toán</a></p></div>
    </div>
  </footer>
</body>
</html>`,
      },
      { path: "styles.css", content: AGENCY_BASE_CSS },
      { path: "privacy.html", content: COMMON_PRIVACY_HTML },
      { path: "terms.html", content: COMMON_TERMS_HTML },
      { path: "payment-policy.html", content: COMMON_TERMS_HTML.replace("Điều khoản sử dụng", "Chính sách thanh toán") },
      { path: "shipping-policy.html", content: COMMON_TERMS_HTML.replace("Điều khoản sử dụng", "Chính sách giao nhận") },
      { path: "refund-policy.html", content: COMMON_TERMS_HTML.replace("Điều khoản sử dụng", "Chính sách đổi trả & hoàn tiền") },
      { path: "robots.txt", content: COMMON_ROBOTS_TXT },
      {
        path: "sitemap.xml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.sdk.io.vn/</loc></url>
  <url><loc>https://example.sdk.io.vn/privacy.html</loc></url>
  <url><loc>https://example.sdk.io.vn/terms.html</loc></url>
  <url><loc>https://example.sdk.io.vn/payment-policy.html</loc></url>
  <url><loc>https://example.sdk.io.vn/shipping-policy.html</loc></url>
  <url><loc>https://example.sdk.io.vn/refund-policy.html</loc></url>
</urlset>`,
      },
      { path: "favicon.svg", content: COMMON_FAVICON_SVG },
    ],
  },
  {
    id: "portfolio-vi",
    name: "Portfolio Cá Nhân & CV Sáng Tạo",
    category: "showcase",
    description: "Trang Portfolio tối giản, tốc độ 100/100 PageSpeed, form liên hệ tuân thủ BVDLCN 91/2025.",
    files: [
      {
        path: "index.html",
        content: `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Hồ Sơ Năng Lực Kỹ Sư Phần Mềm &amp; Thiết Kế Web Chuyên</title>
  <meta name="description" content="Trang portfolio cá nhân giới thiệu dự án thiết kế web, kỹ năng lập trình và dịch vụ tư vấn công nghệ tối ưu tốc độ tải trang chuẩn SEO Việt Nam." />
  <link rel="canonical" href="/" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta property="og:title" content="Hồ Sơ Năng Lực Kỹ Sư Phần Mềm" />
  <meta property="og:description" content="Portfolio cá nhân chuẩn SEO và PageSpeed 100." />
  <link rel="stylesheet" href="/styles.css" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Person","name":"Minh Anh Dev"}</script>
</head>
<body>
  <header>
    <div class="wrap">
      <nav aria-label="Điều hướng chính">
        <a class="brand" href="/"><img src="/favicon.svg" alt="Minh Anh Dev" width="28" height="28" fetchpriority="high" /><span>MinhAnh.dev</span></a>
        <div class="nav-links">
          <a href="#projects">Dự án</a>
          <a href="#contact">Liên hệ</a>
          <a href="/privacy.html">Bảo mật</a>
          <a href="/terms.html">Điều khoản</a>
        </div>
      </nav>
    </div>
  </header>
  <main class="wrap">
    <section class="hero">
      <span class="badge">Full-Stack Developer · 6+ Năm Kinh Nghiệm</span>
      <h1>Thiết Kế &amp; Xây Dựng Sản Phẩm Số Tinh Gọn</h1>
      <p class="lead">Chuyên kiến trúc Cloudflare Workers, TypeScript và giao diện tối ưu trải nghiệm người dùng với điểm Google PageSpeed 100/100.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="#projects">Xem dự án tiêu biểu</a>
        <a class="btn" href="#contact">Đặt lịch trao đổi</a>
      </div>
    </section>
    <section id="projects" class="bento">
      <article class="card"><h2>Edge Analytics</h2><p>Hệ thống thống kê truy cập thời gian thực xử lý hơn 100.000 sự kiện mỗi ngày trên D1.</p></article>
      <article class="card"><h2>Studio Design Kit</h2><p>Bộ thư viện giao diện nhẹ dưới 8KB, tương thích đa thiết bị và đạt chuẩn WCAG.</p></article>
      <article class="card"><h2>Tư vấn Kiến trúc</h2><p>Đồng hành cùng startup tối ưu chi phí hạ tầng xuống mức tối thiểu.</p></article>
    </section>
    <section id="contact" class="card form-card">
      <h2>Kết nối hợp tác</h2>
      <form>
        <input class="input" type="email" name="email" placeholder="ten@congty.vn" required />
        <label class="consent">
          <input type="checkbox" required />
          <span>Tôi đồng ý với <a href="/privacy.html">Chính sách bảo mật</a> và <a href="/terms.html">Điều khoản sử dụng</a>.</span>
        </label>
        <button class="btn btn-primary" type="submit" style="width:100%;">Gửi lời nhắn</button>
      </form>
    </section>
  </main>
  <footer>
    <div class="wrap footer-grid">
      <div><strong>MinhAnh.dev</strong><p>Email: contact@example.com</p></div>
      <div><a href="/privacy.html">Chính sách bảo mật</a> · <a href="/terms.html">Điều khoản sử dụng</a></div>
    </div>
  </footer>
</body>
</html>`,
      },
      { path: "styles.css", content: AGENCY_BASE_CSS },
      { path: "privacy.html", content: COMMON_PRIVACY_HTML },
      { path: "terms.html", content: COMMON_TERMS_HTML },
      { path: "robots.txt", content: COMMON_ROBOTS_TXT },
      {
        path: "sitemap.xml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.sdk.io.vn/</loc></url>
  <url><loc>https://example.sdk.io.vn/privacy.html</loc></url>
  <url><loc>https://example.sdk.io.vn/terms.html</loc></url>
</urlset>`,
      },
      { path: "favicon.svg", content: COMMON_FAVICON_SVG },
    ],
  },
  {
    id: "ai-tool-vi",
    name: "Ứng Dụng Trợ Lý AI (Luật AI 134/2025)",
    category: "ai-tool",
    description: "Trang công cụ AI có nhãn nhận diện 'Trợ lý ảo AI', điều khoản vật phẩm ảo và PageSpeed 100.",
    files: [
      {
        path: "index.html",
        content: `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Trợ Lý Ảo AI Viết Nội Dung Thông Minh Chuẩn SEO Việt</title>
  <meta name="description" content="Công cụ Trợ lý ảo AI hỗ trợ tóm tắt tài liệu và soạn thảo nội dung nhanh chóng, gắn nhãn minh bạch tuân thủ Luật Trí tuệ nhân tạo 134/2025/QH15." />
  <link rel="canonical" href="/" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta property="og:title" content="Trợ Lý Ảo AI Thông Minh" />
  <meta property="og:description" content="Công cụ AI minh bạch tuân thủ Luật AI 134/2025/QH15." />
  <link rel="stylesheet" href="/styles.css" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"Trợ lý ảo AI Việt"}</script>
</head>
<body>
  <header>
    <div class="wrap">
      <nav aria-label="Điều hướng chính">
        <a class="brand" href="/"><img src="/favicon.svg" alt="Trợ lý ảo AI" width="28" height="28" fetchpriority="high" /><span>ViAI Assistant</span></a>
        <div class="nav-links">
          <a href="#workspace">Trợ lý AI</a>
          <a href="/privacy.html">Bảo mật</a>
          <a href="/terms.html">Điều khoản</a>
        </div>
      </nav>
    </div>
  </header>
  <main class="wrap">
    <section class="hero">
      <span class="badge">Trợ lý ảo AI · Tuân thủ Luật AI 134/2025/QH15</span>
      <h1>Trợ Lý Ảo AI Hỗ Trợ Sáng Tạo &amp; Tóm Tắt</h1>
      <p class="lead">Mọi phản hồi từ hệ thống đều được gắn nhãn rõ ràng là <strong>Nội dung được tạo bởi AI</strong> và không thay thế tư vấn y tế, pháp lý chuyên môn.</p>
    </section>
    <section id="workspace" class="card form-card">
      <div class="badge" style="margin-bottom:.6rem;">Nội dung được tạo bởi AI</div>
      <h2>Khung thử nghiệm Trợ lý ảo AI</h2>
      <p style="margin-bottom:1rem;">Điểm thưởng sử dụng trong ứng dụng chỉ dùng nội bộ, không quy đổi thành tiền mặt.</p>
      <form>
        <input class="input" type="text" name="prompt" placeholder="Nhập chủ đề cần AI gợi ý..." required />
        <label class="consent">
          <input type="checkbox" required />
          <span>Tôi đồng ý với <a href="/privacy.html">Chính sách bảo mật</a> và <a href="/terms.html">Điều khoản sử dụng</a>.</span>
        </label>
        <button class="btn btn-primary" type="submit" style="width:100%;">Tạo nội dung AI</button>
      </form>
    </section>
  </main>
  <footer>
    <div class="wrap footer-grid">
      <div><strong>ViAI Assistant</strong><p>Email: contact@example.com</p></div>
      <div><a href="/privacy.html">Chính sách bảo mật</a> · <a href="/terms.html">Điều khoản sử dụng</a></div>
    </div>
  </footer>
</body>
</html>`,
      },
      { path: "styles.css", content: AGENCY_BASE_CSS },
      { path: "privacy.html", content: COMMON_PRIVACY_HTML },
      { path: "terms.html", content: COMMON_TERMS_HTML },
      { path: "robots.txt", content: COMMON_ROBOTS_TXT },
      {
        path: "sitemap.xml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.sdk.io.vn/</loc></url>
  <url><loc>https://example.sdk.io.vn/privacy.html</loc></url>
  <url><loc>https://example.sdk.io.vn/terms.html</loc></url>
</urlset>`,
      },
      { path: "favicon.svg", content: COMMON_FAVICON_SVG },
    ],
  },
  {
    id: "game-vi",
    name: "Web Game Giải Trí (Nghị định 147/2024)",
    category: "game",
    description: "Trang giới thiệu & chơi game mini tuân thủ NĐ 147/2024: nhãn 12+, cảnh báo 180 phút, đồng hồ đếm giờ.",
    files: [
      {
        path: "index.html",
        content: `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Trò Chơi Giải Đố Không Gian Chuẩn Nghị Định 147/2024</title>
  <meta name="description" content="Trò chơi giải đố trí tuệ nhẹ nhàng chạy trực tiếp trên trình duyệt, tích hợp nhãn phân loại độ tuổi 12+ và cảnh báo sức khỏe 180 phút theo Nghị định 147/2024." />
  <link rel="canonical" href="/" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta property="og:title" content="Trò Chơi Giải Đố Không Gian" />
  <meta property="og:description" content="Game trí tuệ giải trí lành mạnh tuân thủ Nghị định 147/2024/NĐ-CP." />
  <link rel="stylesheet" href="/styles.css" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"VideoGame","name":"Star Puzzle 12+"}</script>
</head>
<body>
  <header>
    <div class="wrap">
      <nav aria-label="Điều hướng game">
        <a class="brand" href="/"><img src="/favicon.svg" alt="Star Puzzle" width="28" height="28" fetchpriority="high" /><span>Star Puzzle</span></a>
        <div class="nav-links">
          <span class="badge" style="margin:0;">12+</span>
          <a href="/privacy.html">Bảo mật</a>
          <a href="/terms.html">Điều khoản</a>
        </div>
      </nav>
    </div>
  </header>
  <main class="wrap">
    <section class="hero">
      <span class="badge">Phân loại độ tuổi: 12+ · Chế độ thử nghiệm miễn phí</span>
      <h1>Trò Chơi Giải Đố Trí Tuệ Star Puzzle</h1>
      <p class="lead">Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe. Hệ thống tự động nhắc nghỉ ngơi và giới hạn thời gian cho người chơi dưới 18 tuổi.</p>
    </section>
    <section class="bento">
      <article class="card"><h2>Cảnh báo sức khỏe</h2><p>Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe.</p></article>
      <article class="card"><h2>Bộ đếm dưới 18 tuổi</h2><p>Thời gian chơi còn lại trong ngày: <strong>180:00</strong> phút.</p></article>
      <article class="card"><h2>Không nạp tiền</h2><p>Phiên bản học tập nội bộ, không thu phí và không mô phỏng casino.</p></article>
    </section>
  </main>
  <footer>
    <div class="wrap footer-grid">
      <div><strong>Star Puzzle</strong><p>Email: contact@example.com</p></div>
      <div><a href="/privacy.html">Chính sách bảo mật</a> · <a href="/terms.html">Điều khoản sử dụng</a></div>
    </div>
  </footer>
</body>
</html>`,
      },
      { path: "styles.css", content: AGENCY_BASE_CSS },
      { path: "privacy.html", content: COMMON_PRIVACY_HTML },
      { path: "terms.html", content: COMMON_TERMS_HTML },
      { path: "robots.txt", content: COMMON_ROBOTS_TXT },
      {
        path: "sitemap.xml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.sdk.io.vn/</loc></url>
  <url><loc>https://example.sdk.io.vn/privacy.html</loc></url>
  <url><loc>https://example.sdk.io.vn/terms.html</loc></url>
</urlset>`,
      },
      { path: "favicon.svg", content: COMMON_FAVICON_SVG },
    ],
  },
];
