import assert from "node:assert/strict";
import test from "node:test";
import { diffLineHunks, merge3Text } from "../packages/vscode-extension/src/agents/merge3.ts";

test("merge3: merges 2-tab and 3-tab edits across large line shifts (+45 top, -12 middle, edit bottom)", () => {
  const baseLines: string[] = [
    "// header",
    'import { a } from "./a.ts";',
    "",
    ...Array.from({ length: 20 }, (_, i) => `const mid${i} = ${i};`),
    "",
    "export function calcTotal(price: number) {",
    "  return price;",
    "}",
    "",
  ];
  const base = baseLines.join("\n");

  // Tab 1 inserts 45 helper lines at top.
  const tab1Lines = [
    "// header",
    'import { a } from "./a.ts";',
    ...Array.from({ length: 45 }, (_, i) => `const helper${i} = ${i};`),
    "",
    ...baseLines.slice(3),
  ];
  const tab1 = tab1Lines.join("\n");

  // Tab 2 deletes 12 lines in middle (indices 5..16) and modifies calcTotal at bottom.
  const tab2Lines = [
    ...baseLines.slice(0, 5),
    ...baseLines.slice(17, -4),
    "export function calcTotal(price: number, tax = 0.1) {",
    "  return price * (1 + tax);",
    "}",
    "",
  ];
  const tab2 = tab2Lines.join("\n");

  const m12 = merge3Text(base, tab1, tab2);
  assert.equal(m12.ok, true);
  if (!m12.ok) return;
  assert.equal(m12.changed, true);
  assert.match(m12.content, /const helper44 = 44;/);
  assert.doesNotMatch(m12.content, /const mid6 = 6;/);
  assert.match(m12.content, /const mid18 = 18;/);
  assert.match(m12.content, /calcTotal\(price: number, tax = 0\.1\)/);

  // Tab 3 edits mid18 (from original base) after Tab 1 + Tab 2 already merged.
  const tab3 = base.replace("const mid18 = 18;", "const mid18 = 180;");
  const m123 = merge3Text(base, m12.content, tab3);
  assert.equal(m123.ok, true);
  if (!m123.ok) return;
  assert.match(m123.content, /const helper44 = 44;/);
  assert.match(m123.content, /const mid18 = 180;/);
  assert.match(m123.content, /calcTotal\(price: number, tax = 0\.1\)/);
});

test("merge3: preserves CRLF and BOM of ours when theirs uses LF", () => {
  const base = "\uFEFFconst a = 1;\r\nconst b = 2;\r\nconst c = 3;\r\n";
  const ours = "\uFEFFconst a = 10;\r\nconst b = 2;\r\nconst c = 3;\r\n";
  const theirs = "const a = 1;\nconst b = 2;\nconst c = 30;\n";
  const res = merge3Text(base, ours, theirs);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.content, "\uFEFFconst a = 10;\r\nconst b = 2;\r\nconst c = 30;\r\n");
});

test("merge3: merges identical same-line edits cleanly", () => {
  const base = "const x = 1;\nconst y = 2;\n";
  const ours = "const x = 42;\nconst y = 2;\n";
  const theirs = "const x = 42;\nconst y = 2;\n";
  const res = merge3Text(base, ours, theirs);
  assert.deepEqual(res, { ok: true, content: ours, changed: false });
});

test("merge3: merges disjoint ES/TS imports and deduplicates identical imports, rejects colliding bindings", () => {
  const base = 'import { a } from "./a.ts";\n\nexport const x = a;\n';
  const ours = 'import { a } from "./a.ts";\nimport { b } from "./b.ts";\n\nexport const x = a;\n';
  const theirs = 'import { a } from "./a.ts";\nimport { b } from "./b.ts";\nimport { c } from "./c.ts";\n\nexport const x = a;\n';
  const ok = merge3Text(base, ours, theirs);
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.content.match(/from "\.\/b\.ts"/g)?.length, 1);
  assert.match(ok.content, /from "\.\/c\.ts"/);

  const colliding = 'import { a } from "./a.ts";\nimport { b } from "./other-b.ts";\n\nexport const x = a;\n';
  const conflict = merge3Text(base, ours, colliding);
  assert.deepEqual(conflict, { ok: false, conflicts: 1 });
});

test("merge3: merges disjoint top-level balanced declarations at EOF, rejects duplicate function names", () => {
  const base = "export function one() {\n  return 1;\n}\n";
  const ours = `${base}\nexport function two() {\n  return 2;\n}\n`;
  const theirs = `${base}\nexport function three() {\n  return 3;\n}\n`;
  const ok = merge3Text(base, ours, theirs);
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.match(ok.content, /function two\(\)/);
  assert.match(ok.content, /function three\(\)/);

  const dup = `${base}\nexport function two() {\n  return 22;\n}\n`;
  const conflict = merge3Text(base, ours, dup);
  assert.deepEqual(conflict, { ok: false, conflicts: 1 });
});

