import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { listCommands } from "../packages/vscode-extension/src/command-list.ts";
import { addTask, buildTaskPrompt, findTask, markTask, newSpecFiles, parseTasks, readSpec, specContext, taskKey } from "../packages/vscode-extension/src/specs.ts";
import { describeBranch, listBranches, listTags, readCommits } from "../packages/vscode-extension/src/spec-git.ts";
import type { FileChange } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

test("Every entry of the command list starts something that exists", () => {
  const src = path.resolve(import.meta.dirname, "../packages/vscode-extension");
  const extension = readFileSync(path.join(src, "src/extension.ts"), "utf8");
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
    if (message) assert.ok(extension.includes(`case "${message.type}"`), `${id}: ${message.type}`);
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
