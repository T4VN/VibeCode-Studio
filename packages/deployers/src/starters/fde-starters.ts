import { CF_DEV_DEPENDENCIES } from "../cloudflare.ts";
import type { DeployFile } from "../types.ts";
import { BASE_CSS, blank, GITIGNORE, page, type StarterLanguage } from "./shared.ts";

export function fdeRagChatbot(name: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const kbDoc = t(
    "# Tài liệu nội bộ mẫu\n\n- Chính sách đổi trả: Khách hàng được đổi trả hoặc hoàn tiền trong vòng 7 ngày kể từ ngày mua kèm hóa đơn gốc.\n- Giờ làm việc: 08:30 - 17:30 (T2 - T6).\n",
    "# Sample Knowledge Base\n\n- Refund policy: Customers may request a refund or exchange within 7 days of purchase with the original receipt.\n- Support hours: 8:30 AM - 5:30 PM (Mon - Fri).\n",
  );
  const body = `  <main class="wrap">
    <section class="hero">
      <h1>${name}</h1>
      <p>${t("Hỏi đáp tài liệu nội bộ kèm bộ kiểm thử Golden Dataset.", "Internal docs Q&A with ready-to-run Golden Dataset evals.")}</p>
      <p>${blank(t("Điền tên đội / bộ phận sử dụng", "Your team or department name"))}</p>
    </section>
    <section class="card">
      <label for="q">${t("Câu hỏi của bạn", "Your question")}</label>
      <div style="display:flex;gap:8px;margin-top:8px">
        <input id="q" type="text" style="flex:1;padding:10px;border-radius:8px;border:1px solid var(--line)" placeholder="${t("Ví dụ: Chính sách đổi trả mấy ngày?", "Example: How many days is the refund window?")}" />
        <button id="ask" class="button" type="button">${t("Hỏi", "Ask")}</button>
      </div>
      <pre id="ans" style="white-space:pre-wrap;margin-top:14px"></pre>
    </section>
  </main>`;
  return [
    { path: "index.html", content: page({ lang, body, css: "styles.css", script: "app.js", title: name, description: t("Trợ lý RAG tài liệu nội bộ", "Internal docs RAG assistant") }) },
    { path: "styles.css", content: BASE_CSS },
    {
      path: "app.js",
      content: `const KB = {
  refund: ${JSON.stringify(t("Khách hàng được đổi trả trong vòng 7 ngày kèm hóa đơn.", "Customers may request a refund or exchange within 7 days with a receipt."))},
  hours: ${JSON.stringify(t("Giờ hỗ trợ: 08:30 - 17:30 từ Thứ 2 đến Thứ 6.", "Support hours: 8:30 AM - 5:30 PM, Monday to Friday."))},
};
const REFUND_RE = ${lang === "vi" ? "/\\b(refund(?:s|ed|ing)?|return(?:s|ed|ing)?|exchang(?:e|es|ed|ing))\\b|hoàn tiền|đổi trả|trả hàng|đổi hàng|đổi sản phẩm|(?<!(?:thay|sửa|chuyển|trao|biến|quy)\\s+)(?<![\\p{L}\\p{N}])đổi(?!\\s*(?:giờ|lịch|ca))(?![\\p{L}\\p{N}])/iu" : "/\\b(refund(?:s|ed|ing)?|return(?:s|ed|ing)?|exchang(?:e|es|ed|ing))\\b/i"};
document.getElementById("ask").addEventListener("click", () => {
  const q = document.getElementById("q").value;
  const ans = REFUND_RE.test(q) ? KB.refund : KB.hours;
  document.getElementById("ans").textContent = JSON.stringify({ answer: ans, source: "docs/knowledge-base.md" }, null, 2);
});
`,
    },
    {
      path: "docs/knowledge-base.md",
      content: kbDoc,
    },
    {
      path: ".vibecode/evals/rag-starter.eval.json",
      content: `${JSON.stringify({
        name: t("Kiểm thử RAG nội bộ", "Internal RAG Golden Eval"),
        prompts: [
          t(
            "Chỉ dựa vào tài liệu chính sách dưới đây để trả lời ngắn gọn.\n\nTài liệu:\n{{context}}\n\nCâu hỏi: {{input}}",
            "Answer concisely using ONLY the policy context below.\n\nContext:\n{{context}}\n\nQuestion: {{input}}",
          ),
        ],
        tests: [
          {
            id: "refund-policy",
            vars: {
              context: kbDoc,
              input: t("Chính sách đổi trả bao nhiêu ngày?", "How many days is the refund policy?"),
            },
            assert: [
              { type: "icontains", value: "7" },
              { type: "icontains", value: t("hóa đơn", "receipt") },
              { type: "max-length", threshold: 400 },
            ],
          },
        ],
      }, null, 2)}\n`,
    },
    { path: ".env.example", content: "OPENAI_API_KEY=\nAI_MODEL=gpt-4o-mini\n" },
    { path: ".gitignore", content: GITIGNORE },
  ];
}

