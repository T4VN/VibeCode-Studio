import { sanitizeProjectSlug } from "./security.ts";
import { tr } from "./texts.ts";
import type { DeployFile } from "./types.ts";

/** Small projects that work at once, for someone who starts with an empty folder. */

export type StarterId = "landing" | "react-vite" | "online-shop";
export type StarterLanguage = "vi" | "en";

export interface Starter {
  readonly id: StarterId;
  readonly title: string;
  readonly hint: string;
  readonly folderName: string;
}

export const listStarters = (): readonly Starter[] => [
  { id: "landing", title: tr("Trang giới thiệu"), hint: tr("HTML, CSS và JS gọn nhẹ, có giao diện sáng và tối."), folderName: "my-website" },
  { id: "react-vite", title: tr("Web app React"), hint: tr("React, TypeScript và Vite. Cần cài thư viện."), folderName: "my-app" },
  { id: "online-shop", title: tr("Cửa hàng online"), hint: tr("Sản phẩm, giỏ hàng và khung các trang chính sách."), folderName: "my-shop" },
];

export const isStarterId = (value: unknown): value is StarterId =>
  value === "landing" || value === "react-vite" || value === "online-shop";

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

export function buildStarterFiles(id: StarterId, projectName: string, language: StarterLanguage): DeployFile[] {
  const name = escapeText(projectName.trim().slice(0, 60) || "My project");
  if (id === "react-vite") return reactVite(name, sanitizeProjectSlug(projectName), language);
  return id === "landing" ? landing(name, language) : onlineShop(name, language);
}
