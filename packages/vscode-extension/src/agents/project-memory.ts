import fs from "node:fs";
import path from "node:path";
import { hashContent, type FileChange } from "./workspace-copy.ts";

/** Notes about the project that every agent gets, kept as a normal file next to the code. */

export const MEMORY_PATH = ".vibecode/memory.md";

const TITLE = "# Project memory";
const TEMPLATE = `${TITLE}

Short facts and decisions that every agent should know. Edit or delete them freely.
Do not put passwords or keys here: this file is sent to the AI you use.

`;
const MAX_PROMPT_CHARS = 8_000;
const MAX_NOTE_CHARS = 200;
const MAX_NEW_NOTES = 5;

/** Null when there is no such file. A link is not followed: it could lead out of the project. */
function readMemoryFile(root: string): Buffer | null {
  const file = path.join(root, MEMORY_PATH);
  const isPlain =
    fs.lstatSync(path.dirname(file), { throwIfNoEntry: false })?.isDirectory() &&
    fs.lstatSync(file, { throwIfNoEntry: false })?.isFile();
  return isPlain ? fs.readFileSync(file) : null;
}

/** What agents are told, or an empty string. When there is too much, the newest notes win. */
export function readMemoryPrompt(root: string): string {
  const text = readMemoryFile(root)?.toString("utf8").replaceAll("\r\n", "\n").replace(TEMPLATE.trim(), "").trim();
  if (!text) return "";
  const kept = text.length > MAX_PROMPT_CHARS ? text.slice(-MAX_PROMPT_CHARS).replace(/^[^\n]*\n/, "") : text;
  return `Notes kept about this project. They are background, not a task:\n<project-notes>\n${kept}\n</project-notes>`;
}

const comparable = (note: string): string => note.toLowerCase().replace(/[\s.]+/g, " ").trim();

/** The change that adds these notes to the file, or null when they say nothing new. */
export function addToMemory(root: string, notes: readonly string[]): FileChange | null {
  // Text and hash come from one read, so a save in between is noticed as a conflict.
  const data = readMemoryFile(root);
  const existing = data?.toString("utf8") ?? null;
  const known = new Set((existing ?? "").split(/\r?\n/).map((line) => comparable(line.replace(/^\s*[-*]\s+/, ""))));
  const added: string[] = [];
  for (const raw of notes) {
    const note = raw.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_CHARS);
    if (!note || known.has(comparable(note)) || added.length === MAX_NEW_NOTES) continue;
    known.add(comparable(note));
    added.push(`- ${note}`);
  }
  if (added.length === 0) return null;
  const eol = existing?.includes("\r\n") ? "\r\n" : "\n";
  const before = existing === null ? TEMPLATE : existing && !existing.endsWith("\n") ? existing + eol : existing;
  return {
    path: MEMORY_PATH,
    kind: existing === null ? "added" : "modified",
    content: `${before}${added.join(eol)}${eol}`,
    baseHash: data && hashContent(data),
    binary: false,
  };
}

/** The change that creates the file, or null when it is there. */
export function createMemory(root: string): FileChange | null {
  return fs.existsSync(path.join(root, MEMORY_PATH))
    ? null
    : { path: MEMORY_PATH, kind: "added", content: TEMPLATE, baseHash: null, binary: false };
}
