import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

export const RELEASE_REPO = "T4VN/VibeCode-Studio";
export const UPDATE_BRANCH = "desktop-updates";
export const UPDATE_QUALITY = "stable";
export const MAX_REVISION = 9999;

/** Reads the unified Vibecode Studio App + Extension version from root package.json. */
export function readAppVersion(rootDir = REPO_ROOT) {
  const pkgPath = path.join(rootDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8").replace(/^\uFEFF/, ""));
  const version = String(pkg.version ?? "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Unexpected root package.json version "${version}" (expected x.y.z).`);
  }
  return version;
}

export const APP_VERSION = readAppVersion();

/**
 * Returns the desktop release version (`x.y.z`). By default (`revision` omitted), returns
 * `baseVersion` directly so Vibecode Studio Desktop and the VS Code extension share the exact
 * same `1.0.1` / `1.0.2` / `1.1.0` version while `product.vscodeVersion` keeps the Code-OSS
 * engine version (`1.143.17232`). If an optional numeric `revision` (`1..9999`) is supplied,
 * appends it to the patch number (`1.0.1` + `42` -> `1.0.10042`).
 */
export function computeReleaseVersion(baseVersion, revision) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(baseVersion));
  if (!match) {
    throw new Error(`Unexpected release version "${baseVersion}" (expected x.y.z).`);
  }
  if (revision === undefined || revision === null || revision === "") return String(baseVersion);
  const rev = Number(revision);
  if (!Number.isInteger(rev) || rev < 1 || rev > MAX_REVISION) {
    throw new Error(`Release revision must be an integer from 1 to ${MAX_REVISION}, got "${revision}".`);
  }
  const [, major, minor, patch] = match;
  return `${major}.${minor}.${Number(patch) * (MAX_REVISION + 1) + rev}`;
}

export function isOlderVersion(version, other) {
  const [a, b] = [version, other].map((v) => v.split(".").map(Number));
  const at = a.findIndex((part, i) => part !== b[i]);
  return at >= 0 && a[at] < b[at];
}

/** Windows file versions are limited to four 16-bit numbers, so split large patch revisions back out. */
export function toWindowsFileVersion(releaseVersion) {
  const [major, minor, patch] = releaseVersion.split(".").map(Number);
  if (patch <= 0xffff) return `${major}.${minor}.${patch}.0`;
  const base = MAX_REVISION + 1;
  return `${major}.${minor}.${Math.floor(patch / base)}.${patch % base}`;
}

/** Unique per release: the Windows updater caches the downloaded installer under this ID. */
export function releaseId(releaseVersion) {
  return crypto.createHash("sha1").update(`vibecode-${releaseVersion}`).digest("hex");
}

export const releaseTag = (version) => `desktop-v${version}`;

export function suggestNextPatchVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  if (!match) return "1.0.2";
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

export const assetNames = {
  windowsSetup: (version) => `Vibecode-Studio-Setup-x64-${version}.exe`,
  windowsMsix: (version) => `Vibecode-Studio-Store-x64-${version}.msix`,
  linuxDeb: (version) => `Vibecode-Studio-linux-x64-${version}.deb`,
  macDmg: (arch, version) => `Vibecode-Studio-macOS-${arch}-${version}.dmg`,
  macZip: (arch, version) => `Vibecode-Studio-darwin-${arch}-${version}.zip`,
  vsix: (version) => `vibecode-studio-${version}.vsix`,
};

/** Maps each release asset to the feed path requested by the updater inside the app. */
export function feedEntries(version) {
  return [
    { feed: "win32/x64/user", asset: assetNames.windowsSetup(version) },
    { feed: "darwin/arm64", asset: assetNames.macZip("arm64", version) },
    { feed: "darwin/x64", asset: assetNames.macZip("x64", version) },
    { feed: "linux/x64", asset: assetNames.linuxDeb(version) },
  ];
}

export function buildFeedManifest({ version, asset, sha256, timestamp }) {
  return {
    url: `https://github.com/${RELEASE_REPO}/releases/download/${releaseTag(version)}/${asset}`,
    name: version,
    version: releaseId(version),
    productVersion: version,
    timestamp: String(timestamp),
    sha256hash: sha256,
  };
}
