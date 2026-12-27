import { buildCronWorkerFiles } from "@vibecode/deployers";
import { tr, type VirtualFile } from "@vibecode/studio-ui";

export interface CronTemplate {
  readonly id: string;
  readonly title: string;
  readonly schedule: string;
  readonly description: string;
  readonly aiPrompt: string;
  readonly files: readonly VirtualFile[];
}

/** What is left to do after adding a template, for someone who has never put a Worker online. */
function templateReadme(title: string, secrets: readonly string[], notes: readonly string[] = []): VirtualFile {
  return {
    path: "README.md",
    content: tr`# ${tr(title)}

Chạy các lệnh dưới đây trong thư mục này. Nếu gõ \`cf\` mà máy báo chưa có, hãy cài một lần bằng \`npm install -g cf\`. Bước 3 cũng có thể bấm **Chạy thử** trong khung **Cloudflare Cron** của app. Lần đưa lên mạng đầu tiên hãy dùng lệnh ở bước 5, vì nút **Đưa lên mạng** không gửi kèm tệp \`.env\`.

1. Cài thư viện: \`npm install\`
2. Tạo tệp \`.env\` với các giá trị sau. Tệp này chỉ nằm trên máy bạn, đừng đưa lên Git:

   \`\`\`text
${secrets.map((s) => `   ${s}=`).join("\n")}
   \`\`\`

3. Chạy thử: \`cf dev\`, rồi mở địa chỉ nó hiện ra, thêm \`/cdn-cgi/local/scheduled\` ở cuối.
4. Đăng nhập Cloudflare: \`cf auth login\`
5. Đưa lên mạng kèm các giá trị bí mật: \`cf deploy --secrets-file .env\`
${notes.map((note) => `\n${tr(note)}\n`).join("")}`,
  };
}

const TEMPLATE_GITIGNORE: VirtualFile = { path: ".gitignore", content: "node_modules/\n.cloudflare/\n.env*\n.dev.vars*\n" };

