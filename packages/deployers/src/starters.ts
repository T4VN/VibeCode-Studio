import { CF_DEV_DEPENDENCIES } from "./cloudflare.ts";
import { sanitizeProjectSlug } from "./security.ts";
import { tr } from "./texts.ts";
import type { DeployFile } from "./types.ts";

/** Small projects that work at once, for someone who starts with an empty folder. */

export type StarterId =
  | "landing"
  | "react-vite"
  | "online-shop"
  | "team-content-planner"
  | "team-mood-board"
  | "team-event-hub"
  | "fde-rag-chatbot"
  | "fde-automation-hybrid"
  | "fde-ops-portal";
export type StarterLanguage = "vi" | "en";
export type StarterCategory = "basic" | "team" | "fde";

export interface Starter {
  readonly id: StarterId;
  readonly title: string;
  readonly hint: string;
  readonly folderName: string;
  readonly category?: StarterCategory;
}

export const listStarters = (): readonly Starter[] => [
  { id: "landing", title: tr("Trang giới thiệu"), hint: tr("HTML, CSS và JS gọn nhẹ, có giao diện sáng và tối."), folderName: "my-website", category: "basic" },
  { id: "react-vite", title: tr("Web app React"), hint: tr("React, TypeScript và Vite. Cần cài thư viện."), folderName: "my-app", category: "basic" },
  { id: "online-shop", title: tr("Cửa hàng online"), hint: tr("Sản phẩm, giỏ hàng và khung các trang chính sách."), folderName: "my-shop", category: "basic" },
  { id: "team-content-planner", title: tr("Lịch nội dung & phân công nhóm"), hint: tr("Bảng kế hoạch bài viết 4 cột, lưu trên Cloudflare D1 + đồng bộ n8n."), folderName: "team-content-space", category: "team" },
  { id: "team-mood-board", title: tr("Bảng chốt thiết kế & phương án"), hint: tr("So sánh phương án, bình chọn và khóa quyết định của nhóm trên Cloudflare D1."), folderName: "team-design-board", category: "team" },
  { id: "team-event-hub", title: tr("Trang sự kiện & gom câu hỏi Q&A"), hint: tr("Đăng ký tham dự, bình chọn câu hỏi trực tiếp trên Cloudflare D1 và đồng bộ n8n."), folderName: "team-event-hub", category: "team" },
  { id: "fde-rag-chatbot", title: tr("RAG Chatbot tài liệu nội bộ"), hint: tr("Giao diện hỏi đáp, tài liệu mẫu và bộ kiểm thử Golden Dataset sẵn sàng."), folderName: "fde-rag-chatbot", category: "fde" },
  { id: "fde-automation-hybrid", title: tr("Tự động hóa Hybrid (0-token)"), hint: tr("Form nhận đơn, Cloudflare Worker webhook và mẫu quy trình n8n."), folderName: "fde-automation", category: "fde" },
  { id: "fde-ops-portal", title: tr("Cổng vận hành nội bộ (Ops Portal)"), hint: tr("Bảng điều khiển nội bộ, dữ liệu mẫu và bài kiểm thử Eval cục bộ."), folderName: "fde-ops-portal", category: "fde" },
];

export const isStarterId = (value: unknown): value is StarterId =>
  value === "landing" ||
  value === "react-vite" ||
  value === "online-shop" ||
  value === "team-content-planner" ||
  value === "team-mood-board" ||
  value === "team-event-hub" ||
  value === "fde-rag-chatbot" ||
  value === "fde-automation-hybrid" ||
  value === "fde-ops-portal";

const escapeText = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What only the owner knows. It stands out on the page until it is filled in. */
const blank = (text: string): string => `<mark>[${text}]</mark>`;

