import crypto from "node:crypto";

export const RELEASE_REPO = "T4VN/VibeCode-Studio";
export const UPDATE_BRANCH = "desktop-updates";
export const UPDATE_QUALITY = "stable";
export const MAX_REVISION = 9999;

/**
 * Vibecode ships several builds on top of one VSCodium release, and the built-in updater only
 * offers a build whose version is higher than the installed one. product.json `version` is also
 * the VS Code API version that extensions are checked against, so it must stay `x.y.z` digits:
 * the revision is appended to the patch number (1.143.17232 + revision 42 -> 1.143.172320042).
 */
export function computeReleaseVersion(upstreamVersion, revision) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(upstreamVersion));
  if (!match) {
    throw new Error(`Unexpected VSCodium version "${upstreamVersion}" (expected x.y.z).`);
  }
  if (revision === undefined || revision === null || revision === "") return upstreamVersion;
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

/** Windows file versions are limited to four 16-bit numbers, so split the revision back out. */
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

export const assetNames = {
  windowsSetup: (version) => `Vibecode-Studio-Setup-x64-${version}.exe`,
  linuxDeb: (version) => `Vibecode-Studio-linux-x64-${version}.deb`,
  macDmg: (arch, version) => `Vibecode-Studio-macOS-${arch}-${version}.dmg`,
  macZip: (arch, version) => `Vibecode-Studio-darwin-${arch}-${version}.zip`,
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