export const CLOUDFLARE_CRON_TEMPLATES: readonly CronTemplate[] = [
  {
    id: "gold-price-d1",
    title: "Theo dõi giá vàng",
    schedule: "0 */1 * * *",
    description: "Mỗi giờ lấy giá vàng, nhờ AI tóm tắt xu hướng rồi lưu vào D1.",
    aiPrompt:
      "Customize the Cloudflare Worker cron in workers/gold-price-cron (src/index.ts, cloudflare.config.ts) for my gold price source and add a public /api/gold-prices endpoint. Use the cf CLI and cloudflare.config.ts, never wrangler.",
    get files() {
      return buildCronWorkerFiles({
      folder: "workers/gold-price-cron",
      name: "gold-price-cron",
      schedule: "0 */1 * * *",
      env: [
        'DB: bindings.d1({ name: "gold-price-cron" }),',
        'GOLD_API_URL: bindings.secret(),',
        '// Optional, for the AI summary:',
        '// AI_API_URL: bindings.secret(),',
        '// AI_API_KEY: bindings.secret(),',
      ],
      otherFiles: [
        templateReadme("Theo dõi giá vàng", ["GOLD_API_URL"]),
        TEMPLATE_GITIGNORE,
      ],
      code: `/** Made by the job itself, so the first run works, also with cf dev. */
const TABLES = [
  \`CREATE TABLE IF NOT EXISTS gold_prices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  buy_price REAL NOT NULL,
  sell_price REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'VND',
  ai_summary TEXT NOT NULL DEFAULT '',
  fetched_at TEXT NOT NULL
)\`,
  \`CREATE INDEX IF NOT EXISTS idx_gold_prices_fetched_at ON gold_prices(fetched_at DESC)\`,
];

export interface GoldCronEnv {
  DB: D1Database;
  GOLD_API_URL?: string;
  AI_API_URL?: string;
  AI_API_KEY?: string;
}

interface GoldFeedRow {
  source?: string;
  buy?: number;
  sell?: number;
}

/** An API key must not travel over an open connection. */
function requireHttps(url: string): string {
  if (!url.startsWith("https://")) throw new Error("The AI address must start with https://");
  return url;
}

export async function runGoldPriceCron(env: GoldCronEnv): Promise<void> {
  const feedUrl = env.GOLD_API_URL?.trim();
  if (!feedUrl) return;
  await env.DB.batch(TABLES.map((sql) => env.DB.prepare(sql)));

  const res = await fetch(feedUrl, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(\`Gold feed HTTP \${res.status}\`);
  const data = (await res.json()) as GoldFeedRow;

  const buyPrice = Number(data.buy ?? 0);
  const sellPrice = Number(data.sell ?? 0);
  const source = String(data.source ?? "default");
  let summary = \`Buy: \${buyPrice}, Sell: \${sellPrice}\`;

  if (env.AI_API_URL && env.AI_API_KEY) {
    const aiRes = await fetch(requireHttps(env.AI_API_URL), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: \`Bearer \${env.AI_API_KEY}\`,
      },
      body: JSON.stringify({
        prompt: \`Summarize this gold price update in 1 concise sentence: buy=\${buyPrice}, sell=\${sellPrice}.\`,
      }),
    });
    if (aiRes.ok) {
      const aiData = (await aiRes.json()) as { summary?: string };
      if (aiData.summary) summary = aiData.summary.slice(0, 500);
    }
  }

  await env.DB.prepare(
    "INSERT INTO gold_prices (source, buy_price, sell_price, ai_summary, fetched_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(source, buyPrice, sellPrice, summary, new Date().toISOString())
    .run();
}

export default {
  async scheduled(_controller, env): Promise<void> {
    await runGoldPriceCron(env);
  },
} satisfies ExportedHandler<GoldCronEnv>;
`,
      });
    },
  },
  {
    id: "auto-blog-r2-d1",
    title: "Viết bài SEO mỗi ngày",
    schedule: "0 1 * * *",
    description: "8:00 sáng giờ Việt Nam, AI viết bài và tạo ảnh, rồi lưu bản nháp để bạn duyệt.",
    aiPrompt:
      "Customize the Cloudflare Worker cron in workers/auto-blog-cron (src/index.ts, cloudflare.config.ts) to generate SEO blog posts and cover images into R2 + D1, then expose a blog listing page. Use the cf CLI and cloudflare.config.ts, never wrangler.",
    get files() {
      return buildCronWorkerFiles({
      folder: "workers/auto-blog-cron",
      name: "auto-blog-cron",
      schedule: "0 1 * * *",
      env: [
        'DB: bindings.d1({ name: "auto-blog-cron" }),',
        'MEDIA_BUCKET: bindings.r2({ name: "auto-blog-media" }),',
        'CONTENT_AI_URL: bindings.secret(),',
        'AI_API_KEY: bindings.secret(),',
        '// Optional, for cover images:',
        '// IMAGE_AI_URL: bindings.secret(),',
      ],
      otherFiles: [
        templateReadme("Viết bài SEO mỗi ngày", ["CONTENT_AI_URL", "AI_API_KEY"]),
        TEMPLATE_GITIGNORE,
      ],
      code: `/** Made by the job itself, so the first run works, also with cf dev. */
const TABLES = [
  \`CREATE TABLE IF NOT EXISTS auto_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  body_markdown TEXT NOT NULL,
  image_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL
)\`,
];

export interface AutoBlogEnv {
  DB: D1Database;
  MEDIA_BUCKET: R2Bucket;
  CONTENT_AI_URL?: string;
  IMAGE_AI_URL?: string;
  AI_API_KEY?: string;
}

/** An API key must not travel over an open connection. */
function requireHttps(url: string): string {
  if (!url.startsWith("https://")) throw new Error("The AI address must start with https://");
  return url;
}

export async function runAutoBlogCron(env: AutoBlogEnv): Promise<void> {
  if (!env.CONTENT_AI_URL || !env.AI_API_KEY) return;
  await env.DB.batch(TABLES.map((sql) => env.DB.prepare(sql)));

  const contentRes = await fetch(requireHttps(env.CONTENT_AI_URL), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: \`Bearer \${env.AI_API_KEY}\`,
    },
    body: JSON.stringify({ task: "daily-seo-post" }),
  });
  if (!contentRes.ok) throw new Error(\`Content AI HTTP \${contentRes.status}\`);
  const post = (await contentRes.json()) as {
    slug: string;
    title: string;
    summary: string;
    markdown: string;
  };
  if (!post.slug || !post.title || !post.markdown) throw new Error("The content AI sent no slug, title or markdown");

  let imageKey = "";
  if (env.IMAGE_AI_URL) {
    const imgRes = await fetch(requireHttps(env.IMAGE_AI_URL), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: \`Bearer \${env.AI_API_KEY}\`,
      },
      body: JSON.stringify({ prompt: post.title }),
    });
    if (imgRes.ok) {
      imageKey = \`posts/\${post.slug}.png\`;
      await env.MEDIA_BUCKET.put(imageKey, await imgRes.arrayBuffer(), {
        httpMetadata: { contentType: "image/png" },
      });
    }
  }

  await env.DB.prepare(
    "INSERT OR IGNORE INTO auto_posts (slug, title, summary, body_markdown, image_key, status, created_at) VALUES (?, ?, ?, ?, ?, 'draft', ?)",
  )
    .bind(post.slug, post.title, post.summary ?? "", post.markdown, imageKey, new Date().toISOString())
    .run();
}

export default {
  async scheduled(_controller, env): Promise<void> {
    await runAutoBlogCron(env);
  },
} satisfies ExportedHandler<AutoBlogEnv>;
`,
      });
    },
  },
  {
    id: "news-digest-d1",
    title: "Tổng hợp tin mới",
    schedule: "0 */3 * * *",
    description: "Mỗi 3 giờ lấy tin mới, bỏ tin trùng rồi gửi qua Telegram hoặc Discord.",
    aiPrompt:
      "Customize the Cloudflare Worker cron in workers/news-digest-cron (src/index.ts, cloudflare.config.ts) for my RSS/JSON news feeds and notification webhook. Use the cf CLI and cloudflare.config.ts, never wrangler.",
    get files() {
      return buildCronWorkerFiles({
      folder: "workers/news-digest-cron",
      name: "news-digest-cron",
      schedule: "0 */3 * * *",
      env: [
        'DB: bindings.d1({ name: "news-digest-cron" }),',
        'NEWS_FEED_URL: bindings.secret(),',
        '// Optional, for the Telegram or Discord message:',
        '// NOTIFY_WEBHOOK_URL: bindings.secret(),',
      ],
      otherFiles: [
        templateReadme("Tổng hợp tin mới", ["NEWS_FEED_URL"], [
          "Muốn nhận tin qua Telegram hoặc Discord: thêm `NOTIFY_WEBHOOK_URL=` vào `.env`, rồi bỏ dấu `//` trước dòng `NOTIFY_WEBHOOK_URL` trong `cloudflare.config.ts`.",
          "Với Discord, dán địa chỉ webhook của kênh. Với Telegram, dùng `https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<ID>`.",
        ]),
        TEMPLATE_GITIGNORE,
      ],
      code: `/** Made by the job itself, so the first run works, also with cf dev. */
const TABLES = [
  \`CREATE TABLE IF NOT EXISTS news_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  published_at TEXT NOT NULL,
  -- Empty until the message with this item has been sent.
  notified_at TEXT
)\`,
];

export interface NewsDigestEnv {
  DB: D1Database;
  NEWS_FEED_URL?: string;
  NOTIFY_WEBHOOK_URL?: string;
}

interface FeedItem {
  url: string;
  title: string;
  summary?: string;
}

interface PendingItem {
  id: number;
  external_url: string;
  title: string;
}

const MAX_MESSAGE_LENGTH = 1900; // Discord takes 2000 characters.

/** Discord, Telegram and most other services each want the text in their own field. */
export function buildNotification(webhookUrl: string, text: string): Record<string, string> {
  const { hostname, searchParams } = new URL(webhookUrl);
  if (/(^|\\.)discord(app)?\\.com$/.test(hostname)) return { content: text };
  const chatId = searchParams.get("chat_id");
  return hostname === "api.telegram.org" && chatId ? { chat_id: chatId, text } : { text };
}

/** Items stay pending until the service accepts the message, so a failed one is sent again next time. */
async function sendPendingNews(env: NewsDigestEnv, webhookUrl: string): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT id, external_url, title FROM news_items WHERE notified_at IS NULL ORDER BY id LIMIT 10",
  ).all<PendingItem>();
  const sent: PendingItem[] = [];
  let text = "";
  for (const item of results) {
    const line = \`- \${item.title.slice(0, 200)}: \${item.external_url}\`.slice(0, MAX_MESSAGE_LENGTH);
    if (text && text.length + line.length + 1 > MAX_MESSAGE_LENGTH) break;
    text += (text ? "\\n" : "") + line;
    sent.push(item);
  }
  if (sent.length === 0) return;

  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildNotification(webhookUrl, text)),
  });
  if (!res.ok) throw new Error(\`Notification HTTP \${res.status}\`);
  const now = new Date().toISOString();
  await env.DB.batch(
    sent.map(({ id }) => env.DB.prepare("UPDATE news_items SET notified_at = ? WHERE id = ?").bind(now, id)),
  );
}

export async function runNewsDigestCron(env: NewsDigestEnv): Promise<void> {
  if (!env.NEWS_FEED_URL) return;
  await env.DB.batch(TABLES.map((sql) => env.DB.prepare(sql)));
  const res = await fetch(env.NEWS_FEED_URL, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(\`News feed HTTP \${res.status}\`);
  const payload = (await res.json()) as { items?: FeedItem[] };
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 10) : [];

  const webhookUrl = env.NOTIFY_WEBHOOK_URL?.trim();
  for (const item of items) {
    if (!item.url || !item.title) continue;
    const now = new Date().toISOString();
    // Without a webhook there is nothing to send later either.
    await env.DB.prepare(
      "INSERT OR IGNORE INTO news_items (external_url, title, summary, published_at, notified_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(item.url, item.title, item.summary ?? "", now, webhookUrl ? null : now)
      .run();
  }

  if (webhookUrl) await sendPendingNews(env, webhookUrl);
}

export default {
  async scheduled(_controller, env): Promise<void> {
    await runNewsDigestCron(env);
  },
} satisfies ExportedHandler<NewsDigestEnv>;
`,
      });
    },
  },
];