const BASE_CSS = `:root {
  color-scheme: light dark;
  --bg: light-dark(#ffffff, #14161a);
  --soft: light-dark(#f3f5f8, #1e2127);
  --text: light-dark(#1c2230, #e8eaf0);
  --muted: light-dark(#5a6375, #a4acbc);
  --line: light-dark(#dfe3ea, #323743);
  --accent: light-dark(#1d5fd1, #7fb0ff);
  --on-accent: light-dark(#ffffff, #0d1626);
}
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; }

* { box-sizing: border-box; }
body { margin: 0; font: 17px/1.6 system-ui, sans-serif; background: var(--bg); color: var(--text); }
a { color: var(--accent); }
h1, h2, h3 { line-height: 1.2; text-wrap: balance; }
mark { background: light-dark(#fff0b3, #5b4a08); color: inherit; padding: 0 .25em; border-radius: 4px; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }

.wrap { max-width: 1040px; margin: 0 auto; padding: 0 20px; }
.top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; padding-block: 16px; }
.top strong { margin-right: auto; font-size: 1.1rem; }
.top a { color: inherit; text-decoration: none; }
.button { display: inline-block; padding: 10px 18px; border: 0; border-radius: 10px; background: var(--accent); color: var(--on-accent); font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
.quiet { padding: 6px 12px; border: 1px solid var(--line); border-radius: 10px; background: none; color: inherit; font: inherit; cursor: pointer; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 18px; }
.card { padding: 20px; border: 1px solid var(--line); border-radius: 14px; background: var(--soft); }
section { padding-block: 40px; }
footer { margin-top: 40px; padding-block: 24px; border-top: 1px solid var(--line); color: var(--muted); }
`;

const GITIGNORE = "node_modules/\ndist/\n.env\n.env.*\n!.env.example\n.dev.vars\n.cloudflare/\n.vercel/\n.netlify/\n.DS_Store\n";

interface Page {
  readonly lang: StarterLanguage;
  readonly title: string;
  readonly description: string;
  readonly css: string;
  readonly script?: string;
  readonly body: string;
}

const page = ({ lang, title, description, css, script, body }: Page): string => `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="stylesheet" href="${css}">${script ? `\n  <script src="${script}" defer></script>` : ""}
</head>
<body>
${body}
</body>
</html>
`;

function landing(name: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const cards = [
    [t("Điều bạn làm tốt nhất", "What you do best"), t("Nói bằng một hai câu khách nhận được gì.", "Say in a sentence or two what people get.")],
    [t("Cách bạn làm việc", "How you work"), t("Kể các bước từ lúc liên hệ tới lúc xong việc.", "Tell the steps from the first contact to the finished work.")],
    [t("Vì sao chọn bạn", "Why choose you"), t("Đưa một ví dụ thật, đừng dùng lời khen chung chung.", "Give a real example instead of general praise.")],
  ];
  const body = `  <header class="wrap top">
    <strong>${name}</strong>
    <a href="#about">${t("Giới thiệu", "About")}</a>
    <a href="#contact">${t("Liên hệ", "Contact")}</a>
    <button class="quiet" id="theme" type="button">${t("Sáng / Tối", "Light / Dark")}</button>
  </header>
  <main class="wrap">
    <section class="hero">
      <h1>${blank(t("Một câu nói bạn làm gì và cho ai", "One sentence on what you do and for whom"))}</h1>
      <p>${t("Viết thêm hai câu ở đây để người mới ghé hiểu ngay họ đang ở đâu.", "Add two sentences here, so that a new visitor knows at once where they are.")}</p>
      <a class="button" href="#contact">${t("Liên hệ với tôi", "Get in touch")}</a>
    </section>
    <section id="about">
      <h2>${t("Tôi giúp được gì", "What I can help with")}</h2>
      <div class="cards">
${cards.map(([title, text]) => `        <article class="card"><h3>${title}</h3><p>${text}</p></article>`).join("\n")}
      </div>
    </section>
    <section id="contact">
      <h2>${t("Liên hệ", "Contact")}</h2>
      <p>Email: ${blank(t("Điền email của bạn", "Your email"))}<br>${t("Điện thoại", "Phone")}: ${blank(t("Điền số điện thoại", "Your phone number"))}</p>
    </section>
  </main>
  <footer class="wrap">© <span id="year"></span> ${name}</footer>`;
  return [
    {
      path: "index.html",
      content: page({
        lang, body, css: "styles.css", script: "main.js", title: name,
        description: t(
          `${name}: giới thiệu ngắn, những việc tôi giúp được và cách liên hệ với tôi.`,
          `${name}: a short introduction, what I can help you with, and how to get in touch.`,
        ),
      }),
    },
    { path: "styles.css", content: `${BASE_CSS}\n.hero { padding-block: 72px; }\n.hero h1 { max-width: 18ch; font-size: clamp(2.2rem, 7vw, 3.8rem); }\n.hero p { max-width: 55ch; color: var(--muted); }\n` },
    {
      path: "main.js",
      content: `const root = document.documentElement;
root.dataset.theme = localStorage.getItem("theme") ?? "";

document.getElementById("theme").addEventListener("click", () => {
  const isDark = getComputedStyle(root).colorScheme === "dark" ||
    (!root.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = isDark ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
});

document.getElementById("year").textContent = new Date().getFullYear();
`,
    },
    { path: ".gitignore", content: GITIGNORE },
  ];
}

