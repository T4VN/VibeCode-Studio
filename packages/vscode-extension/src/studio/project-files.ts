import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { decodeText, isSecretFile } from "../agents/workspace-copy.ts";
import { PLAYWRIGHT_FILE } from "../ui-testing/playwright-export.ts";

const SKIPPED = new Set(["node_modules", ".git", "dist", "build", "out", "target", ".next", ".nuxt", ".venv", "venv", "__pycache__", "coverage", ".cloudflare", ".wrangler", ".vercel", ".netlify"]);
const MAX_FILES = 300;
const MAX_SHOWN_BYTES = 200 * 1024;

const byName = (name: string): boolean => !isSecretFile(name);

/** Changes when a file of the project does. "" when the project is too big to tell. The tests themselves are not part of it. */
export function projectPrint(root: string): string {
  const files = listProjectFiles(root);
  if (files.length >= MAX_FILES) return "";
  const hash = createHash("sha256");
  for (const file of files) {
    if (file.startsWith(".vibecode/") || file === PLAYWRIGHT_FILE) continue;
    try {
      const { size, mtimeMs } = fs.statSync(path.join(root, file));
      hash.update(`${file}\0${size}\0${mtimeMs}\n`);
    } catch {
      return "";
    }
  }
  return hash.digest("hex").slice(0, 32);
}

/** Whether the project has a file with keys or passwords in it, which its server can use. */
export const hasSecretFile = (root: string): boolean => listProjectFiles(root, isSecretFile).length > 0;

/** The files of the project for reading, folders last. Secret files and links are left out. */
export function listProjectFiles(root: string, wanted = byName): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
    } catch {
      return;
    }
    const sorted = entries.sort((a, b) => Number(a.isDirectory()) - Number(b.isDirectory()) || a.name.localeCompare(b.name));
    for (const entry of sorted) {
      if (found.length >= MAX_FILES) return;
      const name = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name.toLowerCase())) walk(name);
      } else if (entry.isFile() && wanted(name)) found.push(name);
    }
  };
  walk("");
  return found;
}

/** Null when it is not one of the listed files, too big, or not text. */
export function readProjectFile(root: string, name: string): string | null {
  if (!listProjectFiles(root).includes(name)) return null;
  try {
    const file = path.join(root, ...name.split("/"));
    if (fs.statSync(file).size > MAX_SHOWN_BYTES) return null;
    return decodeText(fs.readFileSync(file));
  } catch {
    return null;
  }
}

const MAX_PICTURE_BYTES = 2 * 1024 * 1024;

/** A picture of a test for the page, which may not open files itself. "" when it is gone: only the last runs are kept. */
export function readPicture(file: string): string {
  try {
    return fs.statSync(file).size > MAX_PICTURE_BYTES ? "" : `data:image/jpeg;base64,${fs.readFileSync(file).toString("base64")}`;
  } catch {
    return "";
  }
}
