import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { MAC_APP_NAME, rebrandMacApp } from "./lib/macos-bundle.mjs";
import { computeReleaseVersion } from "./lib/release.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, "..");

const OVERRIDES_PATH = path.join(DESKTOP_DIR, "product.overrides.json");
const MANIFEST_PATH = path.join(DESKTOP_DIR, "extensions-manifest.json");
const SETTINGS_PATH = path.join(DESKTOP_DIR, "default-settings.json");
const BRANDING_DIR = path.join(DESKTOP_DIR, "branding");
const CACHE_OPENVSX_DIR = path.join(DESKTOP_DIR, ".cache", "openvsx");
const CACHE_VSCODIUM_DIR = path.join(DESKTOP_DIR, ".cache", "vscodium");
const OUT_DISTRO_DIR = path.join(DESKTOP_DIR, "out-distro");

const SUPPORTED_PLATFORMS = new Set([
  "win32-x64",
  "win32-arm64",
  "darwin-arm64",
  "darwin-x64",
  "linux-x64",
  "linux-arm64",
]);

function parseArgs(argv) {
  let verify = false;
  let platform = null;
  let packageZip = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--verify") {
      verify = true;
    } else if (argv[i] === "--package-zip") {
      packageZip = true;
    } else if (argv[i] === "--platform" && argv[i + 1]) {
      const raw = argv[++i];
      platform = raw === "auto" ? `${process.platform}-${process.arch}` : raw;
    }
  }
  return { verify, platform, packageZip };
}

/**
 * Strips any stale PE Authenticode signature (IMAGE_DIRECTORY_ENTRY_SECURITY, index 4)
 * and zeroes the PE CheckSum so a rebranded Windows executable won't carry an invalid
 * upstream signature after icon/version-string edits.
 */
export function stripPeAuthenticodeSignature(peBuf) {
  if (peBuf.length < 0x40 || peBuf.readUInt16LE(0) !== 0x5a4d) {
    throw new Error("Not a valid MZ/PE executable.");
  }
  const peOffset = peBuf.readUInt32LE(0x3c);
  if (peOffset + 24 > peBuf.length || peBuf.readUInt32LE(peOffset) !== 0x00004550) {
    throw new Error("Invalid PE signature offset.");
  }

  const optHeaderOffset = peOffset + 24;
  const magic = peBuf.readUInt16LE(optHeaderOffset);
  if (magic !== 0x10b && magic !== 0x20b) {
    throw new Error(`Unsupported PE OptionalHeader magic: 0x${magic.toString(16)}`);
  }

  // CheckSum is at OptionalHeader + 64 for both PE32 and PE32+.
  const checkSumOffset = optHeaderOffset + 64;
  // DataDirectory[4] (SECURITY): PE32 starts at +96 (+32 = +128), PE32+ starts at +112 (+32 = +144).
  const numRvaOffset = optHeaderOffset + (magic === 0x20b ? 108 : 92);
  const numRvas = peBuf.readUInt32LE(numRvaOffset);
  const secDirOffset = optHeaderOffset + (magic === 0x20b ? 144 : 128);

  const out = Buffer.from(peBuf);
  out.writeUInt32LE(0, checkSumOffset);

  if (numRvas > 4 && secDirOffset + 8 <= out.length) {
    const certOffset = out.readUInt32LE(secDirOffset);
    const certSize = out.readUInt32LE(secDirOffset + 4);
    out.writeUInt32LE(0, secDirOffset);
    out.writeUInt32LE(0, secDirOffset + 4);

    if (certOffset > 0 && certSize > 0 && certOffset + certSize <= out.length) {
      return out.subarray(0, certOffset);
    }
  }
  return out;
}

function stripPeAuthenticodeSignatureFile(exePath) {
  const original = fs.readFileSync(exePath);
  const stripped = stripPeAuthenticodeSignature(original);
  if (stripped.length !== original.length || !stripped.equals(original)) {
    fs.writeFileSync(exePath, stripped);
  }
}

/**
 * Pure-Node PKZIP parser reading End-of-Central-Directory and Central Directory headers.
 * Supports Stored (method 0) and Deflate (method 8) entries.
 */
