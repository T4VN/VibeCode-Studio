import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFeedManifest, feedEntries, UPDATE_QUALITY } from "./lib/release.mjs";

/**
 * Writes the `latest.json` files that installed apps poll. Platforms without an asset in this
 * release keep their previous feed, so they are never pointed at a missing download.
 */
export function writeUpdateFeed({ assetsDir, feedDir, version, timestamp }) {
  const written = [];
  for (const { feed, asset } of feedEntries(version)) {
    const assetPath = path.join(assetsDir, asset);
    if (!fs.existsSync(assetPath)) continue;
    const sha256 = crypto.createHash("sha256").update(fs.readFileSync(assetPath)).digest("hex");
    const target = path.join(feedDir, UPDATE_QUALITY, feed, "latest.json");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const manifest = buildFeedManifest({ version, asset, sha256, timestamp });
    fs.writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`);
    written.push(feed);
  }
  if (written.length === 0) throw new Error(`No release assets for ${version} found in ${assetsDir}.`);
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [assetsDir, feedDir, version] = process.argv.slice(2);
  if (!version) throw new Error("Usage: release-feed.mjs <assets-dir> <feed-dir> <version>");
  const written = writeUpdateFeed({ assetsDir, feedDir, version, timestamp: Date.now() });
  console.log(`Updated feeds: ${written.join(", ")}`);
}