test("merge3: refuses same-line conflicts, 0-gap adjacent edits, inside-function insertions, and competing new files", () => {
  // Same-line conflicting logic
  assert.deepEqual(
    merge3Text("if (a) {\n  run();\n}\n", "if (a && b) {\n  run();\n}\n", "if (a || c) {\n  run();\n}\n"),
    { ok: false, conflicts: 1 },
  );
  // 0-gap adjacent line modifications
  assert.deepEqual(
    merge3Text("line1\nline2\nline3\n", "LINE1\nline2\nline3\n", "line1\nLINE2\nline3\n"),
    { ok: false, conflicts: 1 },
  );
  // Competing insertions inside a function body (depth > 0)
  assert.deepEqual(
    merge3Text("function f() {\n  return 0;\n}\n", "function f() {\n  const x = 1;\n  return 0;\n}\n", "function f() {\n  const y = 2;\n  return 0;\n}\n"),
    { ok: false, conflicts: 1 },
  );
  // Competing new-file creations
  assert.deepEqual(merge3Text("", "file from tab 1\n", "file from tab 2\n"), { ok: false, conflicts: 1 });
  // Empty diff smoke check
  assert.deepEqual(diffLineHunks(["a", "b"], ["a", "b"]), []);
});

test("merge3 Round-2 hardening: regex brackets, multi-declarator/destructuring/default collisions, template context, 150k lines, EOL & trailing newline", () => {
  // [10] Regex literals with unbalanced closing brackets do not corrupt bracket depth.
  const regexBase = "export const header = 1;\n";
  const regexOurs = `${regexBase}\nexport const closeBraceRe = /}/g;\nexport function afterReA() {\n  return /[})\\/]/i.test("}");\n}\n`;
  const regexTheirs = `${regexBase}\nexport const openParenRe = /[(]/g;\nexport function afterReB() {\n  return true;\n}\n`;
  const regexMerged = merge3Text(regexBase, regexOurs, regexTheirs);
  assert.equal(regexMerged.ok, true);
  if (regexMerged.ok) {
    assert.match(regexMerged.content, /closeBraceRe/);
    assert.match(regexMerged.content, /afterReB/);
  }

  // [11] Multi-declarator, destructuring, and double `export default` collisions must conflict.
  const declBase = "export const seed = 0;\n";
  assert.deepEqual(
    merge3Text(
      declBase,
      `${declBase}export const a = 1, shared = 2;\n`,
      `${declBase}export const b = 3, shared = 4;\n`,
    ),
    { ok: false, conflicts: 1 },
  );
  assert.deepEqual(
    merge3Text(
      declBase,
      `${declBase}export const { x, y: renamed = 1 } = getObj();\n`,
      `${declBase}export const [first, renamed] = getArr();\n`,
    ),
    { ok: false, conflicts: 1 },
  );
  assert.deepEqual(
    merge3Text(
      declBase,
      `${declBase}export default function mainOne() { return 1; }\n`,
      `${declBase}export default class MainTwo {}\n`,
    ),
    { ok: false, conflicts: 1 },
  );
  // Disjoint multi-declarator with generic type commas merges cleanly.
  const genericDisjoint = merge3Text(
    declBase,
    `${declBase}export const mapA: Map<string, number> = new Map(), auxA = 1;\n`,
    `${declBase}export const mapB: Record<string, boolean> = {}, auxB = 2;\n`,
  );
  assert.equal(genericDisjoint.ok, true);

  // [12] `import ...` lines inserted inside an unclosed multi-line template literal (even after `${...}`) must conflict.
  const tplBase = "const name = 'world';\nconst doc = `hello ${name}\n`;\n";
  const tplOurs = "const name = 'world';\nconst doc = `hello ${name}\nimport { a } from \"./a.ts\";\n`;\n";
  const tplTheirs = "const name = 'world';\nconst doc = `hello ${name}\nimport { b } from \"./b.ts\";\n`;\n";
  assert.deepEqual(merge3Text(tplBase, tplOurs, tplTheirs), { ok: false, conflicts: 1 });

  // [13] 150,000-line merge completes without RangeError: Maximum call stack size exceeded.
  const bigLines = Array.from({ length: 150_000 }, (_, idx) => `line_${idx}`);
  const bigBase = `${bigLines.join("\n")}\n`;
  const bigOursLines = [...bigLines];
  bigOursLines[5] = "line_5_ours";
  const bigTheirsLines = [...bigLines];
  bigTheirsLines[149_990] = "line_149990_theirs";
  const bigMerged = merge3Text(bigBase, `${bigOursLines.join("\n")}\n`, `${bigTheirsLines.join("\n")}\n`);
  assert.equal(bigMerged.ok, true);
  if (bigMerged.ok) {
    assert.equal(bigMerged.changed, true);
    assert.ok(bigMerged.content.includes("line_5_ours\n"));
    assert.ok(bigMerged.content.includes("line_149990_theirs\n"));
  }

  // [29] Explicit CRLF -> LF conversion in `ours` is preserved when `base` and `theirs` use CRLF.
  const crlfBase = "const a = 1;\r\nconst b = 2;\r\nconst c = 3;\r\n";
  const lfOurs = "const a = 10;\nconst b = 2;\nconst c = 3;\n";
  const crlfTheirs = "const a = 1;\r\nconst b = 2;\r\nconst c = 30;\r\n";
  const lfPreserved = merge3Text(crlfBase, lfOurs, crlfTheirs);
  assert.deepEqual(lfPreserved, {
    ok: true,
    content: "const a = 10;\nconst b = 2;\nconst c = 30;\n",
    changed: true,
  });

  // [30] Symmetric 3-way merge of trailing newline removal and addition.
  assert.deepEqual(merge3Text("a\nb\nc\n", "A\nb\nc\n", "a\nb\nc"), {
    ok: true,
    content: "A\nb\nc",
    changed: true,
  });
  assert.deepEqual(merge3Text("a\nb\nc", "A\nb\nc", "a\nb\nc\n"), {
    ok: true,
    content: "A\nb\nc\n",
    changed: true,
  });
});