function readZipEntries(zipBuf) {
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid PKZIP archive: EOCD signature not found.");
  }

  const entryCount = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  const executables = new Set();

  let cursor = cdOffset;
  for (let idx = 0; idx < entryCount; idx++) {
    if (zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error("Invalid PKZIP Central Directory header.");
    }
    const method = zipBuf.readUInt16LE(cursor + 10);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const externalAttrs = zipBuf.readUInt32LE(cursor + 38);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);
    const name = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue;
    if (zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid local file header for ${name}`);
    }
    const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compressed = zipBuf.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) {
      data = Buffer.from(compressed);
    } else if (method === 8) {
      data = zlib.inflateRawSync(compressed);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }
    entries.set(name, data);
    // Unix archives keep file permissions in the upper half of the external attributes.
    if ((externalAttrs >>> 16) & 0o111) executables.add(name);
  }
  return { entries, executables };
}

function extractVsixExtensionFolder(vsixPath, destExtensionDir, isBuiltin = false) {
  const buf = fs.readFileSync(vsixPath);
  const { entries, executables } = readZipEntries(buf);
  const required = isBuiltin
    ? [
        "[Content_Types].xml",
        "extension.vsixmanifest",
        "extension/package.json",
        "extension/dist/extension.cjs",
        "extension/media/icon.png",
      ]
    : ["extension/package.json"];

  for (const reqEntry of required) {
    if (!entries.has(reqEntry)) {
      throw new Error(`VSIX ${path.basename(vsixPath)} missing required entry: ${reqEntry}`);
    }
  }

  for (const [entryPath, data] of entries.entries()) {
    if (!entryPath.startsWith("extension/")) continue;
    const rel = entryPath.slice("extension/".length);
    if (!rel || rel.includes("..")) continue;
    const outPath = path.join(destExtensionDir, rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, data);
    if (executables.has(entryPath)) fs.chmodSync(outPath, 0o755);
  }
  return entries;
}

function mergeProductJson(upstreamProduct, overrides, revision) {
  const merged = { ...upstreamProduct, ...overrides };
  merged.linkProtectionTrustedDomains = [
    ...new Set([
      ...(upstreamProduct.linkProtectionTrustedDomains ?? []),
      ...overrides.linkProtectionTrustedDomains,
    ]),
  ];
  if (merged.version) {
    merged.version = computeReleaseVersion(merged.version, revision);
  }
  for (const key of ["telemetryOptInUrl", "aiConfig", "sendASmile", "reportIssueUrl"]) {
    delete merged[key];
  }
  merged.enableTelemetry = false;
  return merged;
}

function patchAppPackageJson(packageJsonPath) {
  if (!fs.existsSync(packageJsonPath)) return;
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
  pkg.name = "Vibecode";
  pkg.productName = "Vibecode Studio";
  pkg.desktopName = "vibecode.desktop";
  fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2));
}

/**
 * The app never reads default-settings.json itself. The colours reach it as defaults of the built-in extension,
 * set only here so that installing the extension in another editor does not recolour that editor.
 * The short name is what the app shows, for example in "Sign in with T4VN to use Vibecode".
 */
function applyBuiltinDefaults(extensionDir, settings) {
  const packageJsonPath = path.join(extensionDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
  pkg.displayName = "Vibecode";
  const key = "workbench.colorCustomizations";
  pkg.contributes.configurationDefaults = { ...pkg.contributes.configurationDefaults, [key]: settings[key] };
  fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2));
}

/** Replaces the VSCodium icon and editor watermark, and turns the blue file icons violet. */
function rebrandWorkbenchArt(appRoot) {
  const mark = fs.readFileSync(path.join(BRANDING_DIR, "mark.svg"), "utf8");
  const art = {
    "code-icon.svg": "#8f7cff",
    "letterpress-dark.svg": "#ffffff1f",
    "letterpress-light.svg": "#0000001a",
    "letterpress-hcDark.svg": "#ffffff4d",
    "letterpress-hcLight.svg": "#0000004d",
  };
  let icons = 0;
  for (const file of fs.readdirSync(path.join(appRoot, "out"), { recursive: true })) {
    const color = art[path.basename(file)];
    if (!color) continue;
    // Overlapping branches would show through a see-through stroke, so the opacity goes on the whole drawing.
    const opacity = color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1;
    const svg = mark
      .replaceAll("currentColor", color.slice(0, 7))
      .replace("<g ", `<g opacity="${opacity.toFixed(2)}" `);
    fs.writeFileSync(path.join(appRoot, "out", file), svg);
    if (path.basename(file) === "code-icon.svg") icons++;
  }
  if (icons === 0) throw new Error("code-icon.svg was not found, so the app would keep the VSCodium icon.");

  const setiPath = path.join(appRoot, "extensions", "theme-seti", "icons", "vs-seti-icon-theme.json");
  const seti = fs.readFileSync(setiPath, "utf8");
  fs.writeFileSync(setiPath, seti.replaceAll("#519aba", "#a394ff").replaceAll("#498ba7", "#5e47db"));
}

/** Changes a file on the app's integrity list, together with its checksum. */
function patchCheckedFile(appRoot, name, change) {
  const file = path.join(appRoot, "out", name);
  const text = change(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, text);

  const productPath = path.join(appRoot, "product.json");
  const product = JSON.parse(fs.readFileSync(productPath, "utf8"));
  if (!product.checksums?.[name]) throw new Error(`product.json has no checksum for ${name}.`);
  product.checksums[name] = crypto.createHash("sha256").update(text).digest("base64").replace(/=+$/, "");
  fs.writeFileSync(productPath, JSON.stringify(product, null, 2));
}

/**
 * Nothing lives in the right side bar until the user moves something there, so it starts closed.
 * A default from the built-in extension would come too late for the first launch.
 */
function closeSecondarySideBar(appRoot) {
  patchCheckedFile(appRoot, "vs/workbench/workbench.desktop.main.js", (text) => {
    const setting = /("workbench\.secondarySideBar\.defaultVisibility":\{type:"string",enum:\[[^\]]*\],default:)"visibleInWorkspace"/;
    if (!setting.test(text)) throw new Error("The default of the secondary side bar was not found.");
    return text.replace(setting, '$1"hidden"');
  });
}

/** Signing in is optional, so the app offers it in the Accounts menu without the "1" that asks for attention. */
function hideSignInCount(appRoot) {
  patchCheckedFile(
    appRoot,
    "vs/workbench/workbench.desktop.main.css",
    (css) => `${css}\n.monaco-workbench .codicon-accounts-view-bar-icon ~ .badge{display:none!important}\n`,
  );

  for (const name of ["nls.messages.js", "nls.messages.json"]) {
    const file = path.join(appRoot, "out", name);
    const text = fs.readFileSync(file, "utf8");
    const label = "Sign in with {0} to use {1}";
    if (!text.includes(`${label} (1)`)) throw new Error(`The sign-in label was not found in ${name}.`);
    fs.writeFileSync(file, text.replaceAll(`${label} (1)`, label));
  }
}

function assertDistroInvariants(mergedProduct) {
  for (const forbidden of ["telemetryOptInUrl", "aiConfig", "sendASmile", "reportIssueUrl"]) {
    if (forbidden in mergedProduct) {
      throw new Error(`Telemetry key "${forbidden}" was not stripped from product.json.`);
    }
  }
  if (mergedProduct.enableTelemetry !== false) {
    throw new Error("enableTelemetry must be false.");
  }
  if (mergedProduct.urlProtocol !== "vibecode") {
    throw new Error(`Expected urlProtocol "vibecode", got "${mergedProduct.urlProtocol}".`);
  }
  if (mergedProduct.dataFolderName !== ".vibecode") {
    throw new Error(`Expected dataFolderName ".vibecode", got "${mergedProduct.dataFolderName}".`);
  }
  if (mergedProduct.nameLong !== "Vibecode Studio") {
    throw new Error(`Expected nameLong "Vibecode Studio", got "${mergedProduct.nameLong}".`);
  }
  if (mergedProduct.extensionsGallery?.serviceUrl !== "https://open-vsx.org/vscode/gallery") {
    throw new Error("extensionsGallery.serviceUrl must point to Open VSX.");
  }
  if (!mergedProduct.updateUrl || /vscodium/i.test(mergedProduct.updateUrl)) {
    throw new Error("updateUrl must point to the Vibecode feed, or the app would update itself to VSCodium.");
  }
}

function assertBrandingAssets() {
  for (const file of ["logo.svg", "mark.svg", "icon.ico", "icon.icns", "icon-128.png", "icon-256.png"]) {
    const full = path.join(BRANDING_DIR, file);
    if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
      throw new Error(`Missing branding asset: ${full}. Run \`npm run logo:sync\` first.`);
    }
  }
}