function reactVite(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const pkg = {
    name: slug,
    private: true,
    version: "0.1.0",
    type: "module",
    scripts: { dev: "vite", build: "tsc --noEmit && vite build", preview: "vite preview" },
    dependencies: { react: "^19.3.1", "react-dom": "^19.3.1" },
    devDependencies: {
      "@types/react": "^19.3.0", "@types/react-dom": "^19.0.0", "@vitejs/plugin-react": "^6.4.0", typescript: "^7.1.2", vite: "^8.4.4",
    },
  };
  const tsconfig = {
    compilerOptions: {
      target: "ES2023", lib: ["ES2023", "DOM", "DOM.Iterable"], module: "ESNext", moduleResolution: "bundler",
      jsx: "react-jsx", types: ["vite/client"], strict: true, noEmit: true, skipLibCheck: true,
    },
    include: ["src"],
  };
  return [
    { path: "package.json", content: `${JSON.stringify(pkg, null, 2)}\n` },
    { path: "tsconfig.json", content: `${JSON.stringify(tsconfig, null, 2)}\n` },
    { path: "vite.config.ts", content: `import react from "@vitejs/plugin-react";\nimport { defineConfig } from "vite";\n\nexport default defineConfig({ plugins: [react()] });\n` },
    {
      path: "index.html",
      content: `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${name}</title>
  <meta name="description" content="${t(`${name}: danh sách việc cần làm gọn nhẹ, tự lưu ngay trong trình duyệt của bạn.`, `${name}: a small to-do list that keeps your tasks in your own browser.`)}">
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/src/main.tsx"></script>
</body>
</html>
`,
    },
    {
      path: "src/main.tsx",
      content: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./App.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
    },
    {
      path: "src/App.tsx",
      content: `import { useEffect, useState, type FormEvent } from "react";

interface Task {
  id: string;
  text: string;
  done: boolean;
}

function readTasks(): Task[] {
  try {
    return JSON.parse(localStorage.getItem("tasks") ?? "[]");
  } catch {
    return [];
  }
}

export function App() {
  const [tasks, setTasks] = useState(readTasks);
  const [text, setText] = useState("");

  useEffect(() => localStorage.setItem("tasks", JSON.stringify(tasks)), [tasks]);

  function add(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setTasks([...tasks, { id: crypto.randomUUID(), text: text.trim(), done: false }]);
    setText("");
  }

  const toggle = (id: string) => setTasks(tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task)));

  return (
    <main className="app">
      <h1>${t("Việc hôm nay", "Today's tasks")}</h1>
      <form onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} aria-label="${t("Việc mới", "New task")}" placeholder="${t("Thêm một việc", "Add a task")}" />
        <button className="button">${t("Thêm", "Add")}</button>
      </form>
      {tasks.length === 0 && <p>${t("Chưa có việc nào.", "No tasks yet.")}</p>}
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            <label>
              <input type="checkbox" checked={task.done} onChange={() => toggle(task.id)} />
              <span className={task.done ? "done" : ""}>{task.text}</span>
            </label>
            <button className="quiet" onClick={() => setTasks(tasks.filter((other) => other.id !== task.id))}>
              ${t("Xóa", "Delete")}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
`,
    },
    {
      path: "src/App.css",
      content: `${BASE_CSS}
.app { max-width: 560px; margin: 0 auto; padding: 48px 20px; }
form { display: flex; gap: 8px; }
form input { flex: 1; min-width: 0; padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--soft); color: inherit; font: inherit; }
ul { padding: 0; list-style: none; }
li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--line); }
li span { margin-left: 8px; overflow-wrap: anywhere; }
.done { color: var(--muted); text-decoration: line-through; }
`,
    },
    { path: ".gitignore", content: GITIGNORE },
  ];
}

