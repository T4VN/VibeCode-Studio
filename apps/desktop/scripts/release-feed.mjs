import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFeedManifest, feedEntries, isOlderVersion, UPDATE_QUALITY } from "./lib/release.mjs";

/**
 * Writes the `latest.json` files that installed apps poll. Platforms without an asset in this
 * release keep their previous feed, so they are never pointed at a missing download. A feed that
 * already offers a newer version stays too, in case an old draft is published late.
 */
export function writeUpdateFeed({ assetsDir, feedDir, version, timestamp }) {
  const written = [];
  let found = 0;
  for (const { feed, asset } of feedEntries(version)) {
    const assetPath = path.join(assetsDir, asset);
    if (!fs.existsSync(assetPath)) continue;
    found++;
    const target = path.join(feedDir, UPDATE_QUALITY, feed, "latest.json");
    if (fs.existsSync(target)) {
      const { productVersion } = JSON.parse(fs.readFileSync(target, "utf8"));
      if (isOlderVersion(version, productVersion)) continue;
    }
    const sha256 = crypto.createHash("sha256").update(fs.readFileSync(assetPath)).digest("hex");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const manifest = buildFeedManifest({ version, asset, sha256, timestamp });
    fs.writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`);
    written.push(feed);
  }
  if (found === 0) throw new Error(`No release assets for ${version} found in ${assetsDir}.`);
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [assetsDir, feedDir, version] = process.argv.slice(2);
  if (!version) throw new Error("Usage: release-feed.mjs <assets-dir> <feed-dir> <version>");
  const written = writeUpdateFeed({ assetsDir, feedDir, version, timestamp: Date.now() });
  console.log(`Updated feeds: ${written.join(", ") || "none, they already offer a newer version"}`);
}
