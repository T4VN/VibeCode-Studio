import type { DeployFile } from "../types.ts";
import { BASE_CSS, blank, GITIGNORE, page, type StarterLanguage } from "./shared.ts";
import { buildTeamSpaceInfraFiles, TEAM_SPACE_PASSCODE_HELPER_TS } from "./team-shared.ts";

export function teamMoodBoard(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const seedCards = [
    {
      id: "m-1",
      title: t("Phương án A: Giao diện xanh rừng tối giản", "Option A: Minimal Forest Emerald layout"),
      note: t("Tập trung độ tương phản cao, 1 nút hành động chính mỗi khung.", "High contrast with a single primary CTA per card."),
      swatch: "#1d7d4f",
      votes: 3,
      status: "shortlisted",
    },
    {
      id: "m-2",
      title: t("Phương án B: Bố cục tạp chí sáng rộng", "Option B: Bright editorial split grid"),
      note: t("Phù hợp trang giới thiệu sự kiện và hồ sơ thiết kế.", "Suited for event showcases and design portfolios."),
      swatch: "#1d5fd1",
      votes: 2,
      status: "proposed",
    },
  ];

  const body = `  <header class="wrap top">
    <strong>${name}</strong>
    <button class="quiet" id="theme" type="button">${t("Sáng / Tối", "Light / Dark")}</button>
  </header>
  <main class="wrap">
    <section class="hero">
      <h1>${name}</h1>
      <p>${t("Bảng so sánh phương án thiết kế, bình chọn và khóa quyết định của nhóm trên Cloudflare D1.", "Shared team design mood board for comparing options, voting, and locking decisions on Cloudflare D1.")}</p>
      <p>${blank(t("Điền tên dự án thiết kế hoặc thương hiệu", "Your design project or brand name"))}</p>
    </section>
    <form class="card" id="add-card" style="margin-bottom:20px">
      <div class="cards">
        <label>${t("Tên phương án", "Option title")}<br><input name="title" required style="width:100%;padding:8px;margin-top:4px" /></label>
        <label>${t("Mã màu chủ đạo", "Accent color")}<br><input name="swatch" type="color" value="#1d7d4f" style="width:100%;height:38px;padding:2px;margin-top:4px" /></label>
        <label>${t("Ghi chú thiết kế", "Design rationale")}<br><input name="note" required style="width:100%;padding:8px;margin-top:4px" /></label>
        <label>${t("Mã chốt phương án (TEAM_PASSCODE)", "Approval passcode (TEAM_PASSCODE)")}<br><input id="passcode" type="password" autocomplete="off" style="width:100%;padding:8px;margin-top:4px" /></label>
      </div>
      <div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button class="button" type="submit">${t("Đề xuất phương án", "Propose option")}</button>
        <span id="status" role="status" aria-live="polite"></span>
      </div>
    </form>
    <div id="cards" class="cards"></div>
  </main>`;

  return [
    ...buildTeamSpaceInfraFiles(slug, "cards.ts", "data/seed-cards.json"),
    {
      path: "index.html",
      content: page({
        lang,
        body,
        css: "styles.css",
        script: "app.js",
        title: name,
        description: t("Bảng chốt thiết kế & phương án", "Team Design & Review Board"),
      }),
    },
    { path: "styles.css", content: BASE_CSS },
    {
      path: "data/seed-cards.json",
      content: `${JSON.stringify(seedCards, null, 2)}\n`,
    },
    {
      path: "app.js",
      content: `const STATUS_LABELS = ${JSON.stringify({
        proposed: t("Đang đề xuất", "Proposed"),
        shortlisted: t("Vào vòng chọn", "Shortlisted"),
        approved: t("Đã chốt", "Approved"),
      })};
let cards = [];
const listEl = document.getElementById("cards");
const statusEl = document.getElementById("status");
const passEl = document.getElementById("passcode");

document.getElementById("theme")?.addEventListener("click", () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
});

function renderCards() {
  if (!listEl) return;
  const nodes = cards.map((c) => {
    const card = document.createElement("article");
    card.className = "card";
    const bar = document.createElement("div");
    bar.style.height = "10px";
    bar.style.borderRadius = "6px";
    bar.style.marginBottom = "10px";
    bar.style.background = /^#[0-9a-fA-F]{6}$/.test(String(c.swatch || "")) ? c.swatch : "#1d7d4f";
    const h3 = document.createElement("h3");
    h3.textContent = String(c.title || "");
    const p = document.createElement("p");
    p.textContent = String(c.note || "");
    const meta = document.createElement("small");
    meta.textContent = (STATUS_LABELS[c.status] || String(c.status || "proposed")) + " · " + Number(c.votes || 0) + " votes";
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.gap = "8px";
    row.style.marginTop = "12px";
    const voteBtn = document.createElement("button");
    voteBtn.type = "button";
    voteBtn.className = "quiet";
    voteBtn.textContent = "+1";
    voteBtn.addEventListener("click", () => voteCard(c.id));
    const lockBtn = document.createElement("button");
    lockBtn.type = "button";
    lockBtn.className = "quiet";
    lockBtn.textContent = c.status === "approved" ? ${JSON.stringify(t("Mở lại", "Reopen"))} : ${JSON.stringify(t("Chốt phương án", "Approve"))};
    lockBtn.addEventListener("click", () => lockCard(c.id, c.status === "approved" ? "shortlisted" : "approved"));
    row.append(voteBtn, lockBtn);
    card.append(bar, h3, p, meta, row);
    return card;
  });
  listEl.replaceChildren(...nodes);
}

async function loadCards() {
  try {
    const res = await fetch("/api/cards");
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.cards)) {
        cards = data.cards;
        renderCards();
        return;
      }
    }
  } catch {}
  const fallback = await fetch("data/seed-cards.json").then((r) => r.json()).catch(() => []);
  cards = Array.isArray(fallback) ? fallback : [];
  renderCards();
}

async function voteCard(id) {
  try {
    const res = await fetch("/api/cards/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa ghi nhận được lượt bình chọn (mã ", "Could not record vote (status "))} + res.status + ").";
      return;
    }
    await loadCards();
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Vui lòng thử lại.", "Could not reach server. Please try again."))};
  }
}

async function lockCard(id, status) {
  const headers = { "Content-Type": "application/json" };
  if (passEl && passEl.value.trim()) headers["X-Team-Passcode"] = passEl.value.trim();
  try {
    const res = await fetch("/api/cards/lock", {
      method: "POST",
      headers,
      body: JSON.stringify({ id, status }),
    });
    if (res.status === 401) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Cần nhập đúng mã TEAM_PASSCODE để chốt phương án.", "Valid TEAM_PASSCODE required to approve options."))};
      return;
    }
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa cập nhật được quyết định (mã ", "Could not update decision (status "))} + res.status + ").";
      return;
    }
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Đã cập nhật quyết định.", "Decision updated."))};
    await loadCards();
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Vui lòng thử lại.", "Could not reach server. Please try again."))};
  }
}

document.getElementById("add-card")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const fd = new FormData(form);
  const payload = {
    title: String(fd.get("title") || "").trim(),
    note: String(fd.get("note") || "").trim(),
    swatch: String(fd.get("swatch") || "#1d7d4f").trim(),
  };
  if (!payload.title) return;
  const headers = { "Content-Type": "application/json" };
  if (passEl && passEl.value.trim()) headers["X-Team-Passcode"] = passEl.value.trim();
  try {
    const res = await fetch("/api/cards", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Sai mã TEAM_PASSCODE.", "Invalid TEAM_PASSCODE."))};
      return;
    }
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa lưu được phương án (mã ", "Could not save option (status "))} + res.status + ").";
      return;
    }
    form.reset();
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Đã thêm phương án mới.", "Option added."))};
    await loadCards();
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Nội dung bạn nhập vẫn được giữ lại.", "Could not reach server. Your draft was preserved."))};
  }
});

loadCards();
`,
    },
    {
      path: "worker/cards.ts",
      content: `export interface D1Prepared {
  bind(...values: unknown[]): D1Prepared;
  all(): Promise<{ results?: Record<string, unknown>[] }>;
  run(): Promise<unknown>;
}

export interface D1Like {
  prepare(sql: string): D1Prepared;
}

export interface Env {
  DB?: D1Like;
  TEAM_PASSCODE?: string;
}

interface DesignCard {
  id: string;
  title: string;
  note: string;
  swatch: string;
  votes: number;
  status: string;
}

const VALID_STATUS = new Set(["proposed", "shortlisted", "approved"]);
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const memoryCards: DesignCard[] = ${JSON.stringify(seedCards, null, 2)};

${TEAM_SPACE_PASSCODE_HELPER_TS}

const CREATE_SQL =
  "CREATE TABLE IF NOT EXISTS design_cards (id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL, swatch TEXT NOT NULL, votes INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)";

async function ensureTable(db: D1Like): Promise<void> {
  await db.prepare(CREATE_SQL).run();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/cards") {
      if (env.DB) {
        await ensureTable(env.DB);
        const out = await env.DB.prepare(
          "SELECT id, title, note, swatch, votes, status FROM design_cards ORDER BY votes DESC, created_at DESC LIMIT 100",
        ).all();
        return Response.json({ ok: true, storage: "d1", cards: out.results ?? [] });
      }
      return Response.json({ ok: true, storage: "memory", cards: memoryCards });
    }

    if (request.method === "POST" && url.pathname === "/api/cards/vote") {
      const body = await readJsonObject(request);
      if (!body) {
        return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
      }
      const id = String(body.id ?? "").trim();
      if (!id) return Response.json({ ok: false, error: "Missing id" }, { status: 400 });
      if (env.DB) {
        await ensureTable(env.DB);
        const existing = await env.DB.prepare("SELECT id FROM design_cards WHERE id = ? LIMIT 1").bind(id).all();
        if (!existing.results?.length) {
          return Response.json({ ok: false, error: "Card not found" }, { status: 404 });
        }
        await env.DB.prepare("UPDATE design_cards SET votes = votes + 1 WHERE id = ?").bind(id).run();
      } else {
        const found = memoryCards.find((c) => c.id === id);
        if (!found) {
          return Response.json({ ok: false, error: "Card not found" }, { status: 404 });
        }
        found.votes += 1;
      }
      return Response.json({ ok: true, id });
    }

    if (request.method === "POST" && (url.pathname === "/api/cards" || url.pathname === "/api/cards/lock")) {
      if (!verifyTeamPasscode(request, env.TEAM_PASSCODE)) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const body = await readJsonObject(request);
      if (!body) {
        return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
      }

      if (url.pathname === "/api/cards") {
        const title = String(body.title ?? "").trim().slice(0, 140);
        const note = String(body.note ?? "").trim().slice(0, 280);
        const rawSwatch = String(body.swatch ?? "#1d7d4f").trim();
        const swatch = HEX_RE.test(rawSwatch) ? rawSwatch : "#1d7d4f";
        if (!title || !note) {
          return Response.json({ ok: false, error: "Missing title or note" }, { status: 400 });
        }
        const id = "card-" + crypto.randomUUID().slice(0, 8);
        const now = new Date().toISOString();
        if (env.DB) {
          await ensureTable(env.DB);
          await env.DB.prepare(
            "INSERT INTO design_cards (id, title, note, swatch, votes, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          )
            .bind(id, title, note, swatch, 0, "proposed", now)
            .run();
        } else {
          memoryCards.unshift({ id, title, note, swatch, votes: 0, status: "proposed" });
        }
        return Response.json({ ok: true, id });
      }

      const id = String(body.id ?? "").trim();
      const status = String(body.status ?? "").trim();
      if (!id || !VALID_STATUS.has(status)) {
        return Response.json({ ok: false, error: "Invalid id or status" }, { status: 400 });
      }
      if (env.DB) {
        await ensureTable(env.DB);
        const existing = await env.DB.prepare("SELECT id FROM design_cards WHERE id = ? LIMIT 1").bind(id).all();
        if (!existing.results?.length) {
          return Response.json({ ok: false, error: "Card not found" }, { status: 404 });
        }
        await env.DB.prepare("UPDATE design_cards SET status = ? WHERE id = ?").bind(status, id).run();
      } else {
        const found = memoryCards.find((c) => c.id === id);
        if (!found) {
          return Response.json({ ok: false, error: "Card not found" }, { status: 404 });
        }
        found.status = status;
      }
      return Response.json({ ok: true, id, status });
    }

    return new Response("Not Found", { status: 404 });
  },
};
`,
    },
    {
      path: ".vibecode/evals/design-review.eval.json",
      content: `${JSON.stringify(
        {
          name: t("Kiểm thử phản biện phương án thiết kế", "Design Option Critique Eval"),
          prompts: [
            t(
              "Đánh giá độ rõ ràng và tương phản của phương án sau bằng JSON {\"clarity\": string, \"risk\": string}: {{input}}",
              "Review accessibility and hierarchy of this design option in JSON {\"clarity\": string, \"risk\": string}: {{input}}",
            ),
          ],
          tests: [
            {
              id: "single-cta-check",
              vars: {
                input: t(
                  "Thẻ sản phẩm chỉ giữ 1 nút hành động chính, tỷ lệ tương phản 7:1",
                  "Product card keeps a single primary CTA with 7:1 contrast ratio",
                ),
              },
              assert: [{ type: "is-json" }, { type: "max-length", threshold: 500 }],
            },
          ],
        },
        null,
        2,
      )}\n`,
    },
    { path: ".env.example", content: "TEAM_PASSCODE=\n" },
    { path: ".gitignore", content: GITIGNORE },
  ];
}