function onlineShop(name: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  const nav = `  <header class="wrap top">
    <strong><a href="index.html">${name}</a></strong>
    <a href="index.html#cart">${t("Giỏ hàng", "Cart")} <span id="count"></span></a>
    <a href="contact.html">${t("Liên hệ", "Contact")}</a>
  </header>`;
  const links = [
    ["pricing-payment.html", t("Giá và thanh toán", "Prices and payment")],
    ["shipping-returns.html", t("Giao hàng và đổi trả", "Shipping and returns")],
    ["privacy.html", t("Quyền riêng tư", "Privacy")],
    ["terms.html", t("Điều khoản", "Terms")],
    ["contact.html", t("Liên hệ và khiếu nại", "Contact and complaints")],
  ];
  const footer = `  <footer class="wrap">
    <p>${blank(t("Điền tên cửa hàng, địa chỉ và số đăng ký kinh doanh", "Shop name, address and business registration number"))}</p>
    <nav class="top">${links.map(([href, label]) => `<a href="${href}">${label}</a>`).join(" ")}</nav>
  </footer>`;
  const home = `${nav}
  <main class="wrap">
    <h1>${name}</h1>
    <p>${t("Các món dưới đây là hàng mẫu. Hãy thay bằng hàng của bạn trong tệp shop.js.", "The items below are samples. Replace them with your own in shop.js.")}</p>
    <div id="groups" role="group" aria-label="${t("Lọc theo nhóm", "Filter by group")}"></div>
    <div id="products" class="cards"></div>

    <section id="cart">
      <h2>${t("Giỏ hàng", "Cart")}</h2>
      <ul id="lines"></ul>
      <p><b>${t("Tổng cộng", "Total")}: <span id="total"></span></b></p>
      <form id="order" hidden>
        <label>${t("Họ tên", "Name")} <input name="name" autocomplete="name" required></label>
        <label>${t("Điện thoại", "Phone")} <input name="phone" type="tel" autocomplete="tel" required></label>
        <label>${t("Địa chỉ giao hàng", "Delivery address")} <textarea name="address" autocomplete="street-address" required></textarea></label>
        <label class="consent"><input name="consent" type="checkbox" required> <span>${t('Tôi đồng ý cho cửa hàng dùng thông tin trên để giao hàng, theo <a href="privacy.html">chính sách quyền riêng tư</a>.', 'I agree that the shop uses these details to deliver my order, as its <a href="privacy.html">privacy policy</a> says.')}</span></label>
        <button class="button">${t("Đặt hàng", "Place order")}</button>
      </form>
      <p id="message" role="status"></p>
    </section>
  </main>
${footer}`;

  const policy = (path: string, title: string, description: string, sections: readonly (readonly [string, string])[]): DeployFile => ({
    path,
    content: page({
      lang, title: `${title} - ${name}`, description, css: "shop.css",
      body: `${nav.replace(' <span id="count"></span>', "")}
  <main class="wrap policy">
    <h1>${title}</h1>
${sections.map(([heading, text]) => `    <h2>${heading}</h2>\n    <p>${blank(text)}</p>`).join("\n")}
  </main>
${footer}`,
    }),
  });

  const products = [
    ["tee", t("Áo thun mẫu", "Sample T-shirt"), t("Quần áo", "Clothing"), t("180000", "18"), "👕"],
    ["cap", t("Mũ mẫu", "Sample cap"), t("Quần áo", "Clothing"), t("120000", "12"), "🧢"],
    ["mug", t("Cốc sứ mẫu", "Sample mug"), t("Đồ dùng", "Home"), t("90000", "9"), "☕"],
    ["bag", t("Túi vải mẫu", "Sample tote bag"), t("Đồ dùng", "Home"), t("75000", "7.5"), "👜"],
  ];
  const script = `// ${t("Đổi đơn vị tiền và cách viết số ở hai dòng này.", "Change the currency and the number format in these two lines.")}
const CURRENCY = "${t("VND", "USD")}";
const LOCALE = "${t("vi-VN", "en-US")}";

const PRODUCTS = [
${products.map(([id, title, group, price, icon]) => `  { id: "${id}", name: "${title}", group: "${group}", price: ${price}, icon: "${icon}" },`).join("\n")}
];

const money = new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY });
const $ = (id) => document.getElementById(id);

function readCart() {
  try {
    return new Map(JSON.parse(localStorage.getItem("cart") ?? "[]"));
  } catch {
    return new Map();
  }
}
const cart = readCart();
let shownGroup = "";

function make(tag, text, props = {}) {
  return Object.assign(document.createElement(tag), { textContent: text, ...props });
}

function change(id, by) {
  const amount = (cart.get(id) ?? 0) + by;
  if (amount > 0) cart.set(id, amount);
  else cart.delete(id);
  localStorage.setItem("cart", JSON.stringify([...cart]));
  $("message").textContent = "";
  showCart();
}

function showProducts() {
  const groups = ["", ...new Set(PRODUCTS.map((p) => p.group))];
  $("groups").replaceChildren(...groups.map((group) => {
    const button = make("button", group || "${t("Tất cả", "All")}", { type: "button", className: "quiet" });
    button.setAttribute("aria-pressed", String(group === shownGroup));
    button.onclick = () => { shownGroup = group; showProducts(); };
    return button;
  }));
  $("products").replaceChildren(...PRODUCTS.filter((p) => !shownGroup || p.group === shownGroup).map((product) => {
    const card = make("article", "", { className: "card" });
    const picture = make("div", product.icon, { className: "picture" });
    picture.setAttribute("aria-hidden", "true");
    const add = make("button", "${t("Thêm vào giỏ", "Add to cart")}", { type: "button", className: "button" });
    add.onclick = () => change(product.id, 1);
    card.append(picture, make("h3", product.name), make("p", money.format(product.price)), add);
    return card;
  }));
}

function showCart() {
  const lines = PRODUCTS.filter((p) => cart.has(p.id));
  $("lines").replaceChildren(...lines.map((product) => {
    const line = make("li", "");
    const less = make("button", "-", { type: "button", className: "quiet", ariaLabel: "${t("Bớt", "Remove one")} " + product.name });
    const more = make("button", "+", { type: "button", className: "quiet", ariaLabel: "${t("Thêm", "Add one")} " + product.name });
    less.onclick = () => change(product.id, -1);
    more.onclick = () => change(product.id, 1);
    line.append(make("span", product.name), less, make("b", cart.get(product.id)), more, make("span", money.format(product.price * cart.get(product.id))));
    return line;
  }));
  $("total").textContent = money.format(lines.reduce((sum, p) => sum + p.price * cart.get(p.id), 0));
  const count = lines.reduce((sum, p) => sum + cart.get(p.id), 0);
  $("count").textContent = count ? "(" + count + ")" : "";
  $("order").hidden = count === 0;
}

$("order").addEventListener("submit", (event) => {
  event.preventDefault();
  // ${t("Đây là trang mẫu: đơn hàng chưa được gửi đi đâu. Hãy nhờ AI nối với nơi nhận đơn của bạn.", "This is a sample: the order is not sent anywhere yet. Ask the AI to connect it to the place where you take orders.")}
  $("message").textContent = "${t("Đây là cửa hàng mẫu nên đơn hàng chưa được gửi đi.", "This is a sample shop, so the order was not sent.")}";
});

showProducts();
showCart();
`;
  const css = `${BASE_CSS}
.picture { font-size: 56px; text-align: center; }
#groups { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
#lines { padding: 0; list-style: none; }
#lines li { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); }
#lines li span:first-child { flex: 1; }
#order { display: grid; gap: 14px; max-width: 480px; }
#order[hidden] { display: none; }
#order label:not(.consent) { display: grid; gap: 4px; }
#order input:not([type="checkbox"]), #order textarea { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: inherit; font: inherit; }
.consent { display: flex; align-items: baseline; gap: 8px; }
.policy { max-width: 720px; }
footer nav a { font-size: .95rem; }
`;
  return [
    {
      path: "index.html",
      content: page({
        lang, body: home, css: "shop.css", script: "shop.js", title: name,
        description: t(
          `${name}: xem sản phẩm, thêm vào giỏ hàng và đặt hàng ngay trên trang này.`,
          `${name}: look at the products, add them to your cart and order on this page.`,
        ),
      }),
    },
    { path: "shop.css", content: css },
    { path: "shop.js", content: script },
    policy("privacy.html", t("Chính sách quyền riêng tư", "Privacy policy"),
      t(`Dữ liệu cá nhân nào ${name} thu thập, dùng để làm gì và bạn có những quyền nào.`, `Which personal data ${name} collects, what it is used for and which rights you have.`), [
        [t("Dữ liệu chúng tôi thu thập", "Data we collect"), t("Liệt kê đúng những gì cửa hàng thu thập", "List exactly what your shop collects")],
        [t("Mục đích sử dụng", "What we use it for"), t("Dùng từng loại dữ liệu để làm gì, giữ trong bao lâu", "What each kind of data is for, and how long you keep it")],
        [t("Chia sẻ với bên khác", "Who else gets it"), t("Tên bên giao hàng, thanh toán và các bên nhận dữ liệu", "Name the delivery and payment companies and others that get data")],
        ["Cookie", t("Trang này lưu giỏ hàng trong trình duyệt. Ghi thêm cookie khác nếu có", "This site keeps the cart in the browser. Add other cookies if you use any")],
        [t("Quyền của bạn", "Your rights"), t("Cách khách xem, sửa, xóa dữ liệu và rút lại đồng ý", "How customers see, correct and delete their data, and withdraw consent")],
      ]),
    policy("terms.html", t("Điều khoản", "Terms"),
      t(`Điều kiện khi mua hàng và sử dụng website của ${name}, cùng trách nhiệm mỗi bên.`, `The conditions for buying from ${name} and using this website, and who is responsible for what.`), [
        [t("Đặt hàng", "Orders"), t("Khi nào đơn hàng được xác nhận", "When an order is confirmed")],
        [t("Trách nhiệm mỗi bên", "Responsibilities"), t("Trách nhiệm của cửa hàng và của khách", "What the shop and the customer are responsible for")],
        [t("Miễn trừ trách nhiệm", "Disclaimer"), t("Những trường hợp cửa hàng không chịu trách nhiệm", "Cases in which the shop is not liable")],
      ]),
    policy("shipping-returns.html", t("Giao hàng và đổi trả", "Shipping and returns"),
      t(`${name} giao hàng tới đâu, mất bao lâu, phí bao nhiêu và cách đổi trả, hoàn tiền.`, `Where ${name} delivers, how long it takes, what it costs, and how returns and refunds work.`), [
        [t("Giao hàng", "Shipping"), t("Nơi giao, thời gian và phí", "Places, times and costs")],
        [t("Đổi trả", "Returns"), t("Thời hạn, điều kiện và ai trả phí gửi lại", "Time limit, conditions, and who pays to send it back")],
        [t("Hoàn tiền", "Refunds"), t("Hoàn bằng cách nào và trong bao lâu", "How and how soon the money is paid back")],
      ]),
    policy("pricing-payment.html", t("Giá và thanh toán", "Prices and payment"),
      t(`Giá tại ${name} đã gồm những gì, các cách thanh toán và lúc nào bạn cần trả tiền.`, `What the prices at ${name} include, the ways to pay and when you have to pay.`), [
        [t("Giá", "Prices"), t("Giá đã gồm thuế và phí nào", "Which taxes and fees are included")],
        [t("Cách thanh toán", "Ways to pay"), t("Các cách thanh toán cửa hàng nhận", "The ways to pay that you accept")],
      ]),
    policy("contact.html", t("Liên hệ và khiếu nại", "Contact and complaints"),
      t(`Cách liên hệ với ${name}, gửi khiếu nại và thời gian bạn sẽ nhận được câu trả lời.`, `How to contact ${name}, how to make a complaint and when you will get an answer.`), [
        [t("Liên hệ", "Contact"), t("Điền email, điện thoại và địa chỉ", "Your email, phone number and address")],
        [t("Gửi khiếu nại", "Complaints"), t("Gửi tới đâu và được trả lời trong bao lâu", "Where to send them and when they are answered")],
      ]),
    { path: ".gitignore", content: GITIGNORE },
  ];
}