function testSyntheticPeStripping() {
  const pe = Buffer.alloc(0x200);
  pe.writeUInt16LE(0x5a4d, 0); // MZ
  pe.writeUInt32LE(0x80, 0x3c); // e_lfanew
  pe.writeUInt32LE(0x00004550, 0x80); // PE\0\0
  const opt = 0x80 + 24;
  pe.writeUInt16LE(0x20b, opt); // PE32+
  pe.writeUInt32LE(0x12345678, opt + 64); // CheckSum
  pe.writeUInt32LE(16, opt + 108); // NumberOfRvaAndSizes
  pe.writeUInt32LE(0x180, opt + 144); // Security dir offset
  pe.writeUInt32LE(0x80, opt + 148); // Security dir size

  const stripped = stripPeAuthenticodeSignature(pe);
  if (stripped.length !== 0x180) {
    throw new Error(`Expected stripped PE length 0x180, got 0x${stripped.length.toString(16)}`);
  }
  if (stripped.readUInt32LE(opt + 64) !== 0) {
    throw new Error("PE CheckSum was not zeroed.");
  }
  if (stripped.readUInt32LE(opt + 144) !== 0 || stripped.readUInt32LE(opt + 148) !== 0) {
    throw new Error("PE Security DataDirectory was not cleared.");
  }
}

