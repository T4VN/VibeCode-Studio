import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assetNames } from "./lib/release.mjs";

const DESKTOP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_MSIX_IDENTITY_NAME = "T4VN.VibecodeStudio";
export const DEFAULT_MSIX_PUBLISHER = "CN=T4VN";
export const DEFAULT_MSIX_DISPLAY_NAME = "Vibecode Studio";
export const DEFAULT_MSIX_PUBLISHER_DISPLAY_NAME = "T4VN";

/** Converts a strict `major.minor.patch` semver string into a 4-part MSIX version (`x.y.z.0`). */
export function toMsixVersion(semver) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(semver ?? "").trim());
  if (!match) {
    throw new Error(`Invalid semver "${semver}" for MSIX version (expected numeric major.minor.patch).`);
  }
  const parts = match.slice(1).map(Number);
  for (const part of parts) {
    if (!Number.isInteger(part) || part < 0 || part > 65535) {
      throw new Error(`MSIX version component out of range (0..65535) in "${semver}".`);
    }
  }
  return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
}

/**
 * Returns a shallow clone of `product.json` with `updateUrl` removed so Microsoft Store
 * `.msix` builds rely exclusively on Microsoft Store updates while keeping `quality` intact.
 */
export function stripStoreSelfUpdate(productJson) {
  const next = { ...productJson };
  delete next.updateUrl;
  return next;
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** Renders `AppxManifest.xml.template` with XML-escaped values and ensures no placeholder remains. */
export function renderAppxManifest(template, opts = {}) {
  const values = {
    IDENTITY_NAME: opts.identityName || DEFAULT_MSIX_IDENTITY_NAME,
    PUBLISHER: opts.publisher || DEFAULT_MSIX_PUBLISHER,
    MSIX_VERSION: opts.msixVersion ?? toMsixVersion(opts.version),
    DISPLAY_NAME: opts.displayName || DEFAULT_MSIX_DISPLAY_NAME,
    PUBLISHER_DISPLAY_NAME: opts.publisherDisplayName || DEFAULT_MSIX_PUBLISHER_DISPLAY_NAME,
  };

  let rendered = String(template);
  for (const [key, value] of Object.entries(values)) {
    rendered = rendered.replaceAll(`{{${key}}}`, escapeXml(value));
  }

  const leftover = rendered.match(/\{\{[^}]+\}\}/);
  if (leftover) {
    throw new Error(`Unreplaced placeholder in AppxManifest.xml: ${leftover[0]}`);
  }
  return rendered;
}

