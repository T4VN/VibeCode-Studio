import type { DeployFile } from "../types.ts";
import { BASE_CSS, blank, GITIGNORE, page, type StarterLanguage } from "./shared.ts";
import { buildTeamSpaceInfraFiles, TEAM_SPACE_PASSCODE_HELPER_TS } from "./team-shared.ts";

export function teamEventHub(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const seedQuestions = [
    {
      id: "q-1",
      author: "An",
      question: t("Làm sao tự triển khai không gian nhóm lên tài khoản Cloudflare riêng?", "How do we deploy this team hub to our own Cloudflare account?"),
      upvotes: 5,
      answer: t("Chạy cf build rồi cf deploy ngay trong mục Đăng web.", "Run cf build and cf deploy directly from the Deploy tab."),
    },
    {
      id: "q-2",
      author: "Binh",
      question: t("Dữ liệu câu hỏi và đăng ký lưu ở đâu?", "Where are RSVPs and live Q&A entries stored?"),
      upvotes: 3,
      answer: "",
    },
  ];

  const body = `  <header class="wrap top">
    <strong>${name}</strong>
    <button class="quiet" id="theme" type="button">${t("Sáng / Tối", "Light / Dark")}</button>
  </header>
  <main class="wrap">
    <section class="hero">
      <h1>${name}</h1>
      <p>${t("Trang đăng ký sự kiện & gom câu hỏi Q&A bình chọn trực tiếp trên Cloudflare D1.", "Self-hosted event RSVP and upvoted live Q&A hub on Cloudflare D1.")}</p>
      <p>${blank(t("Điền thời gian, địa điểm hoặc link tham dự sự kiện", "Event date, venue, or livestream details"))}</p>
    </section>
    <div class="cards" style="margin-bottom:20px">
      <form class="card" id="rsvp-form">
        <h2>${t("Đăng ký tham dự", "Event RSVP")}</h2>
        <p><label>${t("Họ và tên", "Full name")}<br><input name="attendee" required style="width:100%;padding:8px;margin-top:4px" /></label></p>
        <p><label>${t("Ghi chú / Bộ phận", "Role or note")}<br><input name="org" style="width:100%;padding:8px;margin-top:4px" /></label></p>
        <button class="button" type="submit">${t("Xác nhận tham dự", "Confirm RSVP")}</button>
      </form>
      <form class="card" id="qa-form">
        <h2>${t("Gửi câu hỏi cho diễn giả", "Ask a Question")}</h2>
        <p><label>${t("Tên của bạn", "Your name")}<br><input name="author" required style="width:100%;padding:8px;margin-top:4px" /></label></p>
        <p><label>${t("Câu hỏi", "Question")}<br><textarea name="question" rows="2" required style="width:100%;padding:8px;margin-top:4px"></textarea></label></p>
        <p><label>${t("Mã điều phối viên (TEAM_PASSCODE để trả lời)", "Moderator passcode (TEAM_PASSCODE to answer)")}<br><input id="passcode" type="password" autocomplete="off" style="width:100%;padding:8px;margin-top:4px" /></label></p>
        <button class="button" type="submit">${t("Gửi câu hỏi", "Submit question")}</button>
      </form>
    </div>
    <p id="status" role="status" aria-live="polite"></p>
    <div id="qa-list" class="cards"></div>
  </main>`;

  return [
    ...buildTeamSpaceInfraFiles(slug, "hub.ts", "data/seed-qa.json"),
    {
      path: "index.html",
      content: page({
        lang,
        body,
        css: "styles.css",
        script: "app.js",
        title: name,
        description: t("Trang sự kiện & gom câu hỏi Q&A", "Event & Live Q&A Hub"),
      }),
    },
    { path: "styles.css", content: BASE_CSS },
    {
      path: "data/seed-qa.json",
      content: `${JSON.stringify(seedQuestions, null, 2)}\n`,
    },
    {
      path: "app.js",
      content: `let questions = [];
let pendingRsvpId = "";
const listEl = document.getElementById("qa-list");
const statusEl = document.getElementById("status");
const passEl = document.getElementById("passcode");

document.getElementById("theme")?.addEventListener("click", () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
});

function renderQuestions() {
  if (!listEl) return;
  const nodes = questions.map((q) => {
    const card = document.createElement("article");
    card.className = "card";
    const h3 = document.createElement("h3");
    h3.textContent = String(q.question || "");
    const meta = document.createElement("small");
    meta.textContent = String(q.author || "") + " · " + Number(q.upvotes || 0) + " upvotes";
    card.append(h3, meta);
    if (q.answer) {
      const ans = document.createElement("p");
      ans.textContent = ${JSON.stringify(t("Trả lời: ", "Answer: "))} + String(q.answer);
      card.appendChild(ans);
    }
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.flexWrap = "wrap";
    row.style.gap = "8px";
    row.style.marginTop = "10px";
    row.style.alignItems = "center";
    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "quiet";
    upBtn.textContent = "+1";
    upBtn.addEventListener("click", () => upvoteQuestion(q.id));
    const ansInput = document.createElement("input");
    ansInput.type = "text";
    ansInput.value = String(q.answer || "");
    ansInput.placeholder = ${JSON.stringify(t("Nhập câu trả lời điều phối viên...", "Moderator answer..."))};
    ansInput.setAttribute("aria-label", ${JSON.stringify(t("Câu trả lời điều phối viên", "Moderator answer"))});
    ansInput.style.flex = "1";
    ansInput.style.minWidth = "160px";
    ansInput.style.padding = "6px 8px";
    const ansBtn = document.createElement("button");
    ansBtn.type = "button";
    ansBtn.className = "quiet";
    ansBtn.textContent = ${JSON.stringify(t("Trả lời", "Answer"))};
    ansBtn.addEventListener("click", () => answerQuestion(q.id, ansInput.value));
    row.append(upBtn, ansInput, ansBtn);
    card.appendChild(row);
    return card;
  });
  listEl.replaceChildren(...nodes);
}

async function loadQuestions() {
  try {
    const res = await fetch("/api/questions");
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.questions)) {
        questions = data.questions;
        renderQuestions();
        return;
      }
    }
  } catch {}
  const fallback = await fetch("data/seed-qa.json").then((r) => r.json()).catch(() => []);
  questions = Array.isArray(fallback) ? fallback : [];
  renderQuestions();
}

async function upvoteQuestion(id) {
  try {
    const res = await fetch("/api/questions/upvote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa bình chọn được câu hỏi (mã ", "Could not upvote question (status "))} + res.status + ").";
      return;
    }
    await loadQuestions();
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Vui lòng thử lại.", "Could not reach server. Please try again."))};
  }
}

async function answerQuestion(id, rawAnswer) {
  const headers = { "Content-Type": "application/json" };
  if (passEl && passEl.value.trim()) headers["X-Team-Passcode"] = passEl.value.trim();
  try {
    const res = await fetch("/api/questions/answer", {
      method: "POST",
      headers,
      body: JSON.stringify({ id, answer: String(rawAnswer || "").trim() }),
    });
    if (res.status === 401) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Cần nhập đúng mã TEAM_PASSCODE để trả lời câu hỏi.", "Valid TEAM_PASSCODE required to answer questions."))};
      return;
    }
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa lưu được câu trả lời (mã ", "Could not save answer (status "))} + res.status + ").";
      return;
    }
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Đã cập nhật câu trả lời.", "Answer saved."))};
    await loadQuestions();
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Vui lòng thử lại.", "Could not reach server. Please try again."))};
  }
}

const rsvpFormEl = document.getElementById("rsvp-form");
rsvpFormEl?.addEventListener("input", () => {
  pendingRsvpId = "";
});
rsvpFormEl?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const fd = new FormData(form);
  const attendee = String(fd.get("attendee") || "").trim();
  const org = String(fd.get("org") || "").trim();
  if (!attendee) return;
  if (!pendingRsvpId) {
    const rand = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36);
    pendingRsvpId = "rsvp-" + rand;
  }
  const payload = { id: pendingRsvpId, attendee, org };
  try {
    const res = await fetch("/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa gửi được đăng ký (mã ", "RSVP failed (status "))} + res.status + ").";
      return;
    }
    pendingRsvpId = "";
    form.reset();
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Đã ghi nhận đăng ký tham dự.", "RSVP confirmed."))};
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ để gửi đăng ký. Vui lòng thử lại.", "Network error while sending RSVP. Please try again."))};
  }
});

document.getElementById("qa-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const fd = new FormData(form);
  const payload = {
    author: String(fd.get("author") || "").trim(),
    question: String(fd.get("question") || "").trim(),
  };
  if (!payload.question) return;
  try {
    const res = await fetch("/api/questions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa gửi được câu hỏi (mã ", "Could not submit question (status "))} + res.status + ").";
      return;
    }
    form.reset();
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Đã gửi câu hỏi.", "Question submitted."))};
    await loadQuestions();
  } catch {
    if (statusEl) statusEl.textContent = ${JSON.stringify(t("Chưa kết nối được máy chủ. Câu hỏi bạn nhập vẫn được giữ lại.", "Could not reach server. Your draft question was preserved."))};
  }
});

loadQuestions();
`,
    },
    {
      path: "worker/hub.ts",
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

interface QaItem {
  id: string;
  author: string;
  question: string;
  upvotes: number;
  answer: string;
}

interface RsvpItem {
  id: string;
  attendee: string;
  org: string;
  createdAt: string;
}

const RSVP_ID_RE = /^rsvp-[a-zA-Z0-9_-]{4,36}$/;
const memoryQuestions: QaItem[] = ${JSON.stringify(seedQuestions, null, 2)};
const memoryRsvps: RsvpItem[] = [];

${TEAM_SPACE_PASSCODE_HELPER_TS}

const CREATE_QA_SQL =
  "CREATE TABLE IF NOT EXISTS event_questions (id TEXT PRIMARY KEY, author TEXT NOT NULL, question TEXT NOT NULL, upvotes INTEGER NOT NULL, answer TEXT NOT NULL, created_at TEXT NOT NULL)";
const CREATE_RSVP_SQL =
  "CREATE TABLE IF NOT EXISTS event_rsvps (id TEXT PRIMARY KEY, attendee TEXT NOT NULL, org TEXT NOT NULL, created_at TEXT NOT NULL)";

async function ensureTables(db: D1Like): Promise<void> {
  await db.prepare(CREATE_QA_SQL).run();
  await db.prepare(CREATE_RSVP_SQL).run();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/questions") {
      if (env.DB) {
        await ensureTables(env.DB);
        const out = await env.DB.prepare(
          "SELECT id, author, question, upvotes, answer FROM event_questions ORDER BY upvotes DESC, created_at DESC LIMIT 100",
        ).all();
        return Response.json({ ok: true, storage: "d1", questions: out.results ?? [] });
      }
      return Response.json({ ok: true, storage: "memory", questions: memoryQuestions });
    }

    if (request.method === "GET" && url.pathname === "/api/rsvps") {
      if (!verifyTeamPasscode(request, env.TEAM_PASSCODE)) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      if (env.DB) {
        await ensureTables(env.DB);
        const out = await env.DB.prepare(
          "SELECT id, attendee, org, created_at AS createdAt FROM event_rsvps ORDER BY created_at DESC LIMIT 100",
        ).all();
        return Response.json({ ok: true, storage: "d1", rsvps: out.results ?? [] });
      }
      return Response.json({ ok: true, storage: "memory", rsvps: memoryRsvps });
    }

    if (request.method === "POST" && url.pathname === "/api/rsvp") {
      const body = await readJsonObject(request);
      if (!body) {
        return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
      }
      const attendee = String(body.attendee ?? "").trim().slice(0, 120);
      const org = String(body.org ?? "").trim().slice(0, 120);
      if (!attendee) return Response.json({ ok: false, error: "Missing attendee" }, { status: 400 });
      const rawClientId = typeof body.id === "string" ? body.id.trim() : "";
      const id = RSVP_ID_RE.test(rawClientId) ? rawClientId : "rsvp-" + crypto.randomUUID().slice(0, 8);
      const now = new Date().toISOString();
      const hasPasscodeConfigured = Boolean((env.TEAM_PASSCODE ?? "").trim());
      const isModerator = hasPasscodeConfigured && verifyTeamPasscode(request, env.TEAM_PASSCODE);
      if (env.DB) {
        await ensureTables(env.DB);
        const resolveExistingRsvp = async (): Promise<Response | null> => {
          const existing = await env.DB!.prepare("SELECT attendee, org FROM event_rsvps WHERE id = ? LIMIT 1")
            .bind(id)
            .all();
          const prev = existing.results?.[0];
          if (!prev) return null;
          const sameRetry = String(prev.attendee ?? "") === attendee && String(prev.org ?? "") === org;
          if (!sameRetry) {
            if (!isModerator) {
              return Response.json(
                { ok: false, error: "Moderator passcode required to modify an existing RSVP" },
                { status: hasPasscodeConfigured ? 401 : 403 },
              );
            }
            await env.DB!.prepare("UPDATE event_rsvps SET attendee = ?, org = ? WHERE id = ?")
              .bind(attendee, org, id)
              .run();
          }
          return Response.json({ ok: true, id, storage: "d1" });
        };

        const existingBefore = await env.DB.prepare("SELECT attendee, org FROM event_rsvps WHERE id = ? LIMIT 1")
          .bind(id)
          .all();
        if (existingBefore.results?.[0]) {
          const conflictRes = await resolveExistingRsvp();
          if (conflictRes && !conflictRes.ok) return conflictRes;
        } else {
          try {
            await env.DB.prepare("INSERT INTO event_rsvps (id, attendee, org, created_at) VALUES (?, ?, ?, ?)")
              .bind(id, attendee, org, now)
              .run();
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (!/UNIQUE constraint failed|PRIMARY KEY constraint failed|SQLITE_CONSTRAINT/i.test(msg)) {
              throw err;
            }
            const conflictRes = await resolveExistingRsvp();
            if (!conflictRes) throw err;
            if (!conflictRes.ok) return conflictRes;
          }
        }
      } else {
        const existingIdx = memoryRsvps.findIndex((r) => r.id === id);
        if (existingIdx >= 0) {
          const prev = memoryRsvps[existingIdx];
          const sameRetry = prev.attendee === attendee && prev.org === org;
          if (!sameRetry) {
            if (!isModerator) {
              return Response.json(
                { ok: false, error: "Moderator passcode required to modify an existing RSVP" },
                { status: hasPasscodeConfigured ? 401 : 403 },
              );
            }
            memoryRsvps[existingIdx] = { id, attendee, org, createdAt: prev.createdAt };
          }
        } else {
          memoryRsvps.unshift({ id, attendee, org, createdAt: now });
        }
      }
      if (env.N8N_WEBHOOK_URL) {
        let upstream: Response;
        try {
          upstream = await fetch(env.N8N_WEBHOOK_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ event: "event.rsvp", id, attendee, org, receivedAt: now }),
          });
        } catch {
          return Response.json({ ok: false, error: "Webhook unreachable", id }, { status: 502 });
        }
        if (!upstream.ok) {
          return Response.json({ ok: false, status: upstream.status, id }, { status: 502 });
        }
      }
      return Response.json({ ok: true, id, storage: env.DB ? "d1" : "memory" });
    }

    if (request.method === "POST" && url.pathname === "/api/questions") {
      const body = await readJsonObject(request);
      if (!body) {
        return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
      }
      const author = String(body.author ?? "").trim().slice(0, 80);
      const question = String(body.question ?? "").trim().slice(0, 320);
      if (!author || !question) {
        return Response.json({ ok: false, error: "Missing author or question" }, { status: 400 });
      }
      const id = "qa-" + crypto.randomUUID().slice(0, 8);
      const now = new Date().toISOString();
      if (env.DB) {
        await ensureTables(env.DB);
        await env.DB.prepare(
          "INSERT INTO event_questions (id, author, question, upvotes, answer, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
          .bind(id, author, question, 0, "", now)
          .run();
      } else {
        memoryQuestions.unshift({ id, author, question, upvotes: 0, answer: "" });
      }
      return Response.json({ ok: true, id });
    }

    if (request.method === "POST" && url.pathname === "/api/questions/upvote") {
      const body = await readJsonObject(request);
      if (!body) {
        return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
      }
      const id = String(body.id ?? "").trim();
      if (!id) return Response.json({ ok: false, error: "Missing id" }, { status: 400 });
      if (env.DB) {
        await ensureTables(env.DB);
        const existing = await env.DB.prepare("SELECT id FROM event_questions WHERE id = ? LIMIT 1").bind(id).all();
        if (!existing.results?.length) {
          return Response.json({ ok: false, error: "Question not found" }, { status: 404 });
        }
        await env.DB.prepare("UPDATE event_questions SET upvotes = upvotes + 1 WHERE id = ?").bind(id).run();
      } else {
        const found = memoryQuestions.find((q) => q.id === id);
        if (!found) {
          return Response.json({ ok: false, error: "Question not found" }, { status: 404 });
        }
        found.upvotes += 1;
      }
      return Response.json({ ok: true, id });
    }

    if (request.method === "POST" && url.pathname === "/api/questions/answer") {
      if (!verifyTeamPasscode(request, env.TEAM_PASSCODE)) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const body = await readJsonObject(request);
      if (!body) {
        return Response.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
      }
      const id = String(body.id ?? "").trim();
      const answer = String(body.answer ?? "").trim().slice(0, 500);
      if (!id) return Response.json({ ok: false, error: "Missing id" }, { status: 400 });
      if (env.DB) {
        await ensureTables(env.DB);
        const existing = await env.DB.prepare("SELECT id FROM event_questions WHERE id = ? LIMIT 1").bind(id).all();
        if (!existing.results?.length) {
          return Response.json({ ok: false, error: "Question not found" }, { status: 404 });
        }
        await env.DB.prepare("UPDATE event_questions SET answer = ? WHERE id = ?").bind(answer, id).run();
      } else {
        const found = memoryQuestions.find((q) => q.id === id);
        if (!found) {
          return Response.json({ ok: false, error: "Question not found" }, { status: 404 });
        }
        found.answer = answer;
      }
      return Response.json({ ok: true, id, answer });
    }

    return new Response("Not Found", { status: 404 });
  },
};
`,
    },
    {
      path: "workflows/event-rsvp-sync.n8n.json",
      content: `${JSON.stringify(
        {
          name: t("Đồng bộ đăng ký sự kiện -> Sheets & Telegram", "Event RSVP Sync -> Sheets & Telegram"),
          settings: { timezone: "Asia/Ho_Chi_Minh" },
          nodes: [
            {
              id: "1",
              name: "RSVP Webhook",
              type: "n8n-nodes-base.webhook",
              position: [80, 160],
              parameters: { path: "event-rsvp", httpMethod: "POST" },
            },
            {
              id: "2",
              name: "Settings",
              type: "n8n-nodes-base.set",
              position: [340, 160],
              parameters: {
                assignments: {
                  assignments: [
                    { id: "e1", name: "eventTitle", value: "Team Townhall", type: "string" },
                    { id: "e2", name: "sheetTabName", value: "RSVPs", type: "string" },
                  ],
                },
              },
            },
            {
              id: "3",
              name: "Telegram Notify",
              type: "n8n-nodes-base.telegram",
              position: [600, 160],
              credentials: { telegramApi: { id: "", name: "Telegram Bot" } },
              parameters: { text: '=[{{$node["Settings"].json.eventTitle}}] New RSVP: {{$node["RSVP Webhook"].json.body.attendee}}' },
            },
          ],
          connections: {
            "RSVP Webhook": { main: [[{ node: "Settings", type: "main", index: 0 }]] },
            Settings: { main: [[{ node: "Telegram Notify", type: "main", index: 0 }]] },
          },
        },
        null,
        2,
      )}\n`,
    },
    {
      path: ".vibecode/evals/event-qa-triage.eval.json",
      content: `${JSON.stringify(
        {
          name: t("Kiểm thử phân loại câu hỏi sự kiện", "Event Q&A Moderation Eval"),
          prompts: [
            t(
              "Phân loại câu hỏi Q&A sự kiện sau bằng JSON {\"topic\": string, \"safeToPublish\": boolean}: {{input}}",
              "Classify this live Q&A submission in JSON {\"topic\": string, \"safeToPublish\": boolean}: {{input}}",
            ),
          ],
          tests: [
            {
              id: "valid-tech-question",
              vars: {
                input: t(
                  "Bản tự chủ trên Cloudflare D1 có giới hạn số thành viên cùng bình chọn không?",
                  "Does the self-hosted Cloudflare D1 hub limit concurrent team voters?",
                ),
              },
              assert: [{ type: "is-json" }, { type: "icontains", value: "true" }],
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