function runVerifyMode() {
  testSyntheticPeStripping();

  const overrides = JSON.parse(fs.readFileSync(OVERRIDES_PATH, "utf8"));
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));

  if (settings["telemetry.telemetryLevel"] !== "off") {
    throw new Error("default-settings.json must set telemetry.telemetryLevel to off.");
  }
  assertBrandingAssets();

  const builtin = manifest.builtin?.[0];
  if (!builtin?.vsixPath) {
    throw new Error("extensions-manifest.json missing builtin extension.");
  }
  const vsixPath = path.resolve(DESKTOP_DIR, builtin.vsixPath);
  if (!fs.existsSync(vsixPath)) {
    throw new Error(`Missing built VSIX at ${vsixPath}. Run \`npm run build:ext\` first.`);
  }

  const tempMockRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-distro-verify-"));
  try {
    const mockAppDir = path.join(tempMockRoot, "resources", "app");
    const extDest = path.join(mockAppDir, "extensions", builtin.id);
    const entries = extractVsixExtensionFolder(vsixPath, extDest, true);

    const mockUpstreamProduct = {
      nameShort: "VSCodium",
      nameLong: "VSCodium",
      telemetryOptInUrl: "https://example.invalid/telemetry",
      aiConfig: { ariaKey: "x" },
      sendASmile: { reportIssueUrl: "x" },
      reportIssueUrl: "https://example.invalid/issues",
      updateUrl: "https://raw.githubusercontent.com/VSCodium/versions/refs/heads/master",
      version: "1.143.17232",
    };
    const merged = mergeProductJson(mockUpstreamProduct, overrides, 1);
    assertDistroInvariants(merged);

    fs.writeFileSync(path.join(mockAppDir, "product.json"), JSON.stringify(merged, null, 2));
    applyBuiltinDefaults(extDest, settings);
    if (!fs.existsSync(path.join(extDest, "dist", "extension.cjs"))) {
      throw new Error("Extracted extension missing dist/extension.cjs.");
    }

    console.log(
      `Distro verify passed: ${entries.size} VSIX entries unpacked, product.json merged (.vibecode / Vibecode Studio), PE stripper verified, branding verified.`,
    );
  } finally {
    fs.rmSync(tempMockRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function resolveVscodiumAsset(platform) {
  // Release builds pin the tag so that every platform is assembled from the same VSCodium version.
  const tag = process.env.VSCODIUM_TAG;
  const relPath = tag ? `tags/${encodeURIComponent(tag)}` : "latest";
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "vibecode-studio-builder" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const relRes = await fetch(`https://api.github.com/repos/VSCodium/vscodium/releases/${relPath}`, {
    headers,
  });
  if (!relRes.ok) {
    throw new Error(`Failed to query VSCodium releases: HTTP ${relRes.status}`);
  }
  const rel = await relRes.json();
  const assets = rel.assets || [];

  const matchers = {
    "win32-x64": (n) => n.startsWith("VSCodium-win32-x64-") && n.endsWith(".zip"),
    "win32-arm64": (n) => n.startsWith("VSCodium-win32-arm64-") && n.endsWith(".zip"),
    "darwin-arm64": (n) => n.startsWith("VSCodium-darwin-arm64-") && n.endsWith(".zip"),
    "darwin-x64": (n) => n.startsWith("VSCodium-darwin-x64-") && n.endsWith(".zip"),
    "linux-x64": (n) => n.startsWith("VSCodium-linux-x64-") && n.endsWith(".tar.gz"),
    "linux-arm64": (n) => n.startsWith("VSCodium-linux-arm64-") && n.endsWith(".tar.gz"),
  };

  const asset = assets.find((a) => matchers[platform](a.name));
  if (!asset) {
    throw new Error(`No VSCodium release asset found for platform ${platform}.`);
  }
  return asset;
}

function assertArchiveDigest(archivePath, asset) {
  if (!asset.digest?.startsWith("sha256:")) return;
  const actual = crypto.createHash("sha256").update(fs.readFileSync(archivePath)).digest("hex");
  if (actual !== asset.digest.slice("sha256:".length)) {
    throw new Error(`${asset.name} does not match its published SHA-256. Delete ${archivePath} and retry.`);
  }
}

async function rebrandWindowsDistro(outDir) {
  const oldExe = path.join(outDir, "VSCodium.exe");
  const newExe = path.join(outDir, "Vibecode.exe");
  if (fs.existsSync(oldExe)) {
    fs.renameSync(oldExe, newExe);
  }

  if (fs.existsSync(newExe)) {
    stripPeAuthenticodeSignatureFile(newExe);
    const rceditMod = await import("rcedit");
    const rcedit = rceditMod.rcedit ?? rceditMod.default ?? rceditMod;
    await rcedit(newExe, {
      icon: path.join(BRANDING_DIR, "icon.ico"),
      "version-string": {
        ProductName: "Vibecode Studio",
        FileDescription: "Vibecode Studio IDE",
        CompanyName: "T4VN",
        InternalName: "Vibecode",
        OriginalFilename: "Vibecode.exe",
        LegalCopyright: "Copyright (c) T4VN. MIT License.",
      },
    });
    stripPeAuthenticodeSignatureFile(newExe);
  }

  const oldManifest = path.join(outDir, "VSCodium.VisualElementsManifest.xml");
  const newManifest = path.join(outDir, "Vibecode.VisualElementsManifest.xml");
  if (fs.existsSync(oldManifest)) {
    const xml = fs.readFileSync(oldManifest, "utf8").replaceAll("VSCodium", "Vibecode");
    fs.writeFileSync(newManifest, xml, "utf8");
    fs.rmSync(oldManifest, { force: true });
  }

  const visualElementsDir = path.join(outDir, "resources", "VisualElements");
  if (fs.existsSync(visualElementsDir)) {
    for (const file of fs.readdirSync(visualElementsDir)) {
      if (file.endsWith(".png")) {
        fs.copyFileSync(path.join(BRANDING_DIR, "icon-128.png"), path.join(visualElementsDir, file));
      }
    }
  }

  const win32ResDir = path.join(outDir, "resources", "app", "resources", "win32");
  if (fs.existsSync(win32ResDir)) {
    for (const file of fs.readdirSync(win32ResDir)) {
      if (file.endsWith(".ico")) {
        fs.copyFileSync(path.join(BRANDING_DIR, "icon.ico"), path.join(win32ResDir, file));
      } else if (file.endsWith(".png")) {
        fs.copyFileSync(path.join(BRANDING_DIR, "icon-128.png"), path.join(win32ResDir, file));
      }
    }
  }

  const binDir = path.join(outDir, "bin");
  if (fs.existsSync(binDir)) {
    fs.rmSync(path.join(binDir, "codium.cmd"), { force: true });
    fs.rmSync(path.join(binDir, "codium"), { force: true });
    fs.writeFileSync(
      path.join(binDir, "vibecode.cmd"),
      `@echo off\r\nsetlocal\r\nset "VSCODE_DEV="\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"%~dp0..\\Vibecode.exe" "%~dp0..\\resources\\app\\out\\cli.js" %*\r\n`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(binDir, "vibecode"),
      `#!/usr/bin/env sh\nVSCODE_PATH="$(dirname "$(dirname "$(realpath "$0")")")"\nELECTRON_RUN_AS_NODE=1 "$VSCODE_PATH/Vibecode.exe" "$VSCODE_PATH/resources/app/out/cli.js" "$@"\n`,
      "utf8",
    );
  }
}

function rebrandLinuxDistro(outDir) {
  const oldBin = path.join(outDir, "codium");
  const newBin = path.join(outDir, "vibecode");
  if (fs.existsSync(oldBin)) {
    fs.renameSync(oldBin, newBin);
  }
  const linuxIcon = path.join(outDir, "resources", "app", "resources", "linux", "code.png");
  if (fs.existsSync(path.dirname(linuxIcon))) {
    fs.copyFileSync(path.join(BRANDING_DIR, "icon-256.png"), linuxIcon);
  }
  const binDir = path.join(outDir, "bin");
  if (fs.existsSync(binDir)) {
    fs.rmSync(path.join(binDir, "codium"), { force: true });
    fs.writeFileSync(
      path.join(binDir, "vibecode"),
      `#!/usr/bin/env sh\nVSCODE_PATH="$(dirname "$(dirname "$(realpath "$0")")")"\nELECTRON_RUN_AS_NODE=1 "$VSCODE_PATH/vibecode" "$VSCODE_PATH/resources/app/out/cli.js" "$@"\n`,
      "utf8",
    );
    fs.chmodSync(path.join(binDir, "vibecode"), 0o755);
  }
}

function verifyHostCliVersion(outDir, platform) {
  if (platform !== `${process.platform}-${process.arch}`) return;
  const tempUserDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-cli-ud-"));
  const tempExtDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-cli-ext-"));
  try {
    const cliArgs = ["--user-data-dir", tempUserDir, "--extensions-dir", tempExtDir, "--version"];
    if (platform.startsWith("win32-")) {
      execFileSync("cmd.exe", ["/c", path.join(outDir, "bin", "vibecode.cmd"), ...cliArgs], {
        stdio: "inherit",
      });
    } else {
      const binDir = platform.startsWith("darwin-")
        ? path.join(outDir, `${MAC_APP_NAME}.app`, "Contents", "Resources", "app", "bin")
        : path.join(outDir, "bin");
      execFileSync(path.join(binDir, "vibecode"), cliArgs, { stdio: "inherit" });
    }
  } finally {
    fs.rmSync(tempUserDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    fs.rmSync(tempExtDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function assemblePlatformDistro(platform, packageZip) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(
      `Unsupported platform "${platform}". Supported: ${Array.from(SUPPORTED_PLATFORMS).join(", ")}`,
    );
  }
  assertBrandingAssets();

  const overrides = JSON.parse(fs.readFileSync(OVERRIDES_PATH, "utf8"));
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));

  const asset = await resolveVscodiumAsset(platform);
  fs.mkdirSync(CACHE_VSCODIUM_DIR, { recursive: true });
  const archivePath = path.join(CACHE_VSCODIUM_DIR, asset.name);
  if (!fs.existsSync(archivePath)) {
    console.log(`Downloading ${asset.name}...`);
    const dl = await fetch(asset.browser_download_url);
    if (!dl.ok) throw new Error(`Download failed: HTTP ${dl.status}`);
    fs.writeFileSync(archivePath, Buffer.from(await dl.arrayBuffer()));
  }
  assertArchiveDigest(archivePath, asset);

  const outDir = path.join(OUT_DISTRO_DIR, platform);
  let inPlaceHotUpdate = false;
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? err.code : "";
    if ((code === "EBUSY" || code === "EPERM") && fs.existsSync(outDir)) {
      inPlaceHotUpdate = true;
    } else {
      throw err;
    }
  }

  if (!inPlaceHotUpdate) {
    fs.mkdirSync(outDir, { recursive: true });

    if (archivePath.endsWith(".tar.gz")) {
      execFileSync("tar", ["-xzf", archivePath, "-C", outDir], { stdio: "inherit" });
    } else if (process.platform === "win32") {
      execFileSync(
        "powershell.exe",
        ["-NoProfile", "-Command", `Expand-Archive -Path '${archivePath}' -DestinationPath '${outDir}' -Force`],
        { stdio: "inherit" },
      );
    } else {
      execFileSync("unzip", ["-q", archivePath, "-d", outDir], { stdio: "inherit" });
    }
  }

  const appRoot = platform.startsWith("darwin-")
    ? path.join(outDir, "VSCodium.app", "Contents", "Resources", "app")
    : path.join(outDir, "resources", "app");

  const productPath = path.join(appRoot, "product.json");
  const upstreamProduct = fs.existsSync(productPath)
    ? JSON.parse(fs.readFileSync(productPath, "utf8"))
    : {};
  // An in-place update reads our own product.json, where the version already has the revision.
  const revision = inPlaceHotUpdate ? undefined : process.env.VIBECODE_REVISION;
  const merged = mergeProductJson(upstreamProduct, overrides, revision);
  assertDistroInvariants(merged);
  fs.writeFileSync(productPath, JSON.stringify(merged, null, 2));
  patchAppPackageJson(path.join(appRoot, "package.json"));

  const builtin = manifest.builtin[0];
  const vsixPath = path.resolve(DESKTOP_DIR, builtin.vsixPath);
  const builtinDir = path.join(appRoot, "extensions", builtin.id);
  extractVsixExtensionFolder(vsixPath, builtinDir, true);
  applyBuiltinDefaults(builtinDir, settings);
  rebrandWorkbenchArt(appRoot);
  if (!inPlaceHotUpdate) {
    hideSignInCount(appRoot);
    closeSecondarySideBar(appRoot);
  }

  const platformVsixDir = path.join(CACHE_OPENVSX_DIR, platform);
  const vsixDir = fs.existsSync(platformVsixDir) ? platformVsixDir : CACHE_OPENVSX_DIR;
  if (fs.existsSync(vsixDir)) {
    for (const file of fs.readdirSync(vsixDir)) {
      if (!file.endsWith(".vsix")) continue;
      const extDirName = file.replace(/-[^-]+\.vsix$/, "");
      extractVsixExtensionFolder(
        path.join(vsixDir, file),
        path.join(appRoot, "extensions", extDirName),
        false,
      );
    }
  }

  const brandingDest = path.join(appRoot, "vibecode-branding");
  fs.mkdirSync(brandingDest, { recursive: true });
  for (const file of ["logo.svg", "icon.ico", "icon-128.png", "icon-256.png"]) {
    fs.copyFileSync(path.join(BRANDING_DIR, file), path.join(brandingDest, file));
  }

  fs.writeFileSync(path.join(outDir, "default-settings.json"), JSON.stringify(settings, null, 2));

  if (inPlaceHotUpdate) {
    console.log(
      "Updated built-in extensions in-place (Vibecode.exe is currently running - press Ctrl+Shift+P -> Developer: Reload Window inside Vibecode Studio to load new UI)",
    );
    try {
      verifyHostCliVersion(outDir, platform);
    } catch {
      // Ignore CLI check if host binary is locked during in-place update.
    }
  } else {
    if (platform.startsWith("win32-")) {
      await rebrandWindowsDistro(outDir);
    } else if (platform.startsWith("darwin-")) {
      const appPath = rebrandMacApp(outDir, {
        version: merged.version,
        iconPath: path.join(BRANDING_DIR, "icon.icns"),
      });
      if (process.platform === "darwin") {
        // Renaming breaks the upstream signature and Apple Silicon refuses to run unsigned code,
        // so sign ad hoc for local runs. package-macos.mjs replaces this with Developer ID.
        execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
      }
    } else {
      rebrandLinuxDistro(outDir);
    }

    verifyHostCliVersion(outDir, platform);
  }

  if (packageZip) {
    const zipOut = path.join(OUT_DISTRO_DIR, `Vibecode-Studio-${platform}.zip`);
    fs.rmSync(zipOut, { force: true });
    if (process.platform === "win32") {
      execFileSync(
        "powershell.exe",
        ["-NoProfile", "-Command", `Compress-Archive -Path '${outDir}\\*' -DestinationPath '${zipOut}' -Force`],
        { stdio: "inherit" },
      );
    } else {
      execFileSync("zip", ["-rq", zipOut, "."], { cwd: outDir, stdio: "inherit" });
    }
    console.log(`Packaged archive -> ${zipOut}`);
  }

  console.log(`Assembled standalone Vibecode Studio IDE for ${platform} -> ${outDir}`);
}

async function main() {
  const { verify, platform, packageZip } = parseArgs(process.argv.slice(2));
  if (verify) {
    runVerifyMode();
    return;
  }
  // Checking only would look like a finished build.
  if (!platform) throw new Error("Choose what to build with --platform <name|auto>, or use --verify to only check.");
  await assemblePlatformDistro(platform, packageZip);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