function fdeRagChatbot(name: string, lang: StarterLanguage): DeployFile[] {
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

function fdeAutomationHybrid(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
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

function fdeOpsPortal(name: string, lang: StarterLanguage): DeployFile[] {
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

const TEAM_SPACE_PASSCODE_HELPER_TS = `export function verifyTeamPasscode(request: Request, expected?: string): boolean {
  const cleanExpected = (expected ?? "").trim();
  if (!cleanExpected) return true;
  const provided = (request.headers.get("x-team-passcode") ?? "").trim();
  const enc = new TextEncoder();
  const a = enc.encode(cleanExpected);
  const b = enc.encode(provided);
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw: unknown = await request.json();
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    return raw as Record<string, unknown>;
  } catch {
    return null;
  }
}
`;

function buildTeamSpaceInfraFiles(
  slug: string,
  workerModuleFile: string,
  seedFile: string,
): DeployFile[] {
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
      DB: bindings.d1({ databaseName: ${JSON.stringify(`${slug}-db`)} }),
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

const ROOT_ASSETS = ["index.html", "styles.css", "app.js", ${JSON.stringify(seedFile)}] as const;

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
      content: `import spaceWorker, { type Env as SpaceEnv } from "../worker/${workerModuleFile}";

export interface Env extends SpaceEnv {
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return spaceWorker.fetch(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  },
};
`,
    },
  ];
}

function teamContentPlanner(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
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

function teamMoodBoard(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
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

function teamEventHub(name: string, slug: string, lang: StarterLanguage): DeployFile[] {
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

export function buildStarterFiles(id: StarterId, projectName: string, language: StarterLanguage): DeployFile[] {
  const name = escapeText(projectName.trim().slice(0, 60) || "My project");
  const slug = sanitizeProjectSlug(projectName);
  if (id === "react-vite") return reactVite(name, slug, language);
  if (id === "team-content-planner") return teamContentPlanner(name, slug, language);
  if (id === "team-mood-board") return teamMoodBoard(name, slug, language);
  if (id === "team-event-hub") return teamEventHub(name, slug, language);
  if (id === "fde-rag-chatbot") return fdeRagChatbot(name, language);
  if (id === "fde-automation-hybrid") return fdeAutomationHybrid(name, slug, language);
  if (id === "fde-ops-portal") return fdeOpsPortal(name, language);
  return id === "landing" ? landing(name, language) : onlineShop(name, language);
}