/** The schedules in cloudflare.config.ts, or in the Wrangler file of an older project. */
export function extractCrons(configText: string): string[] {
  const text = configText.replace(/^\s*(?:\/\/|#).*$/gm, "");
  const scheduled = [...text.matchAll(/\bscheduled\(\s*\{[^}]*?\bschedule\s*:\s*(["'`])([^"'`]+)\1/g)].map((m) => m[2]);
  const list = /["']?\bcrons["']?\s*[:=]\s*\[([\s\S]*?)\]/i.exec(text)?.[1] ?? "";
  return [...scheduled, ...[...list.matchAll(/["']([^"']+)["']/g)].map((m) => m[1])];
}

export function buildCustomCronPrompt(schedule: string, goal: string): string {
  const cleanSchedule = schedule.trim() || "0 */1 * * *";
  return [
    `Build a 24/7 Cloudflare Workers Cron automation (schedule: "${cleanSchedule}") for: ${goal.trim()}`,
    "",
    "Requirements:",
    "- Use Cloudflare Workers scheduled() handler, D1 for database updates, and R2 if storing generated images/files.",
    "- Put the schedule in cloudflare.config.ts as triggers: [triggers.scheduled({ schedule: \"...\" })] with helpers from cf/config. Cloudflare counts weekdays from 1 = Sunday, so write names such as MON.",
    "- When a database is needed, let the job make its own D1 tables first, with CREATE TABLE IF NOT EXISTS, so it also runs in cf dev. Use the cf CLI (cf dev, cf deploy), never wrangler.",
    "- To try it, the user opens /cdn-cgi/local/scheduled on the address that cf dev shows. No other path runs the schedule.",
    "- Keep all API keys/tokens in Worker secrets (env.*) — never hardcode secrets.",
  ].join("\n");
}
