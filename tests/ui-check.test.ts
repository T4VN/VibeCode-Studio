import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { findBrowser } from "../packages/vscode-extension/src/agents/browser.ts";
import {
  findSite,
  readLocalOrigins,
  serveStatic,
  startDevServer,
} from "../packages/vscode-extension/src/agents/site-server.ts";
import { formatUiCheck } from "../packages/vscode-extension/src/agents/team-report.ts";
import {
  classify,
  mergeFindings,
  runUiCheck,
  type PageRecord,
} from "../packages/vscode-extension/src/agents/ui-check.ts";

function site(t: TestContext, files: Record<string, string>): string {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-ui-test-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const dir = path.join(base, "site");
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

/** Sends the path as it is. fetch() would tidy up "..". */
const request = (origin: string, rawPath: string, headers: http.OutgoingHttpHeaders = {}): Promise<number> =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(origin);
    http
      .get({ hostname, port, path: rawPath, headers }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
      .on("error", reject);
  });

const record = (extra: Partial<PageRecord> = {}): PageRecord => ({
  page: "/", viewport: "mobile", loaded: true, leftTo: null, status: 200, exceptions: [], consoleErrors: [],
  failedRequests: [], blocked: [], measured: { blank: false, width: 375, hasViewportTag: true }, ...extra,
});
const levels = (extra: Partial<PageRecord>): string[] => classify(record(extra)).map((f) => f.level);

test("UI Check: what must be fixed and what is only a note", () => {
  const measured = { blank: false, width: 375, hasViewportTag: true };
  assert.deepEqual(levels({}), []);
  assert.deepEqual(levels({ status: 500 }), ["must-fix"]);
  assert.deepEqual(levels({ page: "/guess", status: 404 }), ["note"]);
  assert.deepEqual(levels({ exceptions: ["ReferenceError: x"] }), ["must-fix"]);
  assert.deepEqual(levels({ measured: { ...measured, blank: true } }), ["must-fix"]);
  assert.deepEqual(levels({ failedRequests: [{ url: "/app.js", type: "Script", reason: "mã 404" }] }), ["must-fix"]);
  assert.deepEqual(levels({ failedRequests: [{ url: "/a.png", type: "Image", reason: "mã 404" }] }), ["note"]);
  assert.deepEqual(levels({ failedRequests: [{ url: "/favicon.ico", type: "Other", reason: "mã 404" }] }), []);
  assert.deepEqual(levels({ consoleErrors: ["oops"] }), ["note"]);
  assert.deepEqual(levels({ measured: { ...measured, width: 900 } }), ["note"]);
  assert.deepEqual(levels({ viewport: "desktop", measured: { ...measured, width: 1900 } }), []);
  assert.match(classify(record({ measured: { ...measured, hasViewportTag: false } }))[0].message, /viewport/);
  assert.match(classify(record({ leftTo: "https://login.example.com/x" }))[0].message, /login\.example\.com/);
});

test("UI Check: errors on a page whose library was blocked are not called its fault", () => {
  const exceptions = ["ReferenceError: $ is not defined"];
  const script = classify(record({ exceptions, blocked: [{ url: "https://cdn.example.com/jquery.js", type: "Script" }] }));
  assert.deepEqual(script.map((f) => f.level), ["note", "note"]);
  assert.match(script[0].message, /chặn tài nguyên từ Internet/);
  assert.match(script[1].message, /cdn\.example\.com/);
  const css = classify(record({ exceptions, blocked: [{ url: "https://cdn.example.com/a.css", type: "Stylesheet" }] }));
  assert.deepEqual(css, script);
  const font = classify(record({ exceptions, blocked: [{ url: "https://fonts.example.com/a.woff2", type: "Font" }] }));
  assert.deepEqual(font.map((f) => f.level), ["must-fix", "note"]);
});

test("UI Check: the same problem in both sizes is one line, and page text cannot add formatting", () => {
  const merged = mergeFindings([
    { level: "note", page: "/", viewport: "mobile", message: "n" },
    { level: "must-fix", page: "/", viewport: "mobile", message: "x" },
    { level: "must-fix", page: "/", viewport: "desktop", message: "x" },
  ]);
  assert.deepEqual(merged.map((f) => [f.level, f.viewport]), [["must-fix", "both"], ["note", "mobile"]]);
  const text = formatUiCheck({
    status: "problems", browser: "Edge", pages: ["/"], skipped: ["/b"],
    findings: [{ level: "must-fix", page: "/", viewport: "both", message: "**x** `y` [z](http://e.vil)" }],
  });
  assert.match(text, /1 lỗi cần sửa/);
  assert.match(text, /Chưa kiểm tra được: `\/b`/);
  assert.doesNotMatch(text, /\*\*x\*\*|\]\(http/);
  assert.match(formatUiCheck({ status: "not-run", reason: "Lý do.", pages: [], skipped: [], findings: [] }), /chưa kiểm tra\. Lý do\./);
});

