import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const extRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
mkdirSync(path.join(extRoot, "dist"), { recursive: true });

await build({
  entryPoints: [path.join(extRoot, "src", "extension.ts")],
  outfile: path.join(extRoot, "dist", "extension.cjs"),
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node20",
  external: ["vscode"],
  sourcemap: false,
  logLevel: "info",
});