test("merge3 Round-3 hardening: regex after control-flow ')' and ASI newline statement splitting", () => {
  // [6] Regex literal `/}/` right after `if (s)` closing `)` must not close the enclosing function depth.
  const fnBase = ["function f(s) {", "  let n = 1;", "  if (s) /}/.test(s);", "  return n;", "}", ""].join("\n");
  const fnOurs = [
    "function f(s) {",
    "  let n = 1;",
    "  if (s) /}/.test(s);",
    "  const x = n++;",
    "  return n;",
    "}",
    "",
  ].join("\n");
  const fnTheirs = [
    "function f(s) {",
    "  let n = 1;",
    "  if (s) /}/.test(s);",
    "  const y = (n *= 2);",
    "  return n;",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(merge3Text(fnBase, fnOurs, fnTheirs), { ok: false, conflicts: 1 });

  // [7] Semicolon-less newline-separated imports, assignments, and Python defs are NOT absorbed into a preceding declaration.
  const seed = "export const seed = 0;\n";
  assert.deepEqual(
    merge3Text(
      seed,
      `${seed}const a = 1\nimport { shared } from "./a"\n`,
      `${seed}const b = 2\nimport { shared } from "./b"\n`,
    ),
    { ok: false, conflicts: 1 },
  );
  assert.deepEqual(
    merge3Text(
      seed,
      `${seed}const a = 1\nshared = 2\n`,
      `${seed}const b = 2\nshared = 3\n`,
    ),
    { ok: false, conflicts: 1 },
  );
  assert.deepEqual(
    merge3Text(
      "x = 0\n",
      "x = 0\nclass A:\n    pass\ndef helper():\n    return 1\n",
      "x = 0\nclass B:\n    pass\ndef helper():\n    return 2\n",
    ),
    { ok: false, conflicts: 1 },
  );
});

test("merge3 Round-4 hardening: member-access '.if()' / '?.while()' does not trigger control-flow regex after ')'", () => {
  // [Item #4 & Round-5 #6] Test `.if(s) / /}/` and `?.while(s) / /}/` in separate fixtures so single-brace depth shifts cannot cancel out!
  const dotIfBase = [
    "function f(s, obj) {",
    "  let n = 1;",
    "  const r = obj.if(s) / /}/.source.length;",
    "  return n + r;",
    "}",
    "",
  ].join("\n");
  const dotIfOurs = dotIfBase.replace("  return n + r;", "  const x = n++;\n  return n + r;");
  const dotIfTheirs = dotIfBase.replace("  return n + r;", "  const y = (n *= 2);\n  return n + r;");
  assert.deepEqual(merge3Text(dotIfBase, dotIfOurs, dotIfTheirs), { ok: false, conflicts: 1 });

  const optWhileBase = [
    "function g(s, obj) {",
    "  let n = 1;",
    "  const q = obj?.while(s) / /}/g.source.length;",
    "  return n + q;",
    "}",
    "",
  ].join("\n");
  const optWhileOurs = optWhileBase.replace("  return n + q;", "  const x = n++;\n  return n + q;");
  const optWhileTheirs = optWhileBase.replace("  return n + q;", "  const y = (n *= 2);\n  return n + q;");
  assert.deepEqual(merge3Text(optWhileBase, optWhileOurs, optWhileTheirs), { ok: false, conflicts: 1 });

  // Property access `obj.return / 2` treats `/` as division rather than regex start.
  const propBase = "export const seed = 1;\n";
  const propOurs = `${propBase}export const r1 = obj.return / 2;\n`;
  const propTheirs = `${propBase}export const r2 = obj?.throw / 4;\n`;
  const propMerged = merge3Text(propBase, propOurs, propTheirs);
  assert.equal(propMerged.ok, true);
});