test("UI Check: finds how to open the site", (t) => {
  const dev = JSON.stringify({ scripts: { dev: "vite" } });
  assert.deepEqual(findSite(site(t, { "package.json": dev, "index.html": "" })), { kind: "dev", command: "npm run dev" });
  assert.deepEqual(findSite(site(t, { "package.json": dev, "pnpm-lock.yaml": "" })), { kind: "dev", command: "pnpm run dev" });
  assert.deepEqual(findSite(site(t, { "package.json": "{}", "index.html": "" })), { kind: "static" });
  assert.equal(findSite(site(t, { "main.py": "" })), null);
  assert.deepEqual(findSite(site(t, { "cloudflare.config.ts": "", "index.html": "" })), { kind: "dev", command: "cf dev" });
  assert.deepEqual(findSite(site(t, { "src/public/index.html": "" })), { kind: "static", dir: "src/public" });
  assert.deepEqual(findSite(site(t, { "public/index.html": "" })), { kind: "static", dir: "public" });
  assert.deepEqual(findSite(site(t, { src: "a file", "public/index.html": "" })), { kind: "static", dir: "public" });
  assert.equal(findSite(site(t, { "public/index.html": "", "package.json": "{}" })), null, "raw material for a build");
  const linked = site(t, { "main.py": "", "../elsewhere/index.html": "" });
  fs.symlinkSync(path.join(linked, "..", "elsewhere"), path.join(linked, "public"), "junction");
  assert.equal(findSite(linked), null, "never through a link");
});

test("UI Check: only addresses the dev server prints are used", () => {
  const vite = "\u001b[32m➜\u001b[39m  Local:   \u001b[36mhttp://localhost:\u001b[1m5174\u001b[22m/\u001b[39m\n  Network: http://192.168.1.5:5174/";
  assert.deepEqual(readLocalOrigins(vite), ["http://localhost:5174"]);
  assert.deepEqual(readLocalOrigins("listening on http://0.0.0.0:3000"), ["http://127.0.0.1:3000"]);
  assert.deepEqual(readLocalOrigins("http://localhost:3000 is already in use"), []);
  assert.deepEqual(readLocalOrigins("docs: https://vite.dev"), []);
});

test("UI Check: the static server refuses secrets, links and paths outside", async (t) => {
  const dir = site(t, {
    "index.html": "<h1>Hi</h1>", "sub/index.html": "sub", ".env": "KEY=1", "certs/a.pem": "x", "../outside.txt": "out",
  });
  fs.symlinkSync(path.dirname(dir), path.join(dir, "link"), "junction");
  const server = await serveStatic(dir);
  try {
    const statuses: Record<string, number> = {};
    for (const p of ["/", "/sub/", "/sub", "/.env", "/certs/a.pem", "/../outside.txt", "/%2e%2e/outside.txt", "/..%5coutside.txt", "/link/outside.txt", "/index.html%3a%3a$DATA", "/%zz"]) {
      statuses[p] = await request(server.origin, p);
    }
    assert.deepEqual(statuses, {
      "/": 200, "/sub/": 200, "/sub": 301, "/.env": 404, "/certs/a.pem": 404, "/../outside.txt": 404,
      "/%2e%2e/outside.txt": 404, "/..%5coutside.txt": 404, "/link/outside.txt": 404, "/index.html%3a%3a$DATA": 404, "/%zz": 404,
    });
    assert.equal(await request(server.origin, "/", { host: "evil.example.com" }), 403);
  } finally {
    await server.close();
  }
});

const devServer = (body: string): Record<string, string> => ({
  "server.mjs": body,
  "package.json": JSON.stringify({ scripts: { dev: "node server.mjs" } }),
});
const start = (dir: string, startMs = 20_000) =>
  startDevServer({ command: "node server.mjs", dir, signal: new AbortController().signal, startMs, maxMs: 30_000 });

test("UI Check: a dev server is found by its output on stderr and really stopped afterwards", async (t) => {
  const dir = site(t, devServer(`
    import http from "node:http";
    const s = http.createServer((q, r) => r.end(process.env.BROWSER));
    s.listen(0, "127.0.0.1", () => process.stderr.write("ready http://127.0.0.1:" + s.address().port + "/\\n"));
  `));
  const server = await start(dir);
  assert.equal(await (await fetch(server.origin)).text(), "none");
  await server.close();
  await assert.rejects(fetch(server.origin));
});

