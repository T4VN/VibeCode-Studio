import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { hideSecrets, scanFilesForLeakedSecrets } from "../packages/deployers/src/index.ts";
import { SECRET_GREP_PATTERN } from "../packages/deployers/src/security.ts";

registerHooks({
  resolve: (name, context, next) =>
    name === "vscode" ? { url: "data:text/javascript,export default {}; export class EventEmitter {}", shortCircuit: true } : next(name, context),
});
const { alwaysAsks, canRunByItself, isSecretFile, normalizeRelPath, SECRET_FILE_GLOBS } = await import(
  "../packages/vscode-extension/src/agents/workspace-copy.ts"
);
const { sanitizeRelativeWorkspacePath } = await import("../packages/vscode-extension/src/diff-apply.ts");

test("other names for .git and the Windows forms of a name are refused", () => {
  for (const file of [
    ".git/hooks/a", ".GIT/config", ".git./hooks/a", ".git /hooks/a", ".git::$INDEX_ALLOCATION/hooks/a",
    "GIT~1/hooks/a", "sub/git~2/config", "a.txt:stream", "a.txt.", "../a", "C:/a",
    "a//b", "a/b/", ".", "./a", "a/./b",
  ]) {
    assert.equal(sanitizeRelativeWorkspacePath(file), null, file);
  }
  for (const file of ["src/a.ts", ".gitignore", ".github/a.md", "src/[id]/page.tsx", "a b/c.txt"]) {
    assert.equal(sanitizeRelativeWorkspacePath(file), file);
  }
});

test("the patterns for a CLI name the same files as isSecretFile", () => {
  const examples = SECRET_FILE_GLOBS.map((glob) => (glob.startsWith("*") ? glob.replace("*", "server") : glob.replace("*", "local")));
  for (const file of [...examples, ".npmrc.", ".npmrc::$DATA", "ID_RSA", "keys/server.pem"]) assert.ok(isSecretFile(file), file);
  for (const file of [".env.example", "env.ts", "keyboard.ts", "id_rsa.pub", "src/key.ts"]) assert.ok(!isSecretFile(file), file);
});

test("files that can start a program are not applied without a click", () => {
  assert.equal(normalizeRelPath("./app\\.vscode//tasks.json."), "app/.vscode/tasks.json");
  assert.equal(normalizeRelPath("sub/../.vibecode//memory.md::$DATA"), ".vibecode/memory.md");
  for (const file of [
    ".vscode/tasks.json",
    ".husky/pre-commit",
    ".github/workflows/a.yml",
    ".github//workflows/a.yml",
    ".vscode\\tasks.json",
    "./.vscode/tasks.json",
    "app/./.vscode//settings.json",
    ".mcp.json",
    ".mcp.json.",
    ".mcp.json::$DATA",
    ".claude/settings.json",
    "sub/../.cursor/mcp.json",
  ]) {
    assert.ok(canRunByItself(file), file);
  }
  for (const file of ["src/app.ts", ".github/README.md", "vscode/a.ts", ".gitignore"]) assert.ok(!canRunByItself(file), file);
});

test("alwaysAsks covers secrets, self-running configs, AI instructions, memory and workflows", () => {
  for (const file of [
    ".env",
    ".env.production",
    ".npmrc.",
    ".vscode/tasks.json",
    ".github//workflows/deploy.yml",
    "AGENTS.md",
    "packages/web/agents.md",
    "CLAUDE.md",
    "CLAUDE.local.md",
    "sub/GEMINI.md",
    ".cursorrules",
    "packages/app/.windsurfrules",
    ".clinerules",
    ".github/copilot-instructions.md",
    ".vibecode/memory.md",
    ".vibecode//memory.md",
    ".vibecode/workflows/release.md",
    "./.vibecode/workflows",
  ]) {
    assert.ok(alwaysAsks(file), file);
  }
  for (const file of [
    "",
    "src/app.ts",
    "README.md",
    ".env.example",
    ".github/README.md",
    "docs/agents-guide.md",
    ".vibecode/notes.txt",
  ]) {
    assert.ok(!alwaysAsks(file), file);
  }
});

test("keys of common services are found, and hidden from an AI", () => {
  // Put together here, so that no text in this file looks like a key.
  const keys = [
    ["sk", "live", "a1".repeat(12)].join("_"), ["gsk", "b2".repeat(24)].join("_"), ["hf", "c3".repeat(17)].join("_"),
    ["npm", "d4".repeat(18)].join("_"), ["glpat", "e5".repeat(10)].join("-"), ["xai", "f6".repeat(30)].join("-"),
    ["sk", "or", "v1", "a7".repeat(32)].join("-"), ["SG", "b8".repeat(11), "c9".repeat(21)].join("."),
  ];
  for (const key of keys) {
    assert.equal(scanFilesForLeakedSecrets([{ path: "a.js", content: `const k = "${key}";` }]).length, 1, key);
    const hidden = hideSecrets(`const k = "${key}"; run();`);
    assert.ok(!hidden.includes(key) && hidden.endsWith('"; run();'), hidden);
  }
  assert.deepEqual(scanFilesForLeakedSecrets([{ path: "a.js", content: 'const k = "sk_test_x"; npm_config_cache; hf_hub' }]), []);
});

