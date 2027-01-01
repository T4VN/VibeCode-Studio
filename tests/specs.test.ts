import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { buildIdeSystemPrompt, buildSpecRules, SPEC_RULES } from "@vibecode/studio-ui";
import { listCommands } from "../packages/vscode-extension/src/command-list.ts";
import {
  LEGACY_SPEC_SLUG,
  addTask,
  allowedSpecPathsFor,
  buildTaskPrompt,
  findTask,
  listSpecs,
  markTask,
  markTaskWithMeta,
  newSpecFiles,
  normalizeSpecSlug,
  parseTasks,
  readSpec,
  resolveActiveSpecSlug,
  resolveSafeSpecDir,
  slugifySpecName,
  specContext,
  specDirOf,
  taskKey,
} from "../packages/vscode-extension/src/specs.ts";
import { describeBranch, listBranches, listTags, readCommits, suggestSpecSlugFromBranch } from "../packages/vscode-extension/src/spec-git.ts";
import { alwaysAsks, type FileChange } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

test("Every entry of the command list starts something that exists", () => {
  const src = path.resolve(import.meta.dirname, "../packages/vscode-extension");
  const provider = readFileSync(path.join(src, "src/sidebar-provider.ts"), "utf8");
  const manifest = JSON.parse(readFileSync(path.join(src, "package.json"), "utf8"));
  const known = new Set<string>([
    ...manifest.contributes.commands.map((c: { command: string }) => c.command),
    ...Object.values<{ id: string }[]>(manifest.contributes.views).flat().map((view) => `${view.id}.focus`),
  ]);
  const entries = listCommands().flatMap((group) => group.items);
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
  for (const { id, command, message, insert } of entries) {
    assert.equal([command, message, insert].filter(Boolean).length, 1, id);
    if (command) assert.ok(known.has(command), `${id}: ${command}`);
    if (message) assert.ok(provider.includes(`case "${message.type}"`), `${id}: ${message.type}`);
  }
});

/** Made here, so that no check of this repository takes it for a real key. */
const FAKE_KEY = ["sk", "ant", "api03", "a1B2c3D4e5F6g7H8i9J0".repeat(4)].join("-");

function project(t: TestContext, files: Record<string, string> = {}): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "vibecode-spec-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) put(root, file, text);
  return root;
}
function put(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}
const save = (root: string, change: FileChange) => put(root, change.path, change.content ?? "");
const TASKS = ".vibecode/specs/tasks.md";

test("Tasks are read with their details, but not from code blocks", () => {
  const tasks = parseTasks("# Tasks\r\n\r\n- [ ] First (R1)\r\n  - Where: `a.ts`\r\n\r\n- [x] Second\r\n  * [ ] Inside\r\n```\n- [ ] not a task\n```\n- plain\n1. [ ] no");
  assert.deepEqual(
    tasks.map((t) => [t.line, t.text, t.done, t.details.trim()]),
    [[2, "First (R1)", false, "- Where: `a.ts`"], [5, "Second", true, ""], [6, "Inside", false, ""]],
  );
});