export function fdeAutomationHybrid(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const body = `  <main class="wrap">
    <section class="hero">
      <h1>${name}</h1>
      <p>${t("Form tiếp nhận yêu cầu nối Cloudflare Worker + quy trình n8n 0-token.", "Intake form connected to a Cloudflare Worker and 0-token n8n workflow.")}</p>
      <p>${blank(t("Điền địa chỉ Webhook n8n của bạn", "Your n8n Webhook URL"))}</p>
    </section>
    <form class="card" id="intake">
      <p><label>${t("Tên khách hàng", "Customer name")}<br><input name="customer" required style="width:100%;padding:8px;margin-top:4px" /></label></p>
      <p><label>${t("Nội dung yêu cầu", "Request details")}<br><textarea name="note" rows="3" required style="width:100%;padding:8px;margin-top:4px"></textarea></label></p>
      <button class="button" type="submit">${t("Gửi yêu cầu", "Submit")}</button>
      <p id="status" role="status" aria-live="polite" style="margin-top:10px"></p>
    </form>
  </main>`;
  return [
    {
      path: "package.json",
      content: `${JSON.stringify(
        {
          name: slug,
          version: "1.0.0",
          private: true,
          type: "module",
          scripts: { dev: "cf dev", build: "cf build", deploy: "cf deploy" },
          devDependencies: CF_DEV_DEPENDENCIES,
        },
        null,
        2,
      )}\n`,
    },
    {
      path: "cloudflare.config.ts",
      content: `import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: ${JSON.stringify(slug)},
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-12-01",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "single-page-application",
      runWorkerFirst: false,
    },
    env: {
      ASSETS: bindings.assets(),
    },
  },
});
`,
    },
    {
      path: "vite.config.ts",
      content: `import fs from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, type Plugin } from "vite";

const ROOT_ASSETS = ["index.html", "styles.css", "app.js"] as const;

const rootAssets = (): Plugin => ({
  name: "root-assets",
  enforce: "post",
  applyToEnvironment: (env) => env.name === "client",
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      for (const key of Object.keys(bundle)) delete bundle[key];
      for (const file of ROOT_ASSETS) {
        if (fs.existsSync(file)) {
          this.emitFile({ type: "asset", fileName: file, source: fs.readFileSync(file) });
        }
      }
    },
  },
});

export default defineConfig({
  publicDir: false,
  plugins: [cloudflare(), rootAssets()],
});
`,
    },
    {
      path: "tsconfig.json",
      content: `${JSON.stringify(
        {
          compilerOptions: {
            target: "ESNext",
            module: "ESNext",
            moduleResolution: "Bundler",
            allowImportingTsExtensions: true,
            types: ["@cloudflare/workers-types", "node"],
            strict: true,
            skipLibCheck: true,
            noEmit: true,
          },
          include: ["src", "worker", "cloudflare.config.ts", "vite.config.ts"],
        },
        null,
        2,
      )}\n`,
    },
    {
      path: "src/index.ts",
      content: `import intakeWorker, { type Env as IntakeEnv } from "../worker/intake.ts";

export interface Env extends IntakeEnv {
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/intake") {
      return intakeWorker.fetch(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  },
};
`,
    },
    { path: "index.html", content: page({ lang, body, css: "styles.css", script: "app.js", title: name, description: t("Tự động hóa Hybrid", "Hybrid Automation Starter") }) },
    { path: "styles.css", content: BASE_CSS },
    {
      path: "app.js",
      content: `const form = document.getElementById("intake");
const statusEl = document.getElementById("status");
if (form && statusEl) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    statusEl.textContent = ${JSON.stringify(t("Đang gửi...", "Submitting..."))};
    const fd = new FormData(form);
    const body = {
      customer: String(fd.get("customer") ?? "").trim(),
      note: String(fd.get("note") ?? "").trim(),
    };
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        statusEl.textContent = ${JSON.stringify(t("Gửi thất bại (mã ", "Submission failed (status "))} + res.status + ").";
        return;
      }
      statusEl.textContent = ${JSON.stringify(t("Đã gửi yêu cầu thành công.", "Request submitted."))};
      form.reset();
    } catch {
      statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được tới /api/intake.", "Could not reach /api/intake."))};
    }
  });
}
`,
    },
    {
      path: "worker/intake.ts",
      content: `export interface Env {
  N8N_WEBHOOK_URL?: string;
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
    }
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
    }
    if (env.N8N_WEBHOOK_URL) {
      const upstream = await fetch(env.N8N_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!upstream.ok) {
        return Response.json({ ok: false, status: upstream.status }, { status: 502 });
      }
    }
    return Response.json({ ok: true, receivedAt: new Date().toISOString() });
  },
};
`,
    },
    {
      path: "workflows/order-intake.n8n.json",
      content: `${JSON.stringify({
        name: t("Nhận đơn Hybrid -> Telegram", "Hybrid Intake -> Telegram"),
        nodes: [
          { id: "1", name: "Webhook", type: "n8n-nodes-base.webhook", position: [0, 0], parameters: { path: "intake", httpMethod: "POST" } },
          { id: "2", name: "Telegram", type: "n8n-nodes-base.telegram", position: [260, 0], parameters: { text: "New intake received" } },
        ],
        connections: { Webhook: { main: [[{ node: "Telegram", type: "main", index: 0 }]] } },
      }, null, 2)}\n`,
    },
    { path: ".env.example", content: "N8N_WEBHOOK_URL=\nTELEGRAM_BOT_TOKEN=\n" },
    { path: ".gitignore", content: GITIGNORE },
  ];
}