const jwt = (payload: object) =>
  [{ alg: "HS256", typ: "JWT" }, payload].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).concat("s".repeat(43)).join(".");
const dbUri = (scheme: string, login: string, host: string) => `${scheme}://${login}@${host}/app`;
const discordToken = (id: string) => [Buffer.from(id).toString("base64").replace(/=+$/, ""), "Cl2FMQ", "z".repeat(27)].join(".");
const newKeys: readonly [string, string][] = [
  ["OpenAI Legacy", `sk-${"a1".repeat(10)}T3Blbk${"FJ"}${"b2".repeat(10)}`],
  ["Database", dbUri("postgres", "app:hunter2", "db.example.com")],
  ["Database", dbUri("mysql", "app:p#ss*w0rd$long", "db.example.com")],
  ["Database", dbUri("redis", ":S3cretPassw0rd", "db.example.com:6379")],
  ["Database", dbUri("mongodb+srv", "app:S3cretPassw0rd", "c0.mongodb.net")],
  ["Supabase Secret", ["sb", "secret", "a1".repeat(12)].join("_")],
  ["Supabase Secret", ["sbp", "a1".repeat(20)].join("_")],
  // The word stands at another base64 position in each.
  ...["", "x", "xx"].map((pad): [string, string] => ["Supabase Service", jwt({ iss: `supabase${pad}`, role: "service_role" })]),
  ["Telegram", `123456789:${"AA"}${"b3".repeat(16)}c`],
  ["Discord", `https://discord.com/api/${"webhooks"}/${"1".repeat(18)}/${"d4".repeat(34)}`],
  ...["80351110224678912", "175928847299117063", "1198622483471925248"].map((id): [string, string] => ["Discord", discordToken(id)]),
  ["Google OAuth", ["ya29", "e5".repeat(20)].join(".")],
];
const notKeys = [
  dbUri("postgres", "postgres:postgres", "localhost:5432"), dbUri("postgres", "postgres:postgres", "db:5432"),
  dbUri("mysql", "root:secret123", "127.0.0.1:3306"), dbUri("postgres", "user:password", "db.example.com"),
  dbUri("postgres", "user:yourpassword", "db.example.com"), dbUri("postgres", "${USER}:${PASS}", "db.example.com"),
  dbUri("postgres", "user:$DB_PASS", "db.example.com"), "redis://cache.example.com:6379",
  jwt({ iss: "supabase", role: "anon" }), ["sb", "publishable", "a1".repeat(12)].join("_"),
  "NavigationContainerRefContext.create.someVeryLongFunctionNameInsideOfIt",
];

test("keys of databases, bots and sign-ins are found, examples and public keys are not", () => {
  const scan = (text: string) => scanFilesForLeakedSecrets([{ path: "a.js", content: `const k = "${text}";` }]);
  for (const [name, key] of newKeys) {
    const found = scan(key);
    assert.ok(found.length === 1 && found[0].includes(name), `${name}: ${key} -> ${found}`);
    assert.ok(!hideSecrets(`x "${key}" y`).includes(key), key);
  }
  for (const text of notKeys) assert.deepEqual(scan(text), [], text);
  // A real one after an example still counts.
  assert.equal(scan(`${notKeys[0]} ${newKeys[1][1]}`).length, 1);
});

test("a long text made to look like a key does not hold up the scan", () => {
  const long = [
    `eyJ${"a".repeat(20)}.eyJ${"c2VydmljZV9yb2xl".repeat(30_000)}`, "eyJ-".repeat(100_000), `postgres://a:${"b".repeat(400_000)}`,
    `x${"MTk4".repeat(100_000)}`, "postgres://a:bbbbbb".repeat(20_000),
  ].map((content) => ({ path: "a.js", content }));
  const start = performance.now();
  assert.deepEqual(scanFilesForLeakedSecrets(long), []);
  assert.ok(performance.now() - start < 3_000);
});

test("the whole private key is hidden, not only its first line", () => {
  const [begin, end] = ["BEGIN", "END"].map((word) => `-----${word} RSA PRIVATE KEY-----`);
  const body = "MIIEowIBAAKCAQEA7bq".repeat(4);
  for (const key of [`${begin}\n${body}\n${body}\n${end}`, `${begin}\\n${body}\\n${end}`, `${begin}\n${body}`]) {
    const hidden = hideSecrets(`KEY="${key}"\nNEXT=1`);
    assert.doesNotMatch(hidden, /MIIE|PRIVATE KEY-----/);
    if (key.includes(end)) assert.match(hidden, /NEXT=1/);
  }
});

test("grep finds the same new keys as the app", (t) => {
  // It has no list of examples, but must not stop at public keys.
  const lines = [...newKeys.map(([, key]) => key), ...notKeys.slice(-4)];
  for (const [, most] of SECRET_GREP_PATTERN.matchAll(/\{\d+,(\d+)\}/g)) assert.ok(Number(most) <= 255, "grep on a Mac refuses more");
  const { error, stdout } = spawnSync("grep", ["-nE", "-e", SECRET_GREP_PATTERN], { input: lines.join("\n"), encoding: "utf8" });
  if (error) return t.skip("grep is not installed");
  assert.deepEqual(stdout.trim().split("\n").map((line) => Number.parseInt(line, 10)), newKeys.map((_, i) => i + 1));
});
