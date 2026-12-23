import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, "..");
const MANIFEST_PATH = path.join(DESKTOP_DIR, "extensions-manifest.json");
const CACHE_DIR = path.join(DESKTOP_DIR, ".cache", "openvsx");

function parseArgs(argv) {
  let pack = "all";
  let ext = null;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--pack" && argv[i + 1]) {
      pack = argv[++i];
    } else if (argv[i] === "--ext" && argv[i + 1]) {
      ext = argv[++i];
    } else if (argv[i] === "--dry-run") {
      dryRun = true;
    }
  }
  return { pack, ext, dryRun };
}

async function fetchExtension(extId, dryRun) {
  const [publisher, name] = extId.split(".");
  if (!publisher || !name) {
    throw new Error(`Invalid extension ID: ${extId}`);
  }
  const metaUrl = `https://open-vsx.org/api/${encodeURIComponent(publisher)}/${encodeURIComponent(name)}`;
  if (dryRun) {
    console.log(`[dry-run] Would fetch ${extId} from ${metaUrl}`);
    return;
  }

  const metaRes = await fetch(metaUrl, { headers: { Accept: "application/json" } });
  if (!metaRes.ok) {
    throw new Error(`Open VSX metadata lookup failed for ${extId}: HTTP ${metaRes.status}`);
  }
  const meta = await metaRes.json();
  const downloadUrl = meta?.files?.download;
  if (!downloadUrl) {
    throw new Error(`No VSIX download URL returned for ${extId}`);
  }

  const vsixRes = await fetch(downloadUrl);
  if (!vsixRes.ok) {
    throw new Error(`Failed to download ${extId} VSIX: HTTP ${vsixRes.status}`);
  }
  const buf = Buffer.from(await vsixRes.arrayBuffer());
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const outPath = path.join(CACHE_DIR, `${extId}-${meta.version || "latest"}.vsix`);
  fs.writeFileSync(outPath, buf);
  console.log(`Cached ${extId} (${buf.length} bytes) -> ${outPath}`);
}

async function main() {
  const { pack, ext, dryRun } = parseArgs(process.argv.slice(2));
  if (ext) {
    await fetchExtension(ext.trim(), dryRun);
    return;
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const packs = manifest.packs || {};
  const validPacks = ["all", ...Object.keys(packs)];
  if (!validPacks.includes(pack)) {
    throw new Error(`Unknown pack "${pack}". Expected one of: ${validPacks.join(", ")}`);
  }

  const targets = pack === "all" ? Object.values(packs).flat() : packs[pack];

  for (const extId of targets) {
    await fetchExtension(extId, dryRun);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