test("A new spec shows no example as a task, and own templates are used", (t) => {
  const root = project(t);
  assert.equal(readSpec(root), null);
  for (const file of newSpecFiles(root)) put(root, file.path, file.content);
  assert.deepEqual(readSpec(root), { parts: ["requirements", "design", "tasks"], tasks: [] });
  assert.equal(specContext(root), "", "an untouched template says nothing");

  put(root, ".vibecode/spec-templates/requirements.md", "# Our own heading\n");
  assert.equal(newSpecFiles(root)[0].content, "# Our own heading\n");
  assert.match(specContext(root), /own templates[\s\S]*# Our own heading/);
});

test("Ticking a task changes one mark and keeps the line ends", (t) => {
  const root = project(t, { [TASKS]: "# T\r\n\r\n- [ ] One\r\n- [x] Two\r\n" });
  const [one, two] = readSpec(root)!.tasks;
  save(root, markTask(root, taskKey(one)));
  assert.equal(readFileSync(path.join(root, TASKS), "utf8"), "# T\r\n\r\n- [x] One\r\n- [x] Two\r\n");
  save(root, markTask(root, taskKey(two)));
  assert.equal(readFileSync(path.join(root, TASKS), "utf8"), "# T\r\n\r\n- [x] One\r\n- [ ] Two\r\n");

  // The page can be older than the file.
  put(root, TASKS, "- [ ] New\n- [ ] One\n- [ ] Same\n- [ ] Same\n");
  assert.equal(findTask(root, taskKey(one)).line, 1);
  assert.throws(() => findTask(root, "9|Same"));
  assert.throws(() => findTask(root, "0|Gone"));
  assert.throws(() => findTask(root, undefined));
});

test("A task or bug from selected code goes to the end of the list", (t) => {
  const root = project(t);
  const place = { path: "src/a.ts", from: 3, to: 5, code: "\n  const `x` = 1;\n  y();" };
  save(root, addTask(root, { text: "Handle\nempty input", isBug: false }, place));
  save(root, addTask(root, { text: "Wrong total", expected: "73.000", isBug: true }, { ...place, to: 3 }));
  const tasks = readSpec(root)!.tasks;
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].text, "Handle empty input");
  assert.match(tasks[0].details, /`src\/a\.ts`.* 3-5\n.*`const 'x' = 1;`/);
  assert.match(tasks[1].text, /: Wrong total$/);
  assert.match(tasks[1].details, / 3\n[\s\S]*73\.000/);

  for (const file of newSpecFiles(project(t))) put(root, file.path, file.content);
  save(root, addTask(root, { text: "Real", isBug: false }, place));
  assert.deepEqual(readSpec(root)!.tasks.map((x) => x.text), ["Real"], "the examples of the template are gone");

  assert.doesNotMatch(addTask(root, { text: "x", isBug: false }, { path: ".env", from: 1, to: 1, code: "PASSWORD=abc" }).content!, /abc/);
});

test("The brief for a task has that task and its criteria, and no file with a key", (t) => {
  const root = project(t, {
    [TASKS]: "- [x] Menu\n- [ ] Cart (R1)\n  - Keep it small\n- [ ] Pay (R2)\n",
    ".vibecode/specs/requirements.md": "## R1. Cart\n- When empty, then the total is 0.\n",
    ".vibecode/specs/design.md": `key ${FAKE_KEY}\n`,
  });
  const prompt = buildTaskPrompt(root, readSpec(root)!.tasks[1]);
  assert.match(prompt, /<task>\nCart \(R1\)\n {2}- Keep it small\n<\/task>/);
  assert.match(prompt, /then the total is 0/);
  assert.match(prompt, /- \[x\] Menu\n- \[ \] Pay \(R2\)/);
  assert.ok(!prompt.includes(FAKE_KEY) && !specContext(root).includes(FAKE_KEY));
});

test("Git: what a branch changed, and commits since a tag, without keys or people", async (t) => {
  const root = project(t, { "a.txt": "one\n" });
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Some One", "-c", "user.email=someone@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: root, stdio: "pipe" });
  await assert.rejects(listBranches(root));
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-qm", "feat: start");
  git("tag", "v1");
  assert.equal(await readCommits(root, "v1"), "");
  git("switch", "-qc", "cart");
  await assert.rejects(describeBranch(root, "main"));

  put(root, "cart.txt", "total\n");
  put(root, ".env", "SECRET=hidden\n");
  put(root, "package-lock.json", "{\"noise\":1}\n");
  git("add", "-f", ".");
  git("commit", "-qm", "feat: add a cart", "-m", "Shows the total.\n\nCo-Authored-By: Some One <someone@example.com>");
  put(root, "a.txt", "two\n");
  put(root, "new.txt", "x\n");

  assert.deepEqual(await listBranches(root), { current: "cart", others: ["main"] });
  assert.deepEqual(await listTags(root), ["v1"]);
  const { text, withoutCode } = await describeBranch(root, "main");
  assert.equal(withoutCode, false);
  assert.match(text, /- feat: add a cart/);
  assert.match(text, /\+total/);
  assert.match(text, /\+two/, "work that is not committed counts too");
  assert.match(text, /does not track yet:\nnew\.txt/);
  assert.doesNotMatch(text, /hidden|\.env|noise/);

  const commits = await readCommits(root, "v1");
  assert.match(commits, /^- feat: add a cart\n {2}Shows the total\.$/);
  assert.match(await readCommits(root, null), /feat: start/);

  put(root, "a.txt", `key = "${FAKE_KEY}"\n`);
  const guarded = await describeBranch(root, "main");
  assert.equal(guarded.withoutCode, true);
  assert.ok(!guarded.text.includes(FAKE_KEY) && !guarded.text.includes("+total"));
  assert.ok(existsSync(path.join(root, ".env")), "nothing is changed in the project");
});

