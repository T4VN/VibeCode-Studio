import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

export const WORKSPACE_PACKAGE_JSON_PATHS = [
  "package.json",
  "apps/desktop/package.json",
  "packages/vscode-extension/package.json",
  "packages/studio-ui/package.json",
  "packages/deployers/package.json",
];

export const EXTENSIONS_MANIFEST_REL_PATH = "apps/desktop/extensions-manifest.json";
const BUILTIN_EXTENSION_ID = "t4vn.vibecode-studio";

function readJsonNoBom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function writeJsonNoBom(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8" });
}

export function assertSemverDigits(version) {
  if (!/^\d+\.\d+\.\d+$/.test(String(version))) {
    throw new Error(`Invalid version "${version}" (expected plain x.y.z digits, e.g. 1.0.1).`);
  }
  return String(version);
}

/**
 * Synchronizes the unified Vibecode Studio version across all workspace package.json files
 * and apps/desktop/extensions-manifest.json (UTF-8 without BOM).
 */
export function syncWorkspaceVersion({ rootDir = ROOT_DIR, targetVersion } = {}) {
  const rootPkgPath = path.join(rootDir, "package.json");
  const rootPkg = readJsonNoBom(rootPkgPath);
  const version = assertSemverDigits(targetVersion ?? rootPkg.version);

  const updatedFiles = [];
  for (const relPath of WORKSPACE_PACKAGE_JSON_PATHS) {
    const fullPath = path.join(rootDir, relPath);
    const pkg = readJsonNoBom(fullPath);
    pkg.version = version;
    writeJsonNoBom(fullPath, pkg);
    updatedFiles.push(relPath);
  }

  const manifestPath = path.join(rootDir, EXTENSIONS_MANIFEST_REL_PATH);
  const manifest = readJsonNoBom(manifestPath);
  const builtin = manifest.builtin?.find((entry) => entry.id === BUILTIN_EXTENSION_ID) ?? manifest.builtin?.[0];
  if (!builtin) {
    throw new Error(`${EXTENSIONS_MANIFEST_REL_PATH} is missing a builtin entry for ${BUILTIN_EXTENSION_ID}.`);
  }
  builtin.vsixPath = `../../packages/vscode-extension/build/vibecode-studio-${version}.vsix`;
  writeJsonNoBom(manifestPath, manifest);
  updatedFiles.push(EXTENSIONS_MANIFEST_REL_PATH);

  return { version, updatedFiles };
}

function main() {
  const cliArg = process.argv[2]?.trim();
  const { version, updatedFiles } = syncWorkspaceVersion({
    rootDir: ROOT_DIR,
    targetVersion: cliArg || undefined,
  });
  console.log(`Synced unified version ${version} across ${updatedFiles.length} files:`);
  for (const rel of updatedFiles) {
    console.log(`  - ${rel}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