test("UI Check: a dev server that stops early or never starts gives a reason", async (t) => {
  await assert.rejects(start(site(t, devServer(`console.log("Missing API_URL"); process.exit(1);`))), /đã dừng trước khi mở được web\. Missing API_URL/);
  await assert.rejects(start(site(t, devServer(`setInterval(() => {}, 1000);`)), 1_500), /chưa mở được/);
});

const hasBrowser = findBrowser() !== null;
const open = (dir: string, pages: string[] = [], extra = {}) =>
  runUiCheck({
    dir, pages, site: findSite(dir) ?? { kind: "static" }, signal: new AbortController().signal,
    onProgress: () => {}, limits: { settleMs: 500 }, ...extra,
  });

// Windows cannot start a script as if it were a browser.
test("UI Check: stopping works while the browser is still starting", { skip: process.platform === "win32" && "needs a shell script" }, async (t) => {
  const dir = site(t, { "index.html": "<h1>x</h1>", "slow-browser": "#!/bin/sh\nsleep 30\n" });
  const browserPath = path.join(dir, "slow-browser");
  fs.chmodSync(browserPath, 0o755);
  const before = Date.now();
  const report = await open(dir, [], { browserPath, signal: AbortSignal.timeout(500) });
  assert.deepEqual([report.status, report.reason], ["not-run", "Bạn đã dừng."]);
  assert.ok(Date.now() - before < 5_000);
});

test("UI Check in a real browser: finds each kind of problem", { skip: !hasBrowser && "no Edge or Chrome here" }, async (t) => {
  const viewport = '<meta name="viewport" content="width=device-width">';
  const dir = site(t, {
    "index.html": `${viewport}<script>const items = 5; for (const i of items) {}</script>`,
    "good.html": `${viewport}<h1>Fine</h1>`,
    "bad.html": `<p>Text</p><script src="/missing.js"></script><img src="/no.png"><script>console.error("oops")</script>`,
    "wide.html": `${viewport}<div style="width:900px">wide</div>`,
    "cdn.html": `${viewport}<p>x</p><script src="https://cdn.example.com/lib.js"></script><script>Lib.start()</script>`,
    "away.html": `<script>location.href = "https://example.com/login"</script>`,
  });
  const report = await open(dir, ["/good.html", "/bad.html", "/wide.html", "/cdn.html", "/away.html", "/none.html"]);
  assert.equal(report.status, "problems", report.reason);
  const on = (page: string) => report.findings.filter((f) => f.page === page).map((f) => `${f.level} ${f.message}`).join("\n");
  assert.match(on("/"), /must-fix Lỗi JavaScript: TypeError: .*not iterable/);
  assert.match(on("/"), /must-fix Trang trắng/);
  assert.equal(on("/good.html"), "");
  assert.match(on("/bad.html"), /must-fix Không tải được tệp JavaScript \/missing\.js/);
  assert.match(on("/bad.html"), /note Không tải được ảnh \/no\.png/);
  assert.match(on("/bad.html"), /note console\.error: oops/);
  assert.match(on("/bad.html"), /note Thiếu thẻ viewport/);
  assert.match(on("/wide.html"), /note Nội dung rộng 9\d\dpx/);
  assert.doesNotMatch(on("/cdn.html"), /must-fix/);
  assert.match(on("/cdn.html"), /cdn\.example\.com/);
  assert.match(on("/away.html"), /note Trang chuyển sang example\.com/);
  assert.match(on("/none.html"), /note Trang trả về mã lỗi 404/);
});

test("UI Check in a real browser: a page that never ends, a stop and a missing browser are 'not run'", { skip: !hasBrowser && "no Edge or Chrome here" }, async (t) => {
  const stuck = site(t, { "index.html": "<script>for (;;) {}</script>" });
  const frozen = await open(stuck, [], { limits: { settleMs: 100, pageMs: 2_000 } });
  assert.deepEqual([frozen.status, frozen.reason], ["not-run", "Trang đầu không tải xong."]);
  const fine = site(t, { "index.html": "<h1>x</h1>" });
  assert.equal((await open(fine, [], { signal: AbortSignal.abort() })).reason, "Bạn đã dừng.");
  assert.match((await open(fine, [], { browserPath: path.join(fine, "nope.exe") })).reason ?? "", /browserPath/);
});
