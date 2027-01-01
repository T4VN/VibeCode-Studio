import type { DeployFile } from "../types.ts";
import { BASE_CSS, blank, GITIGNORE, page, type StarterLanguage } from "./shared.ts";
import { buildTeamSpaceInfraFiles, TEAM_SPACE_PASSCODE_HELPER_TS } from "./team-shared.ts";

export function teamContentPlanner(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const seedItems = [
    {
      id: "c-101",
      title: t("Bài giới thiệu tính năng mới tháng này", "Monthly product update post"),
      owner: "Minh",
      dueDate: "2027-01-15",
      stage: "draft",
    },
    {
      id: "c-102",
      title: t("Hướng dẫn khách hàng mới tự triển khai", "Self-onboarding guide for customers"),
      owner: "Lan",
      dueDate: "2027-01-20",
      stage: "review",
    },
  ];

  const body = `  <header class="wrap top">
    <strong>${name}</strong>
    <button class="quiet" id="theme" type="button">${t("Sáng / Tối", "Light / Dark")}</button>
  </header>
  <main class="wrap">
    <section class="hero">
      <h1>${name}</h1>
      <p>${t("Không gian lên lịch nội dung & phân công nhóm tự chủ trên Cloudflare D1.", "Self-hosted team content calendar and task board on Cloudflare D1.")}</p>
      <p>${blank(t("Điền tên nhóm hoặc chiến dịch của bạn", "Your team or campaign name"))}</p>
    </section>
    <form class="card" id="add-item" style="margin-bottom:20px">
      <div class="cards">
        <label>${t("Tiêu đề đầu việc", "Item title")}<br><input name="title" required style="width:100%;padding:8px;margin-top:4px" /></label>
        <label>${t("Người phụ trách", "Assignee")}<br><input name="owner" required style="width:100%;padding:8px;margin-top:4px" /></label>
        <label>${t("Hạn hoàn thành", "Due date")}<br><input name="dueDate" type="date" style="width:100%;padding:8px;margin-top:4px" /></label>
        <label>${t("Mã nhóm (nếu bật TEAM_PASSCODE)", "Team passcode (if enabled)")}<br><input id="passcode" type="password" autocomplete="off" style="width:100%;padding:8px;margin-top:4px" /></label>
      </div>
      <div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center">
        <button class="button" type="submit">${t("Thêm đầu việc", "Add item")}</button>
        <select id="stage-filter" class="quiet" aria-label="${t("Lọc trạng thái", "Filter stage")}">
          <option value="all">${t("Tất cả trạng thái", "All stages")}</option>
          <option value="idea">${t("Ý tưởng", "Idea")}</option>
          <option value="draft">${t("Đang viết", "Draft")}</option>
          <option value="review">${t("Chờ duyệt", "Review")}</option>
          <option value="published">${t("Đã đăng", "Published")}</option>
        </select>
        <span id="status" role="status" aria-live="polite"></span>
      </div>
    </form>
    <div id="board" class="cards"></div>
  </main>`;

  return [
    ...buildTeamSpaceInfraFiles(slug, "board.ts", "data/seed-items.json"),
    {
      path: "index.html",
      content: page({
        lang,
        body,
        css: "styles.css",
        script: "app.js",
        title: name,
        description: t("Lịch nội dung & phân công nhóm", "Team Content & Task Space"),
      }),
    },
    { path: "styles.css", content: BASE_CSS },
    {
      path: "data/seed-items.json",
      content: `${JSON.stringify(seedItems, null, 2)}\n`,
    },
    {
      path: "app.js",
      content: `const STAGES = ["idea", "draft", "review", "published"];
const STAGE_LABELS = ${JSON.stringify({
        idea: t("Ý tưởng", "Idea"),
        draft: t("Đang viết", "Draft"),
        review: t("Chờ duyệt", "Review"),
        published: t("Đã đăng", "Published"),
      })};
let items = [];
const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const filterEl = document.getElementById("stage-filter");
const passEl = document.getElementById("passcode");

document.getElementById("theme")?.addEventListener("click", () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
});

function nextStageOf(cur) {
  const idx = STAGES.indexOf(cur);
  return STAGES[(idx + 1) % STAGES.length];
}

function renderBoard() {
  if (!boardEl) return;
  const wanted = filterEl ? filterEl.value : "all";
  const shown = wanted === "all" ? items : items.filter((it) => it.stage === wanted);
  const cards = shown.map((it) => {
    const card = document.createElement("article");
    card.className = "card";
    const h3 = document.createElement("h3");
    h3.textContent = String(it.title || "");
    const meta = document.createElement("p");
    meta.textContent = String(it.owner || "") + (it.dueDate ? " · " + String(it.dueDate) : "");
    const badge = document.createElement("small");
    badge.textContent = STAGE_LABELS[it.stage] || String(it.stage || "idea");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quiet";
    btn.style.marginTop = "10px";
    btn.style.display = "block";
    const targetStage = nextStageOf(it.stage || "idea");
    btn.textContent = ${JSON.stringify(t("Chuyển sang: ", "Move to: "))} + (STAGE_LABELS[targetStage] || targetStage);
    btn.addEventListener("click", () => advanceStage(it.id, targetStage));
    card.append(h3, meta, badge, btn);
    return card;
  });
  boardEl.replaceChildren(...cards);
}

async function loadItems() {
  try {
    const res = await fetch("/api/items");
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.items)) {
        items = data.items;
        renderBoard();
        return;
      }
    }
  } catch {}
  const fallback = await fetch("data/seed-items.json").then((r) => r.json()).catch(() => []);
  items = Array.isArray(fallback) ? fallback : [];
  renderBoard();
}

async function advanceStage(id, stage) {
  const headers = { "Content-Type": "application/json" };
  if (passEl && passEl.value.trim()) headers["X-Team-Passcode"] = passEl.value.trim();
  try {
    const res = await fetch("/api/items/status", {
      method: "POST",
      headers,
      body: JSON.stringify({ id, stage }),
    });
    if (res.status === 401) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Sai mã nhóm (TEAM_PASSCODE).", "Invalid team passcode."))};
      return;
    }
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa cập nhật được trạng thái (mã ", "Could not update stage (status "))} + res.status + ").";
      return;
    }
    await loadItems();
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Đã cập nhật trạng thái.", "Stage updated."))};
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Vui lòng thử lại.", "Could not reach server. Please try again."))};
  }
}

filterEl?.addEventListener("change", renderBoard);

document.getElementById("add-item")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const fd = new FormData(form);
  const payload = {
    title: String(fd.get("title") || "").trim(),
    owner: String(fd.get("owner") || "").trim(),
    dueDate: String(fd.get("dueDate") || "").trim(),
  };
  if (!payload.title) return;
  const headers = { "Content-Type": "application/json" };
  if (passEl && passEl.value.trim()) headers["X-Team-Passcode"] = passEl.value.trim();
  try {
    const res = await fetch("/api/items", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Sai mã nhóm (TEAM_PASSCODE).", "Invalid team passcode."))};
      return;
    }
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa lưu được đầu việc (mã ", "Could not save item (status "))} + res.status + ").";
      return;
    }
    form.reset();
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Đã thêm vào lịch nội dung.", "Added to content board."))};
    await loadItems();
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Nội dung bạn nhập vẫn được giữ lại.", "Could not reach server. Your draft was preserved."))};
  }
});

loadItems();
`,
    },
    {
      path: "worker/board.ts",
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
  N8N_WEBHOOK_URL?: string;
}

interface ContentItem {
  id: string;
  title: string;
  owner: string;
  dueDate: string;
  stage: string;
}

const VALID_STAGES = new Set(["idea", "draft", "review", "published"]);
const memoryItems: ContentItem[] = ${JSON.stringify(seedItems, null, 2)};

${TEAM_SPACE_PASSCODE_HELPER_TS}

const CREATE_SQL =
  "CREATE TABLE IF NOT EXISTS content_items (id TEXT PRIMARY KEY, title TEXT NOT NULL, owner TEXT NOT NULL, due_date TEXT NOT NULL, stage TEXT NOT NULL, created_at TEXT NOT NULL)";

async function ensureTable(db: D1Like): Promise<void> {
  await db.prepare(CREATE_SQL).run();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/items") {
      if (env.DB) {
        await ensureTable(env.DB);
        const out = await env.DB.prepare(
          "SELECT id, title, owner, due_date AS dueDate, stage FROM content_items ORDER BY created_at DESC LIMIT 100",
        ).all();
        return Response.json({ ok: true, storage: "d1", items: out.results ?? [] });
      }
      return Response.json({ ok: true, storage: "memory", items: memoryItems });
    }

    if (request.method === "POST" && (url.pathname === "/api/items" || url.pathname === "/api/items/status")) {
      if (!verifyTeamPasscode(request, env.TEAM_PASSCODE)) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const body = await readJsonObject(request);
      if (!body) {
        return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
      }

      if (url.pathname === "/api/items") {
        const title = String(body.title ?? "").trim().slice(0, 160);
        const owner = String(body.owner ?? "").trim().slice(0, 80);
        const dueDate = String(body.dueDate ?? "").trim().slice(0, 32);
        if (!title || !owner) {
          return Response.json({ ok: false, error: "Missing title or owner" }, { status: 400 });
        }
        const id = "item-" + crypto.randomUUID().slice(0, 8);
        const now = new Date().toISOString();
        if (env.DB) {
          await ensureTable(env.DB);
          await env.DB.prepare(
            "INSERT INTO content_items (id, title, owner, due_date, stage, created_at) VALUES (?, ?, ?, ?, ?, ?)",
          )
            .bind(id, title, owner, dueDate, "idea", now)
            .run();
        } else {
          memoryItems.unshift({ id, title, owner, dueDate, stage: "idea" });
        }
        return Response.json({ ok: true, id });
      }

      const id = String(body.id ?? "").trim();
      const stage = String(body.stage ?? "").trim();
      if (!id || !VALID_STAGES.has(stage)) {
        return Response.json({ ok: false, error: "Invalid id or stage" }, { status: 400 });
      }
      if (env.DB) {
        await ensureTable(env.DB);
        const existing = await env.DB.prepare("SELECT id FROM content_items WHERE id = ? LIMIT 1").bind(id).all();
        if (!existing.results?.length) {
          return Response.json({ ok: false, error: "Item not found" }, { status: 404 });
        }
        await env.DB.prepare("UPDATE content_items SET stage = ? WHERE id = ?").bind(stage, id).run();
      } else {
        const found = memoryItems.find((it) => it.id === id);
        if (!found) {
          return Response.json({ ok: false, error: "Item not found" }, { status: 404 });
        }
        found.stage = stage;
      }
      if (stage === "published" && env.N8N_WEBHOOK_URL) {
        const upstream = await fetch(env.N8N_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: "content.published", id, stage }),
        });
        if (!upstream.ok) {
          return Response.json({ ok: false, status: upstream.status }, { status: 502 });
        }
      }
      return Response.json({ ok: true, id, stage });
    }

    return new Response("Not Found", { status: 404 });
  },
};
`,
    },
    {
      path: "workflows/content-publish-notify.n8n.json",
      content: `${JSON.stringify(
        {
          name: t("Thông báo bài đã đăng -> Telegram", "Content Published -> Telegram"),
          settings: { timezone: "Asia/Ho_Chi_Minh" },
          nodes: [
            {
              id: "1",
              name: "Webhook",
              type: "n8n-nodes-base.webhook",
              position: [80, 140],
              parameters: { path: "content-published", httpMethod: "POST" },
            },
            {
              id: "2",
              name: "Settings",
              type: "n8n-nodes-base.set",
              position: [340, 140],
              parameters: {
                assignments: {
                  assignments: [
                    { id: "s1", name: "channelLabel", value: "team-updates", type: "string" },
                    { id: "s2", name: "notifyOnPublish", value: true, type: "boolean" },
                  ],
                },
              },
            },
            {
              id: "3",
              name: "Telegram",
              type: "n8n-nodes-base.telegram",
              position: [600, 140],
              credentials: { telegramApi: { id: "", name: "Telegram Bot" } },
              parameters: { text: '=[{{$node["Settings"].json.channelLabel}}] Published item {{$node["Webhook"].json.body.id}}' },
            },
          ],
          connections: {
            Webhook: { main: [[{ node: "Settings", type: "main", index: 0 }]] },
            Settings: { main: [[{ node: "Telegram", type: "main", index: 0 }]] },
          },
        },
        null,
        2,
      )}\n`,
    },
    {
      path: ".vibecode/evals/content-brief.eval.json",
      content: `${JSON.stringify(
        {
          name: t("Kiểm thử tóm tắt lịch nội dung", "Content Brief Summary Eval"),
          prompts: [
            t(
              "Viết tóm tắt 2 câu cho đầu việc nội dung sau bằng JSON {\"headline\": string, \"cta\": string}: {{input}}",
              "Write a 2-sentence content brief in JSON {\"headline\": string, \"cta\": string}: {{input}}",
            ),
          ],
          tests: [
            {
              id: "launch-post",
              vars: {
                input: t(
                  "Ra mắt bảng phân công nội dung tự chủ trên Cloudflare D1 cho nhóm 10 người",
                  "Launch self-hosted Cloudflare D1 content board for a 10-person team",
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
    { path: ".env.example", content: "TEAM_PASSCODE=\nN8N_WEBHOOK_URL=\n" },
    { path: ".gitignore", content: GITIGNORE },
  ];
}