export function fdeOpsPortal(name: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const body = `  <main class="wrap">
    <section class="hero">
      <h1>${name}</h1>
      <p>${t("Cổng theo dõi tác vụ & phê duyệt nội bộ cho đội vận hành.", "Internal operations dashboard for tracking tickets and approvals.")}</p>
      <p>${blank(t("Điền tên hệ thống / môi trường vận hành", "Your environment / system name"))}</p>
    </section>
    <div id="tickets" class="cards"></div>
  </main>`;
  return [
    { path: "index.html", content: page({ lang, body, css: "ops.css", script: "ops.js", title: name, description: t("Cổng vận hành nội bộ", "Internal Ops Portal") }) },
    { path: "ops.css", content: BASE_CSS },
    {
      path: "ops.js",
      content: `fetch("data/sample-tickets.json").then((r) => r.json()).then((rows) => {
  const container = document.getElementById("tickets");
  if (!container || !Array.isArray(rows)) return;
  const cards = rows.map((t) => {
    const card = document.createElement("article");
    card.className = "card";
    const h3 = document.createElement("h3");
    h3.textContent = String(t.id ?? "");
    const p = document.createElement("p");
    p.textContent = String(t.summary ?? "");
    const small = document.createElement("small");
    small.textContent = String(t.status ?? "");
    card.append(h3, p, small);
    return card;
  });
  container.replaceChildren(...cards);
});
`,
    },
    {
      path: "data/sample-tickets.json",
      content: `${JSON.stringify([
        { id: "OPS-101", summary: t("Đồng bộ đơn hàng sang Google Sheets", "Sync orders to Google Sheets"), status: "ready" },
        { id: "OPS-102", summary: t("Kiểm tra Golden Dataset trước bàn giao", "Run Golden Dataset eval before handover"), status: "in-progress" },
      ], null, 2)}\n`,
    },
    {
      path: ".vibecode/evals/ops-checks.eval.json",
      content: `${JSON.stringify({
        name: t("Kiểm thử Ops Portal", "Ops Portal Triage Eval"),
        prompts: ["Classify ticket priority (P1/P2/P3) in JSON: {{input}}"],
        tests: [
          {
            id: "outage-p1",
            vars: { input: "Production webhook returning HTTP 500 for all customers" },
            assert: [{ type: "is-json" }, { type: "icontains", value: "P1" }],
          },
        ],
      }, null, 2)}\n`,
    },
    { path: ".gitignore", content: GITIGNORE },
  ];
}
