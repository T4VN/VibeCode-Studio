import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { hideSecrets, scanFilesForLeakedSecrets } from "../packages/deployers/src/index.ts";

registerHooks({
  resolve: (name, context, next) =>
    name === "vscode" ? { url: "data:text/javascript,export default {}; export class EventEmitter {}", shortCircuit: true } : next(name, context),
});
const { canRunByItself, isSecretFile, SECRET_FILE_GLOBS } = await import("../packages/vscode-extension/src/agents/workspace-copy.ts");
const { sanitizeRelativeWorkspacePath } = await import("../packages/vscode-extension/src/diff-apply.ts");

test("other names for .git and the Windows forms of a name are refused", () => {
  for (const file of [
    ".git/hooks/a", ".GIT/config", ".git./hooks/a", ".git /hooks/a", ".git::$INDEX_ALLOCATION/hooks/a",
    "GIT~1/hooks/a", "sub/git~2/config", "a.txt:stream", "a.txt.", "../a", "C:/a",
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
  for (const file of [".vscode/tasks.json", ".husky/pre-commit", ".github/workflows/a.yml", "app/.vscode/settings.json", ".mcp.json", ".claude/settings.json"]) {
    assert.ok(canRunByItself(file), file);
  }
  for (const file of ["src/app.ts", ".github/README.md", "vscode/a.ts", ".gitignore"]) assert.ok(!canRunByItself(file), file);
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
