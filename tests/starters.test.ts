import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { buildStarterFiles, listStarters, scanFilesForLeakedSecrets } from "@vibecode/deployers";
import { checkSite, runLocalStrixSastScan } from "@vibecode/studio-ui";

const uri = (fsPath: string) => ({ scheme: "file", fsPath, path: fsPath.replaceAll("\\", "/"), toString: () => fsPath });
const state = {
  root: "", trusted: true, picked: "", typed: undefined as string | undefined, answer: undefined as string | undefined,
  commands: [] as unknown[][], asked: [] as string[], config: new Map<string, unknown>(),
};
const mock: Record<string, unknown> = {
  Uri: { file: uri, joinPath: (base: { fsPath: string }, ...parts: string[]) => uri(path.join(base.fsPath, ...parts)) },
  Range: class {},
  EventEmitter: class {},
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  WorkspaceEdit: class {
    ops: (() => void)[] = [];
    createFile() {}
    replace(at: { fsPath: string }, _range: unknown, text: string) {
      this.ops.push(() => (fs.mkdirSync(path.dirname(at.fsPath), { recursive: true }), fs.writeFileSync(at.fsPath, text)));
    }
  },
  env: { language: "vi" },
  extensions: { getExtension: () => undefined },
  commands: { executeCommand: async (...args: unknown[]) => void state.commands.push(args) },
  window: {
    showOpenDialog: async () => (state.picked ? [uri(state.picked)] : undefined),
    showInputBox: async () => state.typed,
    showWarningMessage: async (text: string) => (state.asked.push(text), state.answer),
    showInformationMessage: async (text: string, ...buttons: string[]) => (state.asked.push([text, ...buttons].join("|")), state.answer),
  },
  workspace: {
    get isTrusted() { return state.trusted; },
    get workspaceFolders() { return state.root ? [{ name: path.basename(state.root), uri: uri(state.root) }] : undefined; },
    getConfiguration: () => ({ get: (key: string) => state.config.get(key), update: async (key: string, v: unknown) => void state.config.set(key, v) }),
    fs: {
      createDirectory: async (at: { fsPath: string }) => void fs.mkdirSync(at.fsPath, { recursive: true }),
      stat: async (at: { fsPath: string }) => fs.statSync(at.fsPath),
      readFile: async (at: { fsPath: string }) => fs.readFileSync(at.fsPath),
      writeFile: async (at: { fsPath: string }, data: Uint8Array) => (fs.mkdirSync(path.dirname(at.fsPath), { recursive: true }), fs.writeFileSync(at.fsPath, data)),
    },
    applyEdit: async (edit: { ops: (() => void)[] }) => (edit.ops.forEach((op) => op()), true),
    openTextDocument: async () => {
      throw new Error("new");
    },
    textDocuments: [],
  },
};
Object.assign(globalThis, { startersMock: mock });
registerHooks({
  resolve: (name, context, next) =>
    name === "vscode"
      ? { url: `data:text/javascript,${encodeURIComponent(Object.keys(mock).map((k) => `export const ${k} = globalThis.startersMock.${k};`).join("\n"))}`, shortCircuit: true }
      : next(name, context),
});
const SRC = "../packages/vscode-extension/src";
const { isEmptyFolder, ProjectStarters } = await import(`${SRC}/project-starters.ts`);
const { checkMachine, nodeState } = await import(`${SRC}/machine-check.ts`);
const { locateNodeBinary } = await import(`${SRC}/automation/n8n-runtime.ts`);
const { parseN8nWorkflowGraph } = await import(`${SRC}/automation/n8n-preview-graph.ts`);
const { resolveSafeN8nWorkspaceFile } = await import(`${SRC}/automation/n8n-preview.ts`);
const { isShortRequest } = await import(`${SRC}/clarify.ts`);

const VIETNAMESE = /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵ]/i;

