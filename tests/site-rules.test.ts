import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SITE_CATEGORIES,
  SITE_CATEGORY_NAMES,
  SITE_REGIONS,
  SITE_REGION_NAMES,
  buildSiteFixPrompt,
  buildSiteRulesPrompt,
  checkSite,
  formatSiteReport,
  isSiteCategory,
  isSiteRegion,
  type SiteCategory,
  type SiteRegion,
} from "../packages/studio-ui/src/rules/site-rules.ts";

const page = (body: string, head = "") => `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Quán cà phê Nắng, Đà Lạt</title>
<meta name="viewport" content="width=device-width">
<meta content="${"Cà phê rang mộc, bánh nướng mỗi sáng và góc ngồi yên tĩnh giữa Đà Lạt. "}" name='description'>
<link href="https://example.com/" rel="canonical">${head}</head><body>${body}</body></html>`;

const clean = [
  {
    path: "index.html",
    content: page(
      `<!-- <img src="old.png"> --><h1>Nắng</h1><img src="a.webp" alt="Quán > sân" width="800" height="400">`,
      `<script type="application/ld+json">{"a":"<h1>"}</script><script src="app.js" defer></script>`,
    ),
  },
  { path: "privacy.html", content: page("<h1>Quyền riêng tư</h1><h2>Cookie</h2>") },
  { path: "dieu-khoan/index.html", content: page("<h1>Điều khoản</h1><h2>Miễn trừ trách nhiệm</h2>") },
  { path: "gioi-thieu.html", content: page("<h1>Giới thiệu</h1>") },
  { path: "lien-he.html", content: page("<h1>Liên hệ</h1>") },
  { path: "public/.well-known/security.txt", content: "Contact: mailto:a@example.com" },
  { path: "robots.txt", content: "User-agent: *" },
  { path: "app/sitemap.ts", content: "" },
];

const messages = (files: Parameters<typeof checkSite>[0], category: SiteCategory = "showcase", region: SiteRegion = "vietnam") =>
  checkSite(files, category, region).findings.map((f) => f.message).join("\n");

test("a site that follows the rules has no findings", () => {
  const report = checkSite(clean, "showcase");
  assert.deepEqual(report.findings, []);
  assert.equal(report.pages, 5);
  assert.match(formatSiteReport(report), /Không phát hiện[\s\S]*không phải tư vấn pháp lý/);
});

test("the check names what is missing on a page and in the project", () => {
  const found = messages([
    {
      path: "index.html",
      content: `<html><head><script src="a.js"></script></head><body><h1>A</h1><h1>B</h1><img src="a.png"></body></html>`,
    },
  ]);
  for (const expected of [/Thiếu thẻ <title>/, /Thiếu thẻ mô tả/, /thuộc tính lang/, /viewport/, /2 thẻ <h1>/, /chưa có width và height/, /\(alt\)/, /tải chậm/, /JSON-LD/, /trang chính sách quyền riêng tư/, /trang điều khoản/, /chính sách cookie/, /miễn trừ trách nhiệm/, /trang liên hệ/, /trang giới thiệu/, /security\.txt/, /robots\.txt/, /sitemap\.xml/])
    assert.match(found, expected);
});

test("consent boxes must exist and not be ticked in advance", () => {
  const form = (inner: string) => messages([...clean, { path: "dang-ky.html", content: page(`<h1>Đăng ký</h1><form>${inner}</form>`) }]);
  assert.match(form(`<input type="email">`), /không có ô đồng ý/);
  assert.match(form(`<input type="email"><label><input type="checkbox" checked> Tôi đồng ý</label>`), /đánh dấu sẵn/);
  assert.equal(form(`<input type="email"><label><input type="checkbox" class="checked"> Tôi đồng ý</label>`), "");
  assert.equal(form(`<input type="search" name="q">`), "");
});

test("a page filled by a script is not blamed for a missing heading", () => {
  const shell = page(`<div id="root"></div><noscript>Hãy bật JavaScript</noscript>`);
  assert.doesNotMatch(messages([{ path: "index.html", content: shell }]), /<h1>/);
});

test("each kind of site has its own checks", () => {
  const shop = messages(clean, "ecommerce");
  for (const expected of [/chính sách giá/, /thanh toán/, /giao hàng/, /đổi trả/]) assert.match(shop, expected);
  const pages = ["bang-gia", "thanh-toan", "giao-hang", "doi-tra"].map((name) => ({ path: `app/${name}/page.tsx`, content: "" }));
  assert.equal(messages([...clean, ...pages], "ecommerce"), "");

  assert.match(messages(clean, "ai-tool"), /đang dùng AI/);
  assert.equal(messages([...clean, { path: "chat.js", content: `"Trợ lý ảo AI"` }], "ai-tool"), "");

  assert.match(messages(clean, "game"), /180 phút[\s\S]*nhãn độ tuổi/);
  const label = "Dành cho 12+. Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe";
  assert.equal(messages([...clean, { path: "game.js", content: label }], "game"), "");
});

