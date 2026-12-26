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
  let platform = null;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--pack" && argv[i + 1]) {
      pack = argv[++i];
    } else if (argv[i] === "--ext" && argv[i + 1]) {
      ext = argv[++i];
    } else if (argv[i] === "--platform" && argv[i + 1]) {
      const raw = argv[++i];
      platform = raw === "auto" ? `${process.platform}-${process.arch}` : raw;
    } else if (argv[i] === "--dry-run") {
      dryRun = true;
    }
  }
  return { pack, ext, platform, dryRun };
}

async function fetchExtension(extId, platform, dryRun) {
  const [publisher, name] = extId.split(".");
  if (!publisher || !name) {
    throw new Error(`Invalid extension ID: ${extId}`);
  }
  const metaUrl = `https://open-vsx.org/api/${encodeURIComponent(publisher)}/${encodeURIComponent(name)}`;
  if (dryRun) {
    console.log(`[dry-run] Would fetch ${extId} from ${metaUrl}`);
    return;
  }

  // Extensions with native binaries publish one VSIX per platform; the others only a universal one.
  const headers = { Accept: "application/json" };
  let metaRes = platform ? await fetch(`${metaUrl}/${platform}`, { headers }) : null;
  if (!metaRes || metaRes.status === 404) {
    metaRes = await fetch(platform ? `${metaUrl}/universal` : metaUrl, { headers });
  }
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
  const cacheDir = platform ? path.join(CACHE_DIR, platform) : CACHE_DIR;
  fs.mkdirSync(cacheDir, { recursive: true });
  for (const existing of fs.readdirSync(cacheDir)) {
    if (existing.startsWith(`${extId}-`) && existing.endsWith(".vsix")) {
      fs.rmSync(path.join(cacheDir, existing), { force: true });
    }
  }
  const outPath = path.join(cacheDir, `${extId}-${meta.version || "latest"}.vsix`);
  fs.writeFileSync(outPath, buf);
  console.log(`Cached ${extId} (${buf.length} bytes) -> ${outPath}`);
}

async function main() {
  const { pack, ext, platform, dryRun } = parseArgs(process.argv.slice(2));
  if (ext) {
    await fetchExtension(ext.trim(), platform, dryRun);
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
    await fetchExtension(extId, platform, dryRun);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
