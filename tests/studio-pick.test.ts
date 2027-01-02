import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import test, { type TestContext } from "node:test";
import { Browser, findBrowser } from "../packages/vscode-extension/src/agents/browser.ts";
import { pickerScript, readPicked, suggestionsFor } from "../packages/vscode-extension/src/studio/element-picker.ts";
import { startPreviewProxy } from "../packages/vscode-extension/src/studio/preview-proxy.ts";
import { buildStudioHtml, studioFacts, studioParts } from "../packages/vscode-extension/src/studio/ui/shell.ts";

const TAG = '<script src="/.vibecode-pick.js"></script>';

async function listen(t: TestContext, handler: http.RequestListener): Promise<{ origin: string; server: http.Server }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => (server.close(), server.closeAllConnections()));
  return { origin: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`, server };
}

const ask = (url: string, options: http.RequestOptions = {}, body = ""): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> =>
  new Promise((resolve, reject) => {
    const request = http.request(url, { ...options, headers: { "sec-fetch-dest": "iframe", ...(options.headers as object) } }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (part) => parts.push(part)).on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text: Buffer.concat(parts).toString() }));
    });
    request.on("error", reject);
    request.end(body);
  });

test("The door of the preview: pages get the script, the rest goes through as it is", async (t) => {
  const seen: http.IncomingHttpHeaders[] = [];
  let own = "";
  const site = await listen(t, (req, res) => {
    seen.push(req.headers);
    const html = (text: string, more: object = {}) => res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...more }).end(text);
    if (req.url === "/go") return void res.writeHead(302, { Location: `${own}/next?a=1#b` }).end();
    if (req.url === "/away") return void res.writeHead(302, { Location: `${own}0/next` }).end();
    if (req.url === "/header") return void html("<!doctype html><header>Xin chào</header>", { "Content-Length": Buffer.byteLength("<!doctype html><header>Xin chào</header>") });
    if (req.url === "/data") return void res.writeHead(200, { "Content-Type": "application/json", ETag: "x" }).end("{}");
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => html(`<!doctype html><html><HEAD class="a"><title>Đây</title></head>${req.method} ${body}`, { ETag: "x", "Set-Cookie": ["a=1", "b=2"] }));
  });
  own = site.origin;
  const door = await startPreviewProxy(site.origin, "SCRIPT");
  t.after(() => door.close());

  const page = await ask(`${door.origin}/`, { headers: { "accept-encoding": "gzip", origin: door.origin, referer: `${door.origin}/x` } });
  assert.match(page.text, new RegExp(`<HEAD class="a">${TAG}<title>Đây</title>`));
  assert.equal(page.headers.etag, undefined);
  assert.deepEqual(page.headers["set-cookie"], ["a=1", "b=2"]);
  assert.deepEqual([seen[0].host, seen[0].origin, seen[0].referer, seen[0]["accept-encoding"]], [new URL(own).host, own, `${own}/x`, undefined]);
  assert.match((await ask(`${door.origin}/`, { method: "POST" }, "gửi=đi")).text, new RegExp(`${TAG}.*POST gửi=đi`), "also after a form");
  assert.equal((await ask(`${door.origin}/header`)).text, `<!doctype html><header>Xin chào</header>${TAG}`);
  assert.doesNotMatch((await ask(`${door.origin}/`, { headers: { "sec-fetch-dest": "empty" } })).text, /pick\.js/, "a part that a script asks for");
  const data = await ask(`${door.origin}/data`);
  assert.deepEqual([data.text, data.headers.etag], ["{}", "x"]);
  assert.equal((await ask(`${door.origin}/.vibecode-pick.js`)).text, "SCRIPT");
  assert.equal((await ask(`${door.origin}/go`)).headers.location, `${door.origin}/next?a=1#b`);
  assert.equal((await ask(`${door.origin}/away`)).headers.location, `${own}0/next`, "another port is another site");

  // Another page must not look like the page of the site, and a name that points here is not enough.
  await ask(`${door.origin}/`, { headers: { origin: "https://evil.test", referer: "https://evil.test/" } });
  assert.deepEqual([seen.at(-1)!.origin, seen.at(-1)!.referer], ["https://evil.test", "https://evil.test/"]);
  const before = seen.length;
  assert.equal((await ask(`${door.origin}/`, { headers: { host: "evil.test" } })).status, 403);
  assert.equal(seen.length, before);
});

