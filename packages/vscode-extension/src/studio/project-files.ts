import fs from "node:fs";
import path from "node:path";
import { decodeText, isSecretFile } from "../agents/workspace-copy.ts";

const SKIPPED = new Set(["node_modules", ".git", "dist", "build", "out", "target", ".next", ".nuxt", ".venv", "venv", "__pycache__", "coverage", ".cloudflare", ".wrangler", ".vercel", ".netlify"]);
const MAX_FILES = 300;
const MAX_SHOWN_BYTES = 200 * 1024;

/** The files of the project for reading, folders last. Secret files and links are left out. */
export function listProjectFiles(root: string): string[] {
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
      } else if (entry.isFile() && !isSecretFile(name)) found.push(name);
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