test("Starters: every template is complete in both languages, and invents nothing about the owner", () => {
  for (const { id } of listStarters()) {
    for (const lang of ["vi", "en"] as const) {
      const files = buildStarterFiles(id, 'My "<b>" Shop', lang);
      const all = files.map((f) => f.content).join("\n");
      assert.deepEqual(scanFilesForLeakedSecrets(files), []);
      assert.doesNotMatch(all, /<b>"? Shop|wrangler|https?:\/\//, `${id} ${lang}`);
      if (lang === "en") assert.doesNotMatch(all, VIETNAMESE, id);
      for (const f of files.filter((f) => f.path.endsWith(".html"))) assert.ok(f.content.includes(`<html lang="${lang}">`), f.path);
      for (const f of files.filter((f) => f.path.endsWith(".js"))) assert.doesNotThrow(() => new vm.Script(f.content), f.path);
      const names = new Set(files.map((f) => f.path));
      for (const [, link] of all.matchAll(/(?:href|src)="([\w./-]+)"/g)) assert.ok(names.has(link.replace(/^\//, "")), `${id}: ${link}`);
      if (id !== "react-vite") assert.match(all, /<mark>\[/);
      assert.deepEqual(runLocalStrixSastScan(files).findings, [], `Strix SAST clean for ${id} (${lang})`);
      for (const wf of files.filter((f) => f.path.endsWith(".n8n.json"))) {
        const parsed = parseN8nWorkflowGraph(wf.content);
        assert.equal(parsed.ok, true, `${id} ${wf.path}`);
      }
    }
  }
  const shop = buildStarterFiles("online-shop", "Shop", "en");
  const problems = checkSite(shop, "ecommerce").findings.filter((f) => f.level === "problem").map((f) => f.message);
  assert.equal(problems.length, 2, "only robots.txt and sitemap.xml, which need the address of the site");
  const code = (lang: "vi" | "en") => buildStarterFiles("online-shop", "Shop", lang).find((f) => f.path === "shop.js")!.content;
  assert.match(code("vi"), /CURRENCY = "VND"/);
  assert.match(code("en"), /CURRENCY = "USD"/);
  assert.doesNotMatch(shop[0].content, /\bchecked\b/);
});

function setup(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-starters-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  Object.assign(state, { root: "", trusted: true, picked: "", typed: undefined, answer: undefined, commands: [], asked: [], config: new Map() });
  const store = new Map<string, unknown>();
  const memento = { get: (k: string) => store.get(k), update: async (k: string, v: unknown) => void (v === undefined ? store.delete(k) : store.set(k, v)) };
  return { dir, store, starters: () => new ProjectStarters(memento) };
}

test("Starters: without a folder, the wish waits until the new folder is open and trusted", async (t) => {
  const { dir, store, starters } = setup(t);
  fs.writeFileSync(path.join(dir, "photo.jpg"), "x");
  state.picked = dir;
  await starters().create("landing");
  assert.equal(store.size, 0, "no name was given");
  state.typed = "../Tiệm Bánh";
  await starters().create("landing");
  const folder = path.join(dir, "tiem-banh");
  assert.deepEqual(state.commands.at(-1)?.slice(0, 1), ["vscode.openFolder"]);
  assert.equal((state.commands.at(-1)?.[1] as { fsPath: string }).fsPath, folder);
  assert.deepEqual(fs.readdirSync(folder), []);

  // The editor starts again. Another folder leaves it alone.
  state.root = dir;
  await starters().resume();
  assert.equal(store.size, 1);
  Object.assign(state, { root: folder, trusted: false });
  await starters().resume();
  assert.match(state.asked.at(-1)!, /tin cậy/);
  assert.deepEqual([fs.readdirSync(folder).length, store.size], [0, 1]);
  state.trusted = true;
  await starters().resume();
  assert.ok(fs.readFileSync(path.join(folder, "index.html"), "utf8").includes("<title>tiem-banh</title>"));
  assert.ok(fs.existsSync(path.join(folder, ".gitignore")));
  assert.equal(store.size, 0);

  // Too old.
  store.set("vibecode.pendingStarter", { id: "react-vite", folder, at: Date.now() - 2 * 60 * 60_000 });
  await starters().resume();
  assert.ok(!fs.existsSync(path.join(folder, "package.json")) && store.size === 0);
});

test("Starters: an open folder keeps its package.json, and shop rules need a click", async (t) => {
  const { dir, starters } = setup(t);
  state.root = dir;
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  await starters().create("react-vite");
  assert.equal(fs.readFileSync(path.join(dir, "package.json"), "utf8"), "{}");
  assert.ok(fs.existsSync(path.join(dir, "src", "App.tsx")));
  state.answer = "Giữ tệp cũ";
  await starters().create("online-shop");
  assert.match(state.asked.at(-1)!, /Bật quy tắc cửa hàng/);
  assert.equal(state.config.size, 0);
  state.answer = "Ghi đè";
  await starters().create("landing");
  assert.match(fs.readFileSync(path.join(dir, "index.html"), "utf8"), /styles\.css/);
});

test("Starters: which folder counts as empty", (t) => {
  const { dir } = setup(t);
  for (const name of [".git", ".vscode"]) fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, "README.md"), "");
  assert.equal(isEmptyFolder(dir), true);
  fs.writeFileSync(path.join(dir, "main.py"), "");
  assert.equal(isEmptyFolder(dir), false);
  assert.equal(isEmptyFolder(path.join(dir, "nowhere")), false);
});

test("Quick questions: only for a short wish", () => {
  for (const yes of ["làm web bán bánh", "Build a portfolio site"]) assert.equal(isShortRequest(yes), true, yes);
  for (const no of ["", "/remember x", "sửa @src/app.ts", "chạy `npm test`", "Vite là gì?", "a ".repeat(30), "như https://a.example"]) assert.equal(isShortRequest(no), false, no);
});

test("Computer check: versions, and a cf of the project", async (t) => {
  assert.deepEqual(["22.19.0", "24.1.0", "22.14.0", "20.19.0", ""].map(nodeState), ["ready", "ready", "outdated", "outdated", "missing"]);
  const { dir } = setup(t);
  const tools = await checkMachine(path.join(dir, "no-browser.exe"));
  assert.deepEqual(tools.map((tool: { id: string }) => tool.id), ["node", "git", "cf", "browser"]);
  const inUse = spawnSync(locateNodeBinary(), ["--version"], { encoding: "utf8" }).stdout.trim().slice(1);
  assert.equal(tools[0].found, inUse, "the one on PATH, which can be another than the one of this test");
  assert.equal(tools[3].state, "missing");
  assert.deepEqual(fs.readdirSync(dir), []);
});

function createMemoryD1() {
  const db = new DatabaseSync(":memory:");
  return {
    prepare(sql: string) {
      let bound: any[] = [];
      const stmt = {
        bind(...values: any[]) {
          bound = values;
          return stmt;
        },
        async run() {
          const info = db.prepare(sql).run(...bound);
          return { meta: { changes: Number(info.changes) } };
        },
        async all() {
          return { results: db.prepare(sql).all(...bound) };
        },
      };
      return stmt;
    },
  };
}

async function importStarterWorker(
  t: TestContext,
  starterId: "team-content-planner" | "team-mood-board" | "team-event-hub" | "fde-automation-hybrid",
  workerPath: string,
): Promise<{ default: { fetch(req: Request, env: Record<string, unknown>): Promise<Response> } }> {
  const files = buildStarterFiles(starterId, "Team Space", "en");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `vb-${starterId}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const workerFile = files.find((f) => f.path === workerPath)!;
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  fs.writeFileSync(path.join(dir, "worker.mjs"), stripTypeScriptTypes(workerFile.content));
  return import(pathToFileURL(path.join(dir, "worker.mjs")).href);
}

test("Self-Hosted Team Space starters: zero-config memory fallback, D1 SQL persistence, TEAM_PASSCODE guard & n8n webhook", async (t) => {
  // 1. team-content-planner
  const boardMod = await importStarterWorker(t, "team-content-planner", "worker/board.ts");
  const memGet = await boardMod.default.fetch(new Request("http://local/api/items"), {});
  assert.equal(memGet.status, 200);
  const memData = (await memGet.json()) as { storage: string; items: unknown[] };
  assert.equal(memData.storage, "memory");
  assert.ok(memData.items.length >= 2);

  const d1Board = createMemoryD1();
  const denied = await boardMod.default.fetch(
    new Request("http://local/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Team-Passcode": "wrong" },
      body: JSON.stringify({ title: "Week 1 Plan", owner: "Alex", dueDate: "2027-02-01" }),
    }),
    { DB: d1Board, TEAM_PASSCODE: "team-2027" },
  );
  assert.equal(denied.status, 401);

  const created = await boardMod.default.fetch(
    new Request("http://local/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Team-Passcode": "team-2027" },
      body: JSON.stringify({ title: "Week 1 Plan", owner: "Alex", dueDate: "2027-02-01" }),
    }),
    { DB: d1Board, TEAM_PASSCODE: "team-2027" },
  );
  assert.equal(created.status, 200);
  const { id: itemId } = (await created.json()) as { id: string };

  let webhookEvents = 0;
  t.mock.method(globalThis, "fetch", async () => {
    webhookEvents++;
    return new Response("ok", { status: 200 });
  });
  const published = await boardMod.default.fetch(
    new Request("http://local/api/items/status", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Team-Passcode": "team-2027" },
      body: JSON.stringify({ id: itemId, stage: "published" }),
    }),
    { DB: d1Board, TEAM_PASSCODE: "team-2027", N8N_WEBHOOK_URL: "http://127.0.0.1:5678/webhook/content" },
  );
  assert.equal(published.status, 200);
  assert.equal(webhookEvents, 1);

  const d1List = (await (await boardMod.default.fetch(new Request("http://local/api/items"), { DB: d1Board })).json()) as {
    storage: string;
    items: Array<{ id: string; stage: string }>;
  };
  assert.equal(d1List.storage, "d1");
  assert.equal(d1List.items[0].stage, "published");

  // 2. team-mood-board
  const cardsMod = await importStarterWorker(t, "team-mood-board", "worker/cards.ts");
  const d1Cards = createMemoryD1();
  const cardRes = await cardsMod.default.fetch(
    new Request("http://local/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Emerald Hero", note: "Clean split layout", swatch: "#1d7d4f" }),
    }),
    { DB: d1Cards },
  );
  assert.equal(cardRes.status, 200);
  const { id: cardId } = (await cardRes.json()) as { id: string };
  await cardsMod.default.fetch(
    new Request("http://local/api/cards/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: cardId }),
    }),
    { DB: d1Cards },
  );
  const lockUnauth = await cardsMod.default.fetch(
    new Request("http://local/api/cards/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: cardId, status: "approved" }),
    }),
    { DB: d1Cards, TEAM_PASSCODE: "lead-pin" },
  );
  assert.equal(lockUnauth.status, 401);

  // 3. team-event-hub
  const hubMod = await importStarterWorker(t, "team-event-hub", "worker/hub.ts");
  const d1Hub = createMemoryD1();
  const qaRes = await hubMod.default.fetch(
    new Request("http://local/api/questions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ author: "Linh", question: "Can we export Q&A to Sheets?" }),
    }),
    { DB: d1Hub },
  );
  assert.equal(qaRes.status, 200);
  const { id: qaId } = (await qaRes.json()) as { id: string };
  const ansOk = await hubMod.default.fetch(
    new Request("http://local/api/questions/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Team-Passcode": "mod-pin" },
      body: JSON.stringify({ id: qaId, answer: "Yes, via the bundled n8n workflow." }),
    }),
    { DB: d1Hub, TEAM_PASSCODE: "mod-pin" },
  );
  assert.equal(ansOk.status, 200);
});

test("resolveSafeN8nWorkspaceFile blocks untrusted workspaces, outside paths, secret files, and symlinks", (t) => {
  const { dir } = setup(t);
  const wfDir = path.join(dir, "workflows");
  fs.mkdirSync(wfDir, { recursive: true });
  const wfPath = path.join(wfDir, "order.n8n.json");
  fs.writeFileSync(wfPath, "{}");

  assert.equal(resolveSafeN8nWorkspaceFile(wfPath, [dir], false).ok, false, "untrusted workspace blocked");
  const ok = resolveSafeN8nWorkspaceFile(wfPath, [dir], true);
  assert.deepEqual(ok, { ok: true, relPath: "workflows/order.n8n.json" });

  const outside = path.join(os.tmpdir(), `outside-${Date.now()}.n8n.json`);
  fs.writeFileSync(outside, "{}");
  t.after(() => fs.rmSync(outside, { force: true }));
  assert.equal(resolveSafeN8nWorkspaceFile(outside, [dir], true).ok, false, "outside workspace blocked");

  const nonN8n = path.join(wfDir, "plain.json");
  fs.writeFileSync(nonN8n, "{}");
  assert.equal(resolveSafeN8nWorkspaceFile(nonN8n, [dir], true).ok, false, "non-.n8n.json blocked");

  const linkPath = path.join(wfDir, "linked.n8n.json");
  let createdSymlink = false;
  try {
    fs.symlinkSync(wfPath, linkPath);
    createdSymlink = true;
  } catch {
    // Windows without Developer Mode symlink privilege skips file symlink creation cleanly.
  }
  if (createdSymlink) {
    assert.equal(resolveSafeN8nWorkspaceFile(linkPath, [dir], true).ok, false, "symlink blocked");
  }
});

test("Team Space & Hybrid starters Round-1 regressions: non-object JSON 400, missing-ID 404, n8n expressions, moderator UI, RSVP retry upsert & 0 SAST findings", async (t) => {
  const intakeMod = await importStarterWorker(t, "fde-automation-hybrid", "worker/intake.ts");
  const boardMod = await importStarterWorker(t, "team-content-planner", "worker/board.ts");
  const cardsMod = await importStarterWorker(t, "team-mood-board", "worker/cards.ts");
  const hubMod = await importStarterWorker(t, "team-event-hub", "worker/hub.ts");

  // 1. #47: Non-object JSON bodies (null, array, primitive) return HTTP 400 without throwing
  for (const badBody of ["null", "[]", '"hello"', "42"]) {
    for (const [mod, endpoint] of [
      [intakeMod, "http://local/api/intake"],
      [boardMod, "http://local/api/items"],
      [cardsMod, "http://local/api/cards/vote"],
      [hubMod, "http://local/api/rsvp"],
    ] as const) {
      const res = await mod.default.fetch(
        new Request(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: badBody }),
        {},
      );
      assert.equal(res.status, 400, `${endpoint} rejected ${badBody}`);
    }
  }

  // 2. #48: Missing target IDs return HTTP 404 (both memory and D1) and never fire N8N_WEBHOOK_URL
  let webhookCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    webhookCalls++;
    return new Response("ok", { status: 200 });
  });
  const d1 = createMemoryD1();
  for (const env of [{}, { DB: d1, N8N_WEBHOOK_URL: "http://127.0.0.1:5678/webhook/test" }]) {
    const missStage = await boardMod.default.fetch(
      new Request("http://local/api/items/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "item-does-not-exist", stage: "published" }),
      }),
      env,
    );
    assert.equal(missStage.status, 404);

    const missVote = await cardsMod.default.fetch(
      new Request("http://local/api/cards/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "card-does-not-exist" }),
      }),
      env,
    );
    assert.equal(missVote.status, 404);

    const missLock = await cardsMod.default.fetch(
      new Request("http://local/api/cards/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "card-does-not-exist", status: "approved" }),
      }),
      env,
    );
    assert.equal(missLock.status, 404);

    const missUpvote = await hubMod.default.fetch(
      new Request("http://local/api/questions/upvote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "qa-does-not-exist" }),
      }),
      env,
    );
    assert.equal(missUpvote.status, 404);

    const missAns = await hubMod.default.fetch(
      new Request("http://local/api/questions/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "qa-does-not-exist", answer: "hi" }),
      }),
      env,
    );
    assert.equal(missAns.status, 404);
  }
  assert.equal(webhookCalls, 0, "no webhook fired when item ID does not exist");

  // 3. #52, #53 & R2-#2 / R2-Additional-1: RSVP memory persistence, GET /api/rsvps passcode guard, idempotent retry & IDOR overwrite protection
  const memRsvp = await hubMod.default.fetch(
    new Request("http://local/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "rsvp-mem0001", attendee: "Minh", org: "Design" }),
    }),
    {},
  );
  assert.equal(memRsvp.status, 200);
  // Unauthenticated overwrite of existing RSVP id with different attendee/org is blocked (403 when no passcode configured)
  const memIdorBlocked = await hubMod.default.fetch(
    new Request("http://local/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "rsvp-mem0001", attendee: "Mallory", org: "Hijack" }),
    }),
    {},
  );
  assert.equal(memIdorBlocked.status, 403);
  const memRsvpList = (await (await hubMod.default.fetch(new Request("http://local/api/rsvps"), {})).json()) as {
    storage: string;
    rsvps: Array<{ id: string; attendee: string; org: string }>;
  };
  assert.equal(memRsvpList.storage, "memory");
  assert.equal(memRsvpList.rsvps.length, 1);
  assert.equal(memRsvpList.rsvps[0].attendee, "Minh");
  assert.equal(memRsvpList.rsvps[0].org, "Design");

  // GET /api/rsvps requires X-Team-Passcode when TEAM_PASSCODE is configured
  const rsvpListDenied = await hubMod.default.fetch(new Request("http://local/api/rsvps"), { TEAM_PASSCODE: "mod-2027" });
  assert.equal(rsvpListDenied.status, 401);
  const rsvpListAllowed = await hubMod.default.fetch(
    new Request("http://local/api/rsvps", { headers: { "X-Team-Passcode": "mod-2027" } }),
    { TEAM_PASSCODE: "mod-2027" },
  );
  assert.equal(rsvpListAllowed.status, 200);

  let failOnce = true;
  t.mock.method(globalThis, "fetch", async () => {
    if (failOnce) {
      failOnce = false;
      return new Response("bad gateway", { status: 500 });
    }
    return new Response("ok", { status: 200 });
  });
  const d1Hub = createMemoryD1();
  const attempt1 = await hubMod.default.fetch(
    new Request("http://local/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "rsvp-retry123", attendee: "Lan", org: "Ops" }),
    }),
    { DB: d1Hub, TEAM_PASSCODE: "mod-2027", N8N_WEBHOOK_URL: "http://127.0.0.1:5678/webhook/rsvp" },
  );
  assert.equal(attempt1.status, 502);

  // Idempotent identical retry succeeds publicly without duplicating D1 rows
  const attempt2 = await hubMod.default.fetch(
    new Request("http://local/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "rsvp-retry123", attendee: "Lan", org: "Ops" }),
    }),
    { DB: d1Hub, TEAM_PASSCODE: "mod-2027", N8N_WEBHOOK_URL: "http://127.0.0.1:5678/webhook/rsvp" },
  );
  assert.equal(attempt2.status, 200);

  // Unauthenticated mutation of existing D1 RSVP id is rejected with 401; moderator passcode succeeds
  const d1IdorDenied = await hubMod.default.fetch(
    new Request("http://local/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "rsvp-retry123", attendee: "Attacker", org: "Evil" }),
    }),
    { DB: d1Hub, TEAM_PASSCODE: "mod-2027" },
  );
  assert.equal(d1IdorDenied.status, 401);

  const d1ModEdit = await hubMod.default.fetch(
    new Request("http://local/api/rsvp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Team-Passcode": "mod-2027" },
      body: JSON.stringify({ id: "rsvp-retry123", attendee: "Lan", org: "Ops Team" }),
    }),
    { DB: d1Hub, TEAM_PASSCODE: "mod-2027" },
  );
  assert.equal(d1ModEdit.status, 200);

  const d1RsvpList = (await (
    await hubMod.default.fetch(
      new Request("http://local/api/rsvps", { headers: { "X-Team-Passcode": "mod-2027" } }),
      { DB: d1Hub, TEAM_PASSCODE: "mod-2027" },
    )
  ).json()) as {
    storage: string;
    rsvps: Array<{ id: string; attendee: string; org: string }>;
  };
  assert.equal(d1RsvpList.storage, "d1");
  assert.equal(d1RsvpList.rsvps.length, 1, "retry and moderator update keep single row without duplicating");
  assert.equal(d1RsvpList.rsvps[0].attendee, "Lan");
  assert.equal(d1RsvpList.rsvps[0].org, "Ops Team");

  // 4. #49, #50, #46/#51 & Strix SAST dogfood scan across all 3 Team Space starters
  const plannerFiles = buildStarterFiles("team-content-planner", "Content Team", "en");
  const plannerWf = plannerFiles.find((f) => f.path === "workflows/content-publish-notify.n8n.json")!;
  assert.match(plannerWf.content, /\$node\[\\"Settings\\"\]\.json\.channelLabel/);
  assert.match(plannerWf.content, /\$node\[\\"Webhook\\"\]\.json\.body\.id/);

  const hubFiles = buildStarterFiles("team-event-hub", "Event Hub", "en");
  const hubWf = hubFiles.find((f) => f.path === "workflows/event-rsvp-sync.n8n.json")!;
  assert.match(hubWf.content, /\$node\[\\"Settings\\"\]\.json\.eventTitle/);
  assert.match(hubWf.content, /\$node\[\\"RSVP Webhook\\"\]\.json\.body\.attendee/);

  const hubAppJs = hubFiles.find((f) => f.path === "app.js")!;
  assert.doesNotThrow(() => new vm.Script(hubAppJs.content));
  assert.match(hubAppJs.content, /\/api\/questions\/answer/, "moderator answer endpoint wired in app.js");
  assert.match(hubAppJs.content, /pendingRsvpId/, "client retry id wired in app.js");
  assert.doesNotMatch(hubAppJs.content, /local-/, "no fake ephemeral local-* rows on failed POST");

  for (const id of ["team-content-planner", "team-mood-board", "team-event-hub"] as const) {
    const files = buildStarterFiles(id, "Team App", "vi");
    const appJs = files.find((f) => f.path === "app.js")!;
    assert.doesNotThrow(() => new vm.Script(appJs.content));
    assert.doesNotMatch(appJs.content, /local-/);
    assert.deepEqual(scanFilesForLeakedSecrets(files), []);
    assert.deepEqual(runLocalStrixSastScan(files).findings, []);
  }
});