test("Multi-Spec v1.6.0: legacy default + named feature/bugfix/quick subfolders, branch slugs, and security boundaries", async (t) => {
  const { symlinkSync } = await import("node:fs");
  const root = project(t);
  const outside = mkdtempSync(path.join(os.tmpdir(), "vibecode-spec-out-"));
  t.after(() => rmSync(outside, { recursive: true, force: true }));

  // 1. Slug validation & branch suggestion
  assert.equal(normalizeSpecSlug("checkout-v2"), "checkout-v2");
  assert.equal(normalizeSpecSlug("DEFAULT"), null, "reserved legacy slug cannot be created as a subfolder");
  assert.equal(normalizeSpecSlug("a"), null);
  assert.equal(normalizeSpecSlug("a".repeat(49)), null);
  assert.equal(normalizeSpecSlug("../escape"), null);
  assert.equal(normalizeSpecSlug("sub/nested"), null);
  assert.equal(normalizeSpecSlug("bad--slug"), null);
  for (const dos of ["con", "PRN", "aux", "NUL", "com1", "lpt9"]) {
    assert.equal(normalizeSpecSlug(dos), null, `Windows DOS device slug "${dos}" must be rejected`);
    assert.equal(slugifySpecName(dos), "");
  }
  assert.equal(slugifySpecName("feat/CON"), "");
  assert.equal(suggestSpecSlugFromBranch("feat/nul"), "branch-spec");
  assert.equal(slugifySpecName("feat/Đặt bàn v2!"), "dat-ban-v2");
  assert.equal(suggestSpecSlugFromBranch("refs/heads/fix/hmac-timeout"), "hmac-timeout");
  assert.equal(suggestSpecSlugFromBranch("default"), "branch-spec");

  // 2. Empty workspace resolves to "default"
  assert.deepEqual(listSpecs(root), []);
  assert.equal(resolveActiveSpecSlug(root, "missing-slug"), LEGACY_SPEC_SLUG);

  // 3. Legacy flat .vibecode/specs/*.md continues working as "default"
  for (const f of newSpecFiles(root)) put(root, f.path, f.content);
  put(root, ".vibecode/specs/tasks.md", "# Việc cần làm\n\n- [x] Legacy done\n- [ ] Legacy left\n");
  assert.equal(listSpecs(root).length, 1);
  assert.equal(listSpecs(root)[0].slug, LEGACY_SPEC_SLUG);
  assert.equal(listSpecs(root)[0].dir, ".vibecode/specs");
  assert.equal(listSpecs(root)[0].doneTasks, 1);
  assert.equal(listSpecs(root)[0].totalTasks, 2);

  // 4. Create named feature, bugfix, and quick specs with spec.json metadata
  for (const f of newSpecFiles(root, { slug: "checkout-v2", kind: "feature", title: "Giỏ hàng v2" })) {
    put(root, f.path, f.content);
  }
  for (const f of newSpecFiles(root, { slug: "fix-hmac", kind: "bugfix", title: "Vá lỗi chữ ký HMAC" })) {
    put(root, f.path, f.content);
  }
  for (const f of newSpecFiles(root, { slug: "quick-banner", kind: "quick" })) {
    put(root, f.path, f.content);
  }

  assert.equal(readSpec(root, "fix-hmac")?.tasks.length, 0, "untouched bugfix template tasks are ignored");
  assert.equal(readSpec(root, "quick-banner")?.tasks.length, 0, "untouched quick template tasks are ignored");

  // Per-kind user template override in .vibecode/spec-templates/bugfix/design.md
  put(root, ".vibecode/spec-templates/bugfix/design.md", "# Custom Bugfix Design\n");
  const customBugfixFiles = newSpecFiles(root, { slug: "fix-retry", kind: "bugfix" });
  assert.equal(
    customBugfixFiles.find((f) => f.path.endsWith("/design.md"))?.content,
    "# Custom Bugfix Design\n",
  );

  // Add tasks & tick with markTaskWithMeta (becameDone transitions)
  save(
    root,
    addTask(
      root,
      { text: "Verify HMAC timestamp window", expected: "Reject > 5m skew", isBug: true },
      { path: "src/hmac.ts", from: 10, to: 14, code: "verifyHmac(sig)" },
      "fix-hmac",
    ),
  );
  const hmacTasks = readSpec(root, "fix-hmac")!.tasks;
  assert.equal(hmacTasks.length, 1);
  const tickDone = markTaskWithMeta(root, taskKey(hmacTasks[0]), "fix-hmac");
  assert.equal(tickDone.becameDone, true);
  assert.equal(tickDone.task.done, true);
  save(root, tickDone.change);

  const tickReopen = markTaskWithMeta(root, taskKey(readSpec(root, "fix-hmac")!.tasks[0]), "fix-hmac");
  assert.equal(tickReopen.becameDone, false);
  assert.equal(tickReopen.task.done, false);
  save(root, tickReopen.change);

  // 5. listSpecs & resolveActiveSpecSlug fallback when deleted
  const summaries = listSpecs(root);
  assert.equal(summaries.length, 4);
  assert.equal(summaries[0].slug, LEGACY_SPEC_SLUG);
  const checkoutSummary = summaries.find((s) => s.slug === "checkout-v2");
  assert.ok(checkoutSummary);
  assert.equal(checkoutSummary.title, "Giỏ hàng v2");
  assert.equal(checkoutSummary.kind, "feature");
  assert.equal(resolveActiveSpecSlug(root, "fix-hmac"), "fix-hmac");
  assert.notEqual(resolveActiveSpecSlug(root, "deleted-spec"), "deleted-spec");

  // 6. Spec prompts & studio-ui buildSpecRules target the active subfolder without leaking secrets
  put(root, ".vibecode/specs/fix-hmac/requirements.md", "## R1. Reject expired HMAC\n- When > 5m old, then 401.\n");
  put(root, ".vibecode/specs/fix-hmac/design.md", `Leaked ${FAKE_KEY}\n`);
  const hmacCtx = specContext(root, "fix-hmac");
  assert.match(hmacCtx, /\.vibecode\/specs\/fix-hmac\/requirements\.md/);
  assert.ok(!hmacCtx.includes(FAKE_KEY));
  const hmacTaskPrompt = buildTaskPrompt(root, readSpec(root, "fix-hmac")!.tasks[0], "fix-hmac");
  assert.match(hmacTaskPrompt, /\.vibecode\/specs\/fix-hmac/);
  assert.ok(!hmacTaskPrompt.includes(FAKE_KEY));

  assert.equal(SPEC_RULES, buildSpecRules());
  assert.match(buildSpecRules(specDirOf("fix-hmac"), "bugfix"), /\.vibecode\/specs\/fix-hmac\/tasks\.md/);
  assert.match(buildSpecRules(specDirOf("fix-hmac"), "bugfix"), /root-cause isolation/);
  const idePrompt = buildIdeSystemPrompt({
    mode: "spec",
    specDir: specDirOf("quick-banner"),
    specKind: "quick",
    workspaceName: "demo",
    fileList: ["index.html"],
  });
  assert.match(idePrompt, /\.vibecode\/specs\/quick-banner\/requirements\.md/);
  assert.match(idePrompt, /2 to 5 atomic tasks/);
  assert.deepEqual(
    [...allowedSpecPathsFor("checkout-v2")],
    [
      ".vibecode/specs/checkout-v2/requirements.md",
      ".vibecode/specs/checkout-v2/design.md",
      ".vibecode/specs/checkout-v2/tasks.md",
    ],
  );

  // 7. Directory junction inside .vibecode/specs/<slug> is skipped by listSpecs and rejected by resolveSafeSpecDir
  put(outside, "requirements.md", "# Stolen\n");
  symlinkSync(outside, path.join(root, ".vibecode/specs/evil-link"), process.platform === "win32" ? "junction" : "dir");
  assert.equal(listSpecs(root).some((s) => s.slug === "evil-link"), false);
  assert.throws(() => resolveSafeSpecDir(root, "evil-link"), /Unsafe spec directory/);
  assert.equal(readSpec(root, "evil-link"), null);

  // 8. alwaysAsks covers all Multi-Spec, template, and hooks.json paths (including Windows trailing dots/backslashes)
  assert.equal(alwaysAsks(".vibecode/hooks.json"), true);
  assert.equal(alwaysAsks(".vibecode\\HOOKS.JSON.."), true);
  assert.equal(alwaysAsks(".vibecode/specs/tasks.md"), true);
  assert.equal(alwaysAsks(".vibecode/specs/checkout-v2/tasks.md"), true);
  assert.equal(alwaysAsks(".vibecode/specs/checkout-v2/spec.json.."), true);
  assert.equal(alwaysAsks(".vibecode/spec-templates/bugfix/design.md"), true);

  // 9. (#13) When .vibecode is a regular file, listSpecs / readSpec / resolveActiveSpecSlug never throw ENOTDIR
  const { utimesSync } = await import("node:fs");
  const fileVibeRoot = project(t, { ".vibecode": "not-a-directory\n" });
  assert.deepEqual(listSpecs(fileVibeRoot), []);
  assert.equal(readSpec(fileVibeRoot), null);
  assert.equal(readSpec(fileVibeRoot, "checkout-v2"), null);
  assert.equal(resolveActiveSpecSlug(fileVibeRoot, "checkout-v2"), LEGACY_SPEC_SLUG);
  assert.throws(() => resolveSafeSpecDir(fileVibeRoot, "checkout-v2"), /Unsafe spec directory/);

  // 10. (#14) With > 60 valid named specs, resolveActiveSpecSlug validates savedSlug directly and listSpecs keeps it in the selector
  const manyRoot = project(t);
  const baseSec = 1_700_000_000;
  for (let i = 0; i <= 60; i++) {
    const slug = `spec-${String(i).padStart(2, "0")}`;
    for (const f of newSpecFiles(manyRoot, { slug, kind: i === 0 ? "bugfix" : "feature", title: `Spec ${i}` })) {
      put(manyRoot, f.path, f.content);
      const tSec = baseSec + i * 10;
      utimesSync(path.join(manyRoot, f.path), tSec, tSec);
    }
  }
  assert.ok(readSpec(manyRoot, "spec-00"));
  assert.equal(listSpecs(manyRoot).length, 60);
  assert.equal(
    listSpecs(manyRoot, "spec-00").some((s) => s.slug === "spec-00"),
    true,
    "Explicit activeSlug outside top-60 must remain in listSpecs",
  );
  assert.equal(resolveActiveSpecSlug(manyRoot, "spec-00"), "spec-00");
  const afterResolve = listSpecs(manyRoot);
  assert.equal(afterResolve.length, 60);
  assert.equal(
    afterResolve.find((s) => s.slug === "spec-00")?.kind,
    "bugfix",
    "Active spec outside top-60 remains available to #activeSpecMeta / switchOrCreateSpec",
  );
});