test("The door of the preview: news, sockets and pages in parts arrive at once, and a site that is gone is said", async (t) => {
  let more: () => void = () => {};
  let closed = 0;
  const site = await listen(t, (req, res) => {
    if (req.url === "/news") {
      res.writeHead(200, { "Content-Type": "text/event-stream" }).write("data: 1\n\n");
      return void res.on("close", () => closed++);
    }
    res.writeHead(200, { "Content-Type": "text/html" }).write("<html><head><title>a</title></head>first");
    more = () => res.end("last");
  });
  site.server.on("upgrade", (req, socket) => {
    if (req.headers.origin !== site.origin) return void socket.end("HTTP/1.1 403 No\r\n\r\n");
    const accept = crypto.createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("data", (data: Buffer) => socket.write(Buffer.concat([Buffer.from([0x81, data.length - 6]), Buffer.from(data.subarray(6).map((b, i) => b ^ data[2 + (i % 4)]))])));
    socket.on("error", () => {});
  });
  const door = await startPreviewProxy(site.origin, "");
  const first = await new Promise<string>((resolve) => http.get(`${door.origin}/`, { headers: { "sec-fetch-dest": "iframe" } }, (res) => res.once("data", (d) => (resolve(String(d)), res.on("data", () => {})))));
  assert.match(first, /first$/);
  more();
  await new Promise<void>((resolve) => http.get(`${door.origin}/news`, (res) => res.once("data", () => (res.destroy(), resolve()))));
  for (let i = 0; i < 100 && !closed; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(closed, 1, "nobody reads the news any more");

  const socket = new WebSocket(door.origin.replace("http", "ws"), { headers: { origin: door.origin } } as never);
  const answer = new Promise((resolve, reject) => ((socket.onmessage = (e) => resolve(e.data)), (socket.onerror = () => reject(new Error("socket")))));
  socket.onopen = () => socket.send("hi");
  assert.equal(await answer, "hi");
  const ended = new Promise((resolve) => (socket.onclose = resolve));
  const evil = new WebSocket(door.origin.replace("http", "ws"), { headers: { origin: "https://evil.test" } } as never);
  await new Promise((resolve) => (evil.onerror = resolve));

  site.server.close();
  site.server.closeAllConnections();
  assert.equal((await ask(`${door.origin}/`)).status, 502);
  await door.close();
  await ended;
});

test("What the page says about a place is hidden, cut and only text", () => {
  const key = `ghp_${"a1B2c3D4e5".repeat(4)}`;
  const from = { tag: "BUTTON".toLowerCase(), role: "", kind: "", name: "", text: `Đặt\n hàng ${"x".repeat(500)}`, plain: true, html: `<button data-token="abc123" title="${key}">${"y".repeat(5000)}</button>`, path: "main > button", page: "/a" };
  const place = readPicked(from) as Extract<ReturnType<typeof readPicked>, { kind: "element" }>;
  assert.match(place.name, /^nút "Đặt hàng x+\.\.\."$/);
  assert.match(place.content, /Page: \/a\nElement: <button>\nCSS path: main > button\nText: Đặt hàng/);
  assert.doesNotMatch(place.content, /abc123|ghp_a1B2/);
  assert.ok(place.content.length < 2_700);
  const look = (more: object) => (readPicked({ ...from, text: "Chữ", ...more }) as typeof place).look;
  assert.deepEqual([look({}), look({ tag: "h1" }), look({ tag: "div" }), look({ tag: "div", plain: false }), look({ tag: "input", kind: "submit" }), look({ tag: "input" }), look({ tag: "img", text: "" }), look({ tag: "body" })], ["button", "text", "text", "block", "button", "block", "block", "page"]);
  for (const bad of [null, "x", {}, { tag: 1 }, { tag: "<b>" }]) assert.equal(readPicked(bad), null);
  assert.deepEqual(["text", "button", "block", "page"].map((l) => suggestionsFor(l as never).length), [2, 2, 1, 0]);
});

const SITE = `<!doctype html><html><head><meta charset="utf-8"><title>T</title><style>*{margin:0;box-sizing:border-box}body>*{position:absolute;left:0;width:200px;height:40px}</style>
<script>addEventListener("message",(e)=>console.log("page saw a message"))</script></head><body>
<h1 style="top:0">Quán Mộc</h1><button style="top:40px" onclick="document.title='clicked'"><b>Đặt hàng</b></button><button disabled style="top:80px">Khóa</button>
<section id="s" style="top:120px;padding-right:40px;overflow:hidden"><input value="bi-mat-1" placeholder="Email"><textarea>bi-mat-2</textarea></section><a href="/two" style="top:200px">Trang hai</a></body></html>`;

test("Pointing at the page: mouse and keys choose a place, the page notices nothing, and nobody else can ask", { skip: findBrowser() ? false : "needs Edge, Chrome or Chromium" }, async (t) => {
  const site = await listen(t, (req, res) => res.writeHead(200, { "Content-Type": "text/html", ...(req.url!.startsWith("/strict") ? { "Content-Security-Policy": "script-src 'none'" } : {}) }).end(SITE));
  const view = {
    screen: "build", projectName: "Moc", hasFolder: true, notice: null, aiReady: true, auto: null, target: null,
    chat: { rows: [], busy: false, steps: [], streamHtml: "", queued: [], asks: null, unsent: null, undoIndex: null, hint: "H" },
    preview: { state: "running", origin: site.origin, frame: "", detail: "" }, code: { open: false, files: [], file: "", text: null },
  };
  let html = "";
  const studio = await listen(t, (_req, res) => res.writeHead(200, { "Content-Type": "text/html" }).end(html));
  const door = await startPreviewProxy(site.origin, pickerScript(studio.origin));
  t.after(() => door.close());
  view.preview.frame = door.origin;
  html = (buildStudioHtml(view as never, "vi") as string).replace(/<script nonce="([^"]+)">/, (tag, nonce) => `<script nonce="${nonce}">window.posted=[];window.acquireVsCodeApi=()=>({postMessage:(m)=>posted.push(m)})</script>${tag}`);

  const browser = await Browser.launch(findBrowser()!, new AbortController().signal);
  t.after(() => browser.close());
  const logs: string[] = [];
  const tab = await browser.openTab((method, params) => void (method === "Runtime.consoleAPICalled" && logs.push(JSON.stringify(params.args))));
  await tab.send("Runtime.enable");
  await tab.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
  const js = async <T>(expression: string): Promise<T> => ((await tab.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result as { value: T }).value;
  const until = async (expression: string): Promise<void> => {
    for (let i = 0; i < 150; i++) {
      if (await js(expression)) return;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.fail(`never ${expression} ${await js("JSON.stringify(posted)")}`);
  };
  const open = async (): Promise<void> => {
    await tab.send("Page.navigate", { url: studio.origin });
    await until("document.readyState==='complete' && window.posted?.some(m=>m.type==='ready')");
  };
  await open();
  const corner = await js<{ x: number; y: number }>("(()=>{const r=document.getElementById('site').getBoundingClientRect();return {x:r.x,y:r.y}})()");
  const click = async (y: number, x = 20): Promise<void> => {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await tab.send("Input.dispatchMouseEvent", { type, x: corner.x + x, y: corner.y + y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
  };
  const key = async (name: string): Promise<void> => {
    for (const type of ["rawKeyDown", "keyUp"]) await tab.send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: { Tab: 9, Enter: 13, Escape: 27 }[name] });
  };
  const pressed = "document.getElementById('pick').getAttribute('aria-pressed')==='true'";
  const choose = async (act: () => Promise<void>): Promise<Record<string, string>> => {
    await js("posted.length=0;document.getElementById('pick').click()");
    await until(`${pressed} && !document.getElementById('pick-hint').hidden`);
    await new Promise((r) => setTimeout(r, 150));
    await act();
    await until("posted.some(m=>m.type==='picked')");
    assert.equal(await js(pressed), false);
    assert.equal(await js("document.activeElement.id"), "msg");
    return js("posted.find(m=>m.type==='picked').element");
  };

  const button = await choose(() => click(60, 40));
  assert.deepEqual([button.tag, button.text, button.path, button.page], ["button", "Đặt hàng", "body > button:nth-of-type(1)", "/"]);
  assert.equal((await choose(() => click(100))).text, "Khóa", "one that is switched off");
  const block = await choose(() => click(140, 185));
  assert.equal(block.path, "#s");
  assert.doesNotMatch(JSON.stringify(block), /bi-mat/);
  assert.equal((await choose(async () => (await key("Tab"), await key("Tab"), await key("Enter")))).tag, "button");
  assert.equal((await choose(() => click(210))).tag, "a", "and the link is not followed");
  assert.deepEqual(logs, [], "the page sees no messages of Studio");

  // Escape leaves, here and in the page.
  for (const focus of ["document.getElementById('site').focus()", "document.getElementById('msg').focus()"]) {
    await js("posted.length=0;document.getElementById('pick').click()");
    await new Promise((r) => setTimeout(r, 200));
    await js(focus);
    await key("Escape");
    await until(`!(${pressed})`);
  }
  await click(60, 40);
  assert.equal(await js("posted.length"), 0, "a click is a click again");

  // A suggestion is only written down, and what the user wrote stays.
  const target = { id: "1", name: 'nút "<b>x</b>"', suggestions: [{ label: "To hơn", text: "Làm to hơn" }, { label: "Đổi màu", text: "Đổi màu thành " }] };
  const draw = (v: object): Promise<unknown> => js(`postMessage(${JSON.stringify({ type: "parts", parts: studioParts(v as never), facts: studioFacts(v as never) })}, origin)`);
  await draw({ ...view, target });
  await until("document.querySelectorAll('[data-suggest]').length===2");
  await js("document.querySelectorAll('[data-suggest]')[0].click();document.querySelectorAll('[data-suggest]')[1].click()");
  assert.equal(await js("document.getElementById('msg').value"), "Đổi màu thành ");
  await js("document.getElementById('msg').value='Chữ đậm';document.querySelectorAll('[data-suggest]')[0].click()");
  assert.equal(await js("document.getElementById('msg').value"), "Chữ đậm Làm to hơn");
  assert.equal(await js("posted.length"), 0, "nothing was sent");

  // What was typed a moment ago is there before the button does its work.
  const live = { provider: "cloudflare", secrets: null, rules: null, step: "config", changed: 0, siteName: "moc", busy: "", outcome: null, online: null };
  const unsure = { check: { state: "idle", stale: false, progress: "", reason: "", pages: [], findings: [] }, tests: { items: [], overall: "idle" }, live };
  await draw({ ...view, ...unsure, screen: "live" });
  await until("document.getElementById('site-name')");
  await js("posted.length=0;document.getElementById('site-name').select()");
  await tab.send("Input.insertText", { text: "quan-moc" });
  await key("Enter");
  await until("posted.some(m=>m.type==='deployConfig')");
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(await js("posted.map(m=>[m.type,m.value??''].join())"), ["typed,quan-moc", "deployConfig,"]);
  await draw(view);
  await js("posted.length=0");

  // Messages that are not from the page of the project, or that nobody waits for, are thrown away.
  await js("postMessage({vb:1,code:'',type:'picked',element:{tag:'b'}},origin)");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(await js("posted.length"), 0);

  // A page that forbids scripts stays as it is, and the user is told.
  await draw({ ...view, preview: { ...view.preview, frame: `${door.origin}/strict?` } });
  await new Promise((r) => setTimeout(r, 300));
  await js("document.getElementById('pick').click()");
  await until("posted.some(m=>m.type==='cannotPick')");

  // Another site that shows the page gets no answer.
  const other = await listen(t, (_req, res) => res.writeHead(200, { "Content-Type": "text/html" }).end(`<iframe src="${door.origin}/" onload="this.contentWindow.postMessage({vb:1,code:'x',type:'pick'},'*');setTimeout(()=>document.title='asked',400)"></iframe><script>window.got=0;onmessage=()=>got++</script>`));
  await tab.send("Page.navigate", { url: other.origin });
  await until("document.title==='asked'");
  assert.equal(await js("got"), 0);
});