test("the prompt has the law of the chosen kind only, and forbids made-up owner details", () => {
  const prompts = Object.fromEntries(Object.keys(SITE_CATEGORIES).filter(isSiteCategory).map((id) => [id, buildSiteRulesPrompt(id, "vietnam")]));
  for (const text of Object.values(prompts)) {
    assert.match(text, /91\/2025\/QH15/);
    assert.match(text, /Never invent/);
  }
  assert.match(prompts.ecommerce, /122\/2025\/QH15/);
  assert.match(prompts["ai-tool"], /134\/2025\/QH15/);
  assert.match(prompts.game, /147\/2024/);
  assert.doesNotMatch(prompts.showcase, /122\/2025|134\/2025|147\/2024/);
  assert.match(buildSiteFixPrompt(checkSite([], "game")), /Không tự bịa[\s\S]*- Không thấy trang chính sách quyền riêng tư/);
});

test("the region decides which laws the prompt and the check mention", () => {
  const vietnam = /91\/2025|122\/2025|134\/2025|147\/2024|VND/;
  const abroad = /GDPR|CCPA|COPPA|2011\/83|AI Act|PEGI/;
  for (const id of Object.keys(SITE_CATEGORIES).filter(isSiteCategory)) {
    assert.doesNotMatch(buildSiteRulesPrompt(id, "vietnam"), abroad);
    assert.doesNotMatch(buildSiteRulesPrompt(id, "global"), vietnam);
    const both = buildSiteRulesPrompt(id);
    assert.match(both, vietnam);
    assert.match(both, abroad);
    assert.doesNotMatch(formatSiteReport(checkSite([], id, "global")), /Luật \d|Nghị định/);
    assert.doesNotMatch(formatSiteReport(checkSite([], id, "vietnam")), /GDPR|CCPA|COPPA|Chỉ thị/);
  }
  assert.match(messages(clean, "ecommerce", "global"), /rút khỏi hợp đồng[\s\S]*khả năng tiếp cận/);
  assert.match(messages(clean, "game", "global"), /IARC/);
});

test("trackers need a consent tool, and a banner component is not a cookie page", () => {
  const tag = { path: "src/app.js", content: `load("https://www.googletagmanager.com/gtag/js")` };
  const report = checkSite([...clean, tag], "showcase", "global");
  assert.deepEqual(report.findings.map((f) => f.level), ["problem"]);
  assert.match(report.findings[0].message, /đồng ý cookie/);
  assert.equal(messages([...clean, tag, { path: "src/consent.js", content: `gtag("consent", "default", {})` }], "showcase", "global"), "");
  assert.equal(messages([...clean, { path: "README.md", content: tag.content }], "showcase", "global"), "");
  assert.match(messages([{ path: "components/cookie-banner.tsx", content: "" }]), /chính sách cookie/);
  assert.doesNotMatch(messages([{ path: "app/cookies/page.tsx", content: "" }]), /chính sách cookie/);
});

test("the setting is off by default and offers the same kinds as the code", () => {
  assert.equal(isSiteCategory(""), false);
  assert.equal(isSiteCategory("toString"), false);
  const manifest = JSON.parse(readFileSync(new URL("../packages/vscode-extension/package.json", import.meta.url), "utf8")) as {
    contributes: { configuration: { properties: Record<string, { default: unknown; enum: string[]; enumDescriptions: string[] }> } };
  };
  const setting = manifest.contributes.configuration.properties["vibecode.siteRules"];
  assert.equal(isSiteRegion("toString"), false);
  const region = manifest.contributes.configuration.properties["vibecode.siteRegion"];
  assert.equal(region.default, "all");
  assert.deepEqual(region.enum, Object.keys(SITE_REGIONS));
  assert.deepEqual(region.enumDescriptions, Object.values(SITE_REGION_NAMES));
  assert.equal(setting.default, "");
  assert.deepEqual(setting.enum, ["", ...Object.keys(SITE_CATEGORIES)]);
  assert.deepEqual(setting.enumDescriptions, ["Tắt", ...Object.values(SITE_CATEGORY_NAMES)]);
});