function compareSdkVersionsDesc(a, b) {
  const aParts = a.split(".").map(Number);
  const bParts = b.split(".").map(Number);
  const len = Math.max(aParts.length, bParts.length);
  for (let i = 0; i < len; i++) {
    const diff = (bParts[i] || 0) - (aParts[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Locates `makeappx.exe` on `PATH` or under `C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe`
 * (sorting highest Windows SDK version first). Returns `null` when unavailable.
 */
export function findMakeAppx({ env = process.env, kitsRoot } = {}) {
  const pathEntries = String(env.PATH || env.Path || "")
    .split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  for (const dir of pathEntries) {
    const candidate = path.join(dir, "makeappx.exe");
    if (fs.existsSync(candidate)) return candidate;
  }

  const sdkBinRoot =
    kitsRoot ??
    path.join(env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Windows Kits", "10", "bin");
  if (!fs.existsSync(sdkBinRoot)) return null;

  const sdkDirs = fs
    .readdirSync(sdkBinRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d+(?:\.\d+)+$/.test(entry.name))
    .map((entry) => entry.name)
    .sort(compareSdkVersionsDesc);

  for (const sdkVersion of sdkDirs) {
    const candidate = path.join(sdkBinRoot, sdkVersion, "x64", "makeappx.exe");
    if (fs.existsSync(candidate)) return candidate;
  }

  const fallback = path.join(sdkBinRoot, "x64", "makeappx.exe");
  return fs.existsSync(fallback) ? fallback : null;
}

/** Packages an assembled `win32-x64` desktop folder into a Microsoft Store `.msix` archive. */
export function buildWindowsMsix({
  appDir,
  outDir,
  stageDir = path.join(DESKTOP_DIR, "out-distro", "msix-stage-x64"),
  identityName,
  publisher,
  displayName,
  publisherDisplayName,
} = {}) {
  const productPath = path.join(appDir, "resources", "app", "product.json");
  if (!fs.existsSync(appDir) || !fs.existsSync(productPath)) {
    throw new Error(
      `Assembled win32-x64 app not found at "${appDir}". Run "npm run build:desktop" first.`,
    );
  }

  const makeAppx = findMakeAppx();
  if (!makeAppx) {
    throw new Error(
      "Windows SDK makeappx.exe was not found on PATH or under Windows Kits\\10\\bin\\*\\x64\\. " +
        "Install the Windows 10/11 SDK (App Certification Kit / MSIX Packaging Tools) to build .msix packages.",
    );
  }

  const product = JSON.parse(fs.readFileSync(productPath, "utf8"));
  const msixVersion = toMsixVersion(product.version);
  const templatePath = path.join(DESKTOP_DIR, "windows", "AppxManifest.xml.template");
  const assetsSrcDir = path.join(DESKTOP_DIR, "windows", "msix-assets");
  const manifestXml = renderAppxManifest(fs.readFileSync(templatePath, "utf8"), {
    identityName,
    publisher,
    msixVersion,
    displayName,
    publisherDisplayName,
  });

  const outFile = path.join(outDir, assetNames.windowsMsix(product.version));
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    const stagedAppDir = path.join(stageDir, "app");
    fs.cpSync(appDir, stagedAppDir, { recursive: true });

    const stagedProductPath = path.join(stagedAppDir, "resources", "app", "product.json");
    const storeProduct = stripStoreSelfUpdate(product);
    fs.writeFileSync(stagedProductPath, `${JSON.stringify(storeProduct, null, 2)}\n`, "utf8");

    const stagedAssetsDir = path.join(stageDir, "Assets");
    fs.mkdirSync(stagedAssetsDir, { recursive: true });
    for (const file of fs.readdirSync(assetsSrcDir)) {
      if (!file.endsWith(".png")) continue;
      fs.copyFileSync(path.join(assetsSrcDir, file), path.join(stagedAssetsDir, file));
    }

    fs.writeFileSync(path.join(stageDir, "AppxManifest.xml"), manifestXml, "utf8");
    fs.mkdirSync(outDir, { recursive: true });

    execFileSync(makeAppx, ["pack", "/v", "/o", "/d", stageDir, "/p", outFile], {
      stdio: "inherit",
    });
    return outFile;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function main() {
  if (process.platform !== "win32") {
    throw new Error("The Windows Microsoft Store .msix package can only be built on Windows.");
  }
  const appDir = path.join(DESKTOP_DIR, "out-distro", "win32-x64");
  const outDir = path.join(DESKTOP_DIR, "out-distro", "release");
  const envOrDefault = (value, fallback) => (value && value.trim() ? value.trim() : fallback);
  const outFile = buildWindowsMsix({
    appDir,
    outDir,
    identityName: envOrDefault(process.env.MSIX_IDENTITY_NAME, DEFAULT_MSIX_IDENTITY_NAME),
    publisher: envOrDefault(process.env.MSIX_PUBLISHER, DEFAULT_MSIX_PUBLISHER),
    displayName: DEFAULT_MSIX_DISPLAY_NAME,
    publisherDisplayName: envOrDefault(
      process.env.MSIX_PUBLISHER_DISPLAY_NAME,
      DEFAULT_MSIX_PUBLISHER_DISPLAY_NAME,
    ),
  });
  console.log(`Packaged ${outFile}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
