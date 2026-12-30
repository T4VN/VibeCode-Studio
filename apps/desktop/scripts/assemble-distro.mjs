import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { MAC_APP_NAME, rebrandMacApp } from "./lib/macos-bundle.mjs";
import { computeReleaseVersion, readAppVersion, toWindowsFileVersion } from "./lib/release.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, "..");

const OVERRIDES_PATH = path.join(DESKTOP_DIR, "product.overrides.json");
const MANIFEST_PATH = path.join(DESKTOP_DIR, "extensions-manifest.json");
const SETTINGS_PATH = path.join(DESKTOP_DIR, "default-settings.json");
const BRANDING_DIR = path.join(DESKTOP_DIR, "branding");
const CACHE_OPENVSX_DIR = path.join(DESKTOP_DIR, ".cache", "openvsx");
const CACHE_VSCODIUM_DIR = path.join(DESKTOP_DIR, ".cache", "vscodium");
const OUT_DISTRO_DIR = path.join(DESKTOP_DIR, "out-distro");
// Windows' own tar also handles zip. Expand-Archive fails on GitHub's runners: PowerShell 7 starts this script,
// and Windows PowerShell then picks up the modules of version 7, which do not work in it.
const WINDOWS_TAR = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");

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

/**
 * Metadata that a Mac adds to zip files. macOS folds it away when it packs the app again, and then the
 * app's signature no longer matches its files.
 */
const isMacMetadata = (entryPath) => /(^|\/)(__MACOSX\/|\._)/.test(entryPath);

const PRUNABLE_PACK_VSIX_ENTRY_RE =
  /(?:\.(?:js|mjs|cjs|css|d\.ts)\.map$|(?:^|\/)(?:test|tests|__tests__|__mocks__)\/|(?:^|\/)(?:CHANGELOG|HISTORY|CONTRIBUTING)\.md$)/i;
const PRESERVED_LEGAL_FILE_RE = /(?:^|\/)(?:LICENSE|LICENCE|NOTICE|COPYING|PATENTS|ThirdPartyNotices)/i;
const KEPT_CHROMIUM_LOCALES = new Set(["en-US.pak", "en-GB.pak", "vi.pak"]);

export function shouldSkipPackVsixEntry(relPath, isBuiltin = false) {
  if (isBuiltin) return false;
  const norm = relPath.replaceAll("\\", "/");
  if (PRESERVED_LEGAL_FILE_RE.test(norm)) return false;
  return PRUNABLE_PACK_VSIX_ENTRY_RE.test(norm);
}

export function allowedPackExtensionIds(manifest) {
  return new Set(Object.values(manifest?.packs ?? {}).flat().filter(Boolean));
}

export function vsixFilenameToExtensionDirName(file) {
  return file.replace(/-(?:\d+\.\d+\.\d+.*|latest)\.vsix$/i, "");
}

export function cleanStaleBuiltinExtensions(appRoot, currentBuiltinId, allowedPackIds = null) {
  const extensionsDir = path.join(appRoot, "extensions");
  if (!fs.existsSync(extensionsDir)) return;
  for (const entry of fs.readdirSync(extensionsDir)) {
    const isLegacyVibecode = entry.startsWith("t4vn.vibecode-") && entry !== currentBuiltinId;
    const isVersionedDir = /^[^/\\]+\.[^/\\]+-\d+\.\d+\.\d+/.test(entry);
    // Built-in Code-OSS extensions have plain names without a publisher dot (except ms-vscode.*).
    const isThirdPartyPublisherDir =
      entry !== currentBuiltinId &&
      !entry.startsWith("ms-vscode.") &&
      /^[^/\\]+\.[^/\\]+$/.test(entry);
    const isRemovedPackExt =
      allowedPackIds instanceof Set && isThirdPartyPublisherDir && !allowedPackIds.has(entry);

    if (isLegacyVibecode || isVersionedDir || isRemovedPackExt) {
      fs.rmSync(path.join(extensionsDir, entry), { recursive: true, force: true });
    }
  }
}

/**
 * Strips unused Chromium UI locale packs on Windows and Linux (-44.8 MiB), keeping English and Vietnamese.
 * Never touches macOS (`darwin-*`), where `.lproj` folders live inside the signed Electron Framework bundle.
 */
export function pruneChromiumLocales(outDir, platform) {
  if (!platform.startsWith("win32-") && !platform.startsWith("linux-")) return 0;
  const localesDir = path.join(outDir, "locales");
  if (!fs.existsSync(localesDir)) return 0;
  if (!fs.existsSync(path.join(localesDir, "en-US.pak"))) {
    throw new Error(`Refusing to prune ${localesDir}: fallback en-US.pak was not found.`);
  }
  let removed = 0;
  for (const file of fs.readdirSync(localesDir)) {
    if (!file.endsWith(".pak") || KEPT_CHROMIUM_LOCALES.has(file)) continue;
    fs.rmSync(path.join(localesDir, file), { force: true });
    removed++;
  }
  return removed;
}

export function extractVsixExtensionFolder(vsixPath, destExtensionDir, isBuiltin = false) {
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
    if (!entryPath.startsWith("extension/") || isMacMetadata(entryPath)) continue;
    const rel = entryPath.slice("extension/".length);
    if (!rel || rel.includes("..")) continue;
    if (shouldSkipPackVsixEntry(rel, isBuiltin)) continue;
    const outPath = path.join(destExtensionDir, rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, data);
    if (executables.has(entryPath)) fs.chmodSync(outPath, 0o755);
  }
  return entries;
}

export function mergeProductJson(
  upstreamProduct,
  overrides,
  revision,
  { platform = "", appVersion = readAppVersion() } = {},
) {
  const vscodeVersion = upstreamProduct.vscodeVersion ?? upstreamProduct.version;
  const merged = { ...upstreamProduct, ...overrides };
  merged.linkProtectionTrustedDomains = [
    ...new Set([
      ...(upstreamProduct.linkProtectionTrustedDomains ?? []),
      ...overrides.linkProtectionTrustedDomains,
    ]),
  ];
  if (vscodeVersion) {
    merged.vscodeVersion = vscodeVersion;
  }
  merged.version = computeReleaseVersion(appVersion, revision);
  for (const key of ["telemetryOptInUrl", "aiConfig", "sendASmile", "reportIssueUrl"]) {
    delete merged[key];
  }
  merged.enableTelemetry = false;
  // On Linux the Update button opens this page. Without it, the button downloads the new .deb itself.
  if (platform.startsWith("linux-")) merged.downloadUrl = "";
  return merged;
}

function patchAppPackageJson(packageJsonPath, appVersion) {
  if (!fs.existsSync(packageJsonPath)) return;
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8").replace(/^\uFEFF/, ""));
  pkg.name = "Vibecode";
  pkg.productName = "Vibecode Studio";
  pkg.desktopName = "vibecode.desktop";
  if (appVersion) pkg.version = appVersion;
  fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
}

function normalizeBuiltinThemeId(themeName) {
  if (themeName === "Default Dark Modern") return "Dark Modern";
  if (themeName === "Default Light Modern") return "Light Modern";
  return themeName;
}

/**
 * The app never reads default-settings.json itself. The colours reach it as defaults of the built-in extension,
 * set only here so that installing the extension in another editor does not recolour that editor.
 * The short name is what the app shows, for example in "Sign in with T4VN to use Vibecode".
 */
function applyBuiltinDefaults(extensionDir, settings) {
  const packageJsonPath = path.join(extensionDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8").replace(/^\uFEFF/, ""));
  pkg.displayName = "Vibecode";
  const desktopDefaults = Object.fromEntries(
    Object.entries(settings ?? {}).filter(([k]) => !k.startsWith("vibecode.") && k !== "telemetry.telemetryLevel"),
  );
  const existingDefaults = { ...(pkg.contributes?.configurationDefaults ?? {}) };
  delete existingDefaults["telemetry.telemetryLevel"];
  const configuredTheme = normalizeBuiltinThemeId(
    desktopDefaults["workbench.colorTheme"] ?? existingDefaults["workbench.colorTheme"],
  );
  pkg.contributes.configurationDefaults = {
    ...existingDefaults,
    ...desktopDefaults,
    ...(configuredTheme ? { "workbench.colorTheme": configuredTheme } : {}),
  };
  fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
}

/**
 * Bakes Vibecode's Dark Modern and Light Modern color customizations directly into theme-defaults so
 * synchronous theme loading paints Vibecode Forest Emerald on frame 1 instead of flashing VS Code Blue (#0078D4).
 */
export function rebrandDefaultThemes(appRoot, settings) {
  const customizations = settings?.["workbench.colorCustomizations"] ?? {};
  const themeTargets = [
    ["dark_modern.json", customizations["[*Dark Modern]"]],
    ["light_modern.json", customizations["[*Light Modern]"]],
  ];

  for (const [fileName, overrides] of themeTargets) {
    if (!overrides || typeof overrides !== "object") {
      throw new Error(`default-settings.json is missing workbench.colorCustomizations for ${fileName}.`);
    }
    const themePath = path.join(appRoot, "extensions", "theme-defaults", "themes", fileName);
    if (!fs.existsSync(themePath)) {
      throw new Error(`Built-in theme file not found: ${themePath}`);
    }
    const theme = JSON.parse(fs.readFileSync(themePath, "utf8").replace(/^\uFEFF/, ""));
    theme.colors = { ...(theme.colors ?? {}), ...overrides };
    fs.writeFileSync(themePath, JSON.stringify(theme, null, 2) + "\n", "utf8");
  }
}

function parseFlatStringObject(literal) {
  const out = {};
  const pairRe = /(?:"([^"]+)"|([A-Za-z_$][A-Za-z0-9_$]*)):("[^"]*")/g;
  let match;
  while ((match = pairRe.exec(literal)) !== null) {
    const key = match[1] ?? match[2];
    out[key] = JSON.parse(match[3]);
  }
  return out;
}

/**
 * Aligns Electron's cold-boot BrowserWindow background, renderer splash fallback, and WorkbenchThemeService's
 * synchronous pre-extension color maps with Vibecode Forest Emerald so cold and warm startups never flash VS Code Blue.
 */
export function rebrandInitialThemeSplash(appRoot, settings) {
  const customizations = settings?.["workbench.colorCustomizations"] ?? {};
  const darkOverrides = customizations["[*Dark Modern]"];
  const lightOverrides = customizations["[*Light Modern]"];
  if (!darkOverrides || !lightOverrides) {
    throw new Error("default-settings.json is missing [*Dark Modern] or [*Light Modern] colorCustomizations.");
  }
  const darkBg = darkOverrides["editor.background"] ?? "#191919";

  const mainImplPath = path.join(appRoot, "out", "mainImpl.js");
  if (fs.existsSync(mainImplPath)) {
    const mainImpl = fs.readFileSync(mainImplPath, "utf8");
    const bgRe =
      /(="[#0-9A-Fa-f]{7}",[A-Za-z0-9_$]+=")#[0-9A-Fa-f]{6}(",[A-Za-z0-9_$]+="#000000",[A-Za-z0-9_$]+="#FFFFFF",[A-Za-z0-9_$]+="theme",[A-Za-z0-9_$]+="themeBackground",[A-Za-z0-9_$]+="windowSplash")/;
    if (!bgRe.test(mainImpl)) {
      throw new Error("Could not locate cold-boot dark background color in out/mainImpl.js.");
    }
    fs.writeFileSync(mainImplPath, mainImpl.replace(bgRe, `$1${darkBg}$2`), "utf8");
  }

  const workbenchBootstrapRel = "vs/code/electron-browser/workbench/workbench.js";
  if (fs.existsSync(path.join(appRoot, "out", workbenchBootstrapRel))) {
    patchCheckedFile(appRoot, workbenchBootstrapRel, (text) => {
      const splashRe = /(\([A-Za-z0-9_$]+="vs-dark",[A-Za-z0-9_$]+=")#[0-9A-Fa-f]{6}(",[A-Za-z0-9_$]+="#CCCCCC"\))/;
      if (!splashRe.test(text)) {
        throw new Error("Could not locate cold-boot vs-dark splash background in workbench.js.");
      }
      return text.replace(splashRe, `$1${darkBg}$2`);
    });
  }

  const workbenchMainRel = "vs/workbench/workbench.desktop.main.js";
  if (fs.existsSync(path.join(appRoot, "out", workbenchMainRel))) {
    patchCheckedFile(appRoot, workbenchMainRel, (text) => {
      const enumRe =
        /(\.COLOR_THEME_DARK=)"(?:Dark 2026|Dark Modern)"(,[A-Za-z0-9_$]+\.COLOR_THEME_LIGHT=)"(?:Light 2026|Light Modern)"/;
      if (!enumRe.test(text)) {
        throw new Error("Could not locate COLOR_THEME_DARK/COLOR_THEME_LIGHT defaults in workbench.desktop.main.js.");
      }
      const withThemeDefaults = text.replace(enumRe, '$1"Dark Modern"$2"Light Modern"');

      const initialMapsRe =
        /(var [A-Za-z0-9_$]+=)(\{"actionBar\.toggledBackground":[^{}]+\})(,[A-Za-z0-9_$]+=)(\{"actionBar\.toggledBackground":[^{}]+\})/;
      const mapMatch = initialMapsRe.exec(withThemeDefaults);
      if (!mapMatch) {
        throw new Error("Could not locate initial unloaded theme color maps in workbench.desktop.main.js.");
      }
      const mergedDark = { ...parseFlatStringObject(mapMatch[2]), ...darkOverrides };
      const mergedLight = { ...parseFlatStringObject(mapMatch[4]), ...lightOverrides };
      return withThemeDefaults.replace(
        initialMapsRe,
        () => `${mapMatch[1]}${JSON.stringify(mergedDark)}${mapMatch[3]}${JSON.stringify(mergedLight)}`,
      );
    });
  }
}

/** Replaces the VSCodium icon and editor watermark, and turns the blue file icons emerald. */
function rebrandWorkbenchArt(appRoot) {
  const mark = fs.readFileSync(path.join(BRANDING_DIR, "mark.svg"), "utf8");
  const art = {
    "code-icon.svg": "#38a872",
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
  fs.writeFileSync(setiPath, seti.replaceAll("#519aba", "#4cc38a").replaceAll("#498ba7", "#186f47"));
}

/** Changes a file on the app's integrity list, together with its checksum. */
function patchCheckedFile(appRoot, name, change) {
  const file = path.join(appRoot, "out", name);
  const text = change(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, text, "utf8");

  const productPath = path.join(appRoot, "product.json");
  const product = JSON.parse(fs.readFileSync(productPath, "utf8").replace(/^\uFEFF/, ""));
  if (!product.checksums?.[name]) throw new Error(`product.json has no checksum for ${name}.`);
  product.checksums[name] = crypto.createHash("sha256").update(Buffer.from(text, "utf8")).digest("base64").replace(/=+$/, "");
  fs.writeFileSync(productPath, JSON.stringify(product, null, 2) + "\n", "utf8");
}

function patchEngineChecksInBundle(text, label, { expectDirectArgs, expectWorkbenchServices }) {
  const productVersionObjRe =
    /\{version:(?:this\.productService\.vscodeVersion\|\|)?this\.productService\.version,date:this\.productService\.date\}/g;
  if (!productVersionObjRe.test(text)) {
    throw new Error(`Could not locate IProductVersion literal in ${label}.`);
  }
  let out = text.replace(
    productVersionObjRe,
    "{version:this.productService.vscodeVersion||this.productService.version,date:this.productService.date}",
  );

  if (expectDirectArgs) {
    const directEngineArgsRe =
      /,(?:this\.productService\.vscodeVersion\|\|)?this\.productService\.version,this\.productService\.date\)/g;
    if (!directEngineArgsRe.test(out)) {
      throw new Error(`Could not locate direct isEngineValid arguments in ${label}.`);
    }
    out = out.replace(
      directEngineArgsRe,
      ",this.productService.vscodeVersion||this.productService.version,this.productService.date)",
    );
    out = out.replace(
      /\(3275,null,([A-Za-z0-9_$]+),(?:this\.productService\.vscodeVersion\|\|)?this\.productService\.version\)/g,
      "(3275,null,$1,this.productService.vscodeVersion||this.productService.version)",
    );
  }

  const marketplaceHeadersRe =
    /async function ([A-Za-z0-9_$]+)\(([A-Za-z0-9_$]+),([A-Za-z0-9_$]+),([A-Za-z0-9_$,]+)\)\{(?:\2=\3\.vscodeVersion\|\|\2;)?(let [A-Za-z0-9_$]+=\{"X-Market-Client-Id":`VSCode \$\{\2\}`)/;
  if (!marketplaceHeadersRe.test(out)) {
    throw new Error(`Could not locate marketplace client headers in ${label}.`);
  }
  out = out.replace(marketplaceHeadersRe, "async function $1($2,$3,$4){$2=$3.vscodeVersion||$2;$5");

  if (expectWorkbenchServices) {
    const updateVersionRe =
      /(getProductUpdateVersion\(\)\{switch\(this\.updateService\.state\.type\)\{case"available for download":case"downloaded":case"updating":case"ready":\{let [A-Za-z0-9_$]+=this\.updateService\.state\.update\.)(?:productVersion|vscodeVersion);/;
    if (!updateVersionRe.test(out)) {
      throw new Error(`Could not locate ExtensionsWorkbenchService.getProductUpdateVersion in ${label}.`);
    }
    out = out.replace(updateVersionRe, "$1vscodeVersion;");

    const initDataRe =
      /\{commit:this\._productService\.commit,version:(?:this\._productService\.vscodeVersion\|\|)?this\._productService\.version,quality:this\._productService\.quality/g;
    if (!initDataRe.test(out)) {
      throw new Error(`Could not locate IExtensionHostInitData version in ${label}.`);
    }
    out = out.replace(
      initDataRe,
      "{commit:this._productService.commit,version:this._productService.vscodeVersion||this._productService.version,quality:this._productService.quality",
    );
  }

  return out;
}

function patchExtensionHostApiVersion(text, label) {
  const apiVerRe =
    /return\{version:(?:\(([A-Za-z0-9_$]+)\.vscodeVersion\|\|\1\.version\)|([A-Za-z0-9_$]+)\.version)(\.replace\(\/\^\(\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-5\]\)\.\*\$\/,"\$1"\),ai:)/;
  if (!apiVerRe.test(text)) {
    throw new Error(`Could not locate vscode.version API factory in ${label}.`);
  }
  return text.replace(apiVerRe, (_all, g1, g2, rest) => {
    const ident = g1 ?? g2;
    return `return{version:(${ident}.vscodeVersion||${ident}.version)${rest}`;
  });
}

/**
 * Decouples Code-OSS extension engine compatibility (`product.vscodeVersion`, e.g. `1.143.17232`)
 * from Vibecode Studio's unified product version (`product.version`, e.g. `1.0.1`), so Help -> About,
 * `vibecode --version`, installers, and the auto-updater report `1.0.1` while 100% of VS Code /
 * Open VSX extensions (`engines.vscode: "^1.90.0"`) and `vscode.version` API see `1.143.17232`.
 */
export function patchVscodeEngineCompatibility(appRoot) {
  for (const checkedRel of ["vs/workbench/workbench.desktop.main.js", "vs/sessions/sessions.desktop.main.js"]) {
    if (fs.existsSync(path.join(appRoot, "out", checkedRel))) {
      patchCheckedFile(appRoot, checkedRel, (text) =>
        patchEngineChecksInBundle(text, checkedRel, {
          expectDirectArgs: true,
          expectWorkbenchServices: true,
        }),
      );
    }
  }

  const extHostNodeRel = "vs/workbench/api/node/extensionHostProcess.js";
  if (fs.existsSync(path.join(appRoot, "out", extHostNodeRel))) {
    patchCheckedFile(appRoot, extHostNodeRel, (text) => patchExtensionHostApiVersion(text, extHostNodeRel));
  }

  const uncheckedBundles = [
    ["mainImpl.js", { expectDirectArgs: false, expectWorkbenchServices: false }],
    ["vs/code/node/cliProcessMain.js", { expectDirectArgs: true, expectWorkbenchServices: false }],
    [
      "vs/code/electron-utility/sharedProcess/sharedProcessMain.js",
      { expectDirectArgs: true, expectWorkbenchServices: false },
    ],
  ];
  for (const [rel, opts] of uncheckedBundles) {
    const full = path.join(appRoot, "out", rel);
    if (!fs.existsSync(full)) continue;
    const patched = patchEngineChecksInBundle(fs.readFileSync(full, "utf8"), rel, opts);
    fs.writeFileSync(full, patched, "utf8");
  }

  const extHostWorkerRel = "vs/workbench/api/worker/extensionHostWorkerMain.js";
  const extHostWorkerFull = path.join(appRoot, "out", extHostWorkerRel);
  if (fs.existsSync(extHostWorkerFull)) {
    fs.writeFileSync(
      extHostWorkerFull,
      patchExtensionHostApiVersion(fs.readFileSync(extHostWorkerFull, "utf8"), extHostWorkerRel),
      "utf8",
    );
  }
}

export function assertProductChecksums(appRoot) {
  const productPath = path.join(appRoot, "product.json");
  const product = JSON.parse(fs.readFileSync(productPath, "utf8").replace(/^\uFEFF/, ""));
  const entries = Object.entries(product.checksums ?? {});
  if (entries.length === 0) {
    throw new Error("product.json has no checksums entries.");
  }
  for (const [relPath, expected] of entries) {
    const full = path.join(appRoot, "out", relPath);
    if (!fs.existsSync(full)) {
      throw new Error(`Checksummed file missing from out/: ${relPath}`);
    }
    const actual = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("base64").replace(/=+$/, "");
    if (actual !== expected) {
      throw new Error(`Checksum mismatch for ${relPath}: expected ${expected}, got ${actual}`);
    }
  }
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

/**
 * The app offers a new version as soon as it is published, on every system. VSCodium waits 120 hours before it says
 * anything, which would also hold back an urgent fix, and its Linux build never looks by default.
 * When it looks (30 seconds after the start, then every hour) is the editor's own schedule.
 */
export function turnOnUpdateChecks(appRoot) {
  const product = JSON.parse(fs.readFileSync(path.join(appRoot, "product.json"), "utf8"));
  const turnOn = (text) => {
    const mode = /("update\.mode":\{type:"string",enum:\[[^\]]*\],default:)"\w+"/;
    const wait = /("update\.minReleaseAge":\{type:"integer",default:)\d+/;
    if (!mode.test(text)) throw new Error("The default of update.mode was not found.");
    if (!wait.test(text)) throw new Error("The default of update.minReleaseAge was not found.");
    return text.replace(mode, '$1"default"').replace(wait, "$10");
  };
  // The first file decides whether the app checks, the others show the setting.
  for (const name of ["mainImpl.js", "vs/workbench/workbench.desktop.main.js", "vs/sessions/sessions.desktop.main.js"]) {
    const file = path.join(appRoot, "out", name);
    if (product.checksums?.[name]) patchCheckedFile(appRoot, name, turnOn);
    else fs.writeFileSync(file, turnOn(fs.readFileSync(file, "utf8")), "utf8");
  }
}

/**
 * The editor runs in English, so it would show English command names to everyone. On a Vietnamese computer the
 * built-in extensions are read in Vietnamese instead. The language is part of the editor's cache key, so the names
 * also change when the user changes the language of the computer.
 */
export function followSystemLanguage(appRoot) {
  const product = JSON.parse(fs.readFileSync(path.join(appRoot, "product.json"), "utf8"));
  const follow = (text) => {
    const osLocale = /\.userLocale,([\w$]+)=[\w$]+\.osLocale,/.exec(text)?.[1];
    // Parameters: location, profile, type (0 is built-in), language, ...
    const scan = /(async createExtensionScannerInput\([\w$]+,[\w$]+,([\w$]+),([\w$]+),[^)]*\)\{)(?=let )/;
    if (!osLocale) throw new Error("The language of the computer was not found in the editor.");
    if (!scan.test(text)) throw new Error("The place where the editor reads its extensions was not found.");
    return text.replace(scan, (_all, start, type, language) =>
      `${start}${type}===0&&${language}&&/^vi\\b/i.test(${osLocale})&&(${language}="vi");`);
  };
  for (const name of [
    "mainImpl.js",
    "vs/code/electron-utility/sharedProcess/sharedProcessMain.js",
    "vs/workbench/workbench.desktop.main.js",
    "vs/sessions/sessions.desktop.main.js",
  ]) {
    const file = path.join(appRoot, "out", name);
    if (product.checksums?.[name]) patchCheckedFile(appRoot, name, follow);
    else fs.writeFileSync(file, follow(fs.readFileSync(file, "utf8")), "utf8");
  }
}

const LOOK_MARKER = "/* vibecode-look */";

/**
 * Gives the whole app its look: the editor's own "Modern UI" layout turned on by default, and branding/workbench.css
 * at the end of its style sheet. Running it again replaces the earlier version, as an in-place update does.
 */
export function applyWorkbenchLook(appRoot) {
  patchCheckedFile(appRoot, "vs/workbench/workbench.desktop.main.js", (text) => {
    const turn = (source, name, before, after) => {
      const setting = new RegExp(`("${name.replaceAll(".", "\\.")}":\\{[^{}]*?default:)(${before}|${after})(?=[,}])`);
      if (!setting.test(source)) throw new Error(`The default of ${name} was not found.`);
      return source.replace(setting, `$1${after}`);
    };
    // The announcements are news about VSCodium, downloaded from its repository.
    // Core defaults workbench.startupEditor to "welcomePage" before built-in extension defaults load,
    // which would open a duplicate English Welcome tab next to Vibecode's onboarding panel.
    return turn(
      turn(
        turn(text, "workbench.experimental.modernUI", "!1", "!0"),
        "workbench.welcomePage.extraAnnouncements",
        "!0",
        "!1",
      ),
      "workbench.startupEditor",
      '"welcomePage"|"welcomePageInEmptyWorkbench"',
      '"none"',
    );
  });

  const look = fs.readFileSync(path.join(BRANDING_DIR, "workbench.css"), "utf8").replaceAll("\r\n", "\n");
  patchCheckedFile(appRoot, "vs/workbench/workbench.desktop.main.css", (css) => {
    const at = css.indexOf(LOOK_MARKER);
    return `${(at < 0 ? css : css.slice(0, at)).trimEnd()}\n${LOOK_MARKER}\n${look}`;
  });
}

/** The app's own texts call it by its name. Links to VSCodium's pages stay as they are. */
export function renameInMessages(appRoot) {
  for (const name of ["nls.messages.js", "nls.messages.json"]) {
    const file = path.join(appRoot, "out", name);
    const text = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, text.replace(/(?<![\w/.-])VSCodium(?![\w/.-]*\/)(?!\w)/g, "Vibecode Studio"));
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
  if (!mergedProduct.version || !/^\d+\.\d+\.\d+$/.test(mergedProduct.version)) {
    throw new Error(`Expected product.version to be plain x.y.z digits, got "${mergedProduct.version}".`);
  }
  if (!mergedProduct.vscodeVersion || !/^\d+\.\d+\.\d+$/.test(mergedProduct.vscodeVersion)) {
    throw new Error(`Expected product.vscodeVersion to preserve Code-OSS x.y.z version, got "${mergedProduct.vscodeVersion}".`);
  }
}

function assertBrandingAssets() {
  for (const file of ["logo.svg", "mark.svg", "icon.ico", "icon.icns", "icon-128.png", "icon-256.png", "workbench.css"]) {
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
    const merged = mergeProductJson(mockUpstreamProduct, overrides, undefined);
    assertDistroInvariants(merged);
    if (merged.version !== readAppVersion() || merged.vscodeVersion !== "1.143.17232") {
      throw new Error(
        `Unexpected merged versions: version=${merged.version}, vscodeVersion=${merged.vscodeVersion}`,
      );
    }

    fs.writeFileSync(path.join(mockAppDir, "product.json"), JSON.stringify(merged, null, 2) + "\n", "utf8");
    applyBuiltinDefaults(extDest, settings);
    const patchedExtPkg = JSON.parse(fs.readFileSync(path.join(extDest, "package.json"), "utf8"));
    if (
      "telemetry.telemetryLevel" in (patchedExtPkg.contributes?.configurationDefaults ?? {}) ||
      patchedExtPkg.contributes?.configurationDefaults?.["workbench.colorTheme"] !== "Dark Modern"
    ) {
      throw new Error("applyBuiltinDefaults failed to inject default-settings.json into built-in extension.");
    }
    for (const [file, name] of [["package.nls.json", /^Vibecode: Sign/], ["package.nls.vi.json", /^Vibecode: Đ/]]) {
      if (!name.test(JSON.parse(fs.readFileSync(path.join(extDest, file), "utf8"))["cmd.login"])) {
        throw new Error(`The command names in ${file} are in the wrong language.`);
      }
    }
    if (!fs.existsSync(path.join(extDest, "dist", "extension.cjs"))) {
      throw new Error("Extracted extension missing dist/extension.cjs.");
    }

    const mockThemesDir = path.join(mockAppDir, "extensions", "theme-defaults", "themes");
    fs.mkdirSync(mockThemesDir, { recursive: true });
    fs.writeFileSync(
      path.join(mockThemesDir, "dark_modern.json"),
      JSON.stringify({
        name: "Dark Modern",
        colors: {
          "activityBar.activeBorder": "#0078D4",
          "activityBar.background": "#181818",
          "button.background": "#0078D4",
          "editor.background": "#1F1F1F",
          "focusBorder": "#0078D4",
          "sideBar.background": "#181818",
          "textLink.foreground": "#4daafc",
        },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(mockThemesDir, "light_modern.json"),
      JSON.stringify({
        name: "Light Modern",
        colors: {
          "activityBar.activeBorder": "#005FB8",
          "button.background": "#005FB8",
          "editor.background": "#FFFFFF",
          "focusBorder": "#005FB8",
        },
      }),
      "utf8",
    );
    rebrandDefaultThemes(mockAppDir, settings);

    const darkBuf = fs.readFileSync(path.join(mockThemesDir, "dark_modern.json"));
    const lightBuf = fs.readFileSync(path.join(mockThemesDir, "light_modern.json"));
    if (darkBuf[0] !== 0x7b || lightBuf[0] !== 0x7b) {
      throw new Error("Rebranded theme JSON files must not carry a UTF-8 BOM.");
    }
    const darkRebranded = JSON.parse(darkBuf.toString("utf8"));
    const lightRebranded = JSON.parse(lightBuf.toString("utf8"));
    if (
      darkRebranded.colors["button.background"] !== "#1d7d4f" ||
      darkRebranded.colors["modernActivityBar.background"] !== "#25292a" ||
      darkRebranded.colors["editor.background"] !== "#191919" ||
      darkRebranded.colors["sideBar.background"] !== "#202020" ||
      JSON.stringify(darkRebranded.colors).toLowerCase().includes("#0078d4")
    ) {
      throw new Error("dark_modern.json was not rebranded from #0078D4 to Vibecode Forest Emerald (#1d7d4f).");
    }
    if (
      lightRebranded.colors["button.background"] !== "#186f47" ||
      lightRebranded.colors["modernActivityBar.background"] !== "#d4ded9" ||
      JSON.stringify(lightRebranded.colors).toLowerCase().includes("#005fb8")
    ) {
      throw new Error("light_modern.json was not rebranded from #005FB8 to Vibecode Forest Emerald (#186f47).");
    }

    console.log(
      `Distro verify passed: ${entries.size} VSIX entries unpacked, product.json merged (.vibecode / Vibecode Studio), PE stripper verified, branding & default themes verified.`,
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

async function rebrandWindowsDistro(outDir, appVersion) {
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
      ...(appVersion
        ? {
            "file-version": toWindowsFileVersion(appVersion),
            "product-version": appVersion,
          }
        : {}),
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

function verifyHostCliVersion(outDir, platform, expectedVersion) {
  if (platform !== `${process.platform}-${process.arch}`) return;
  const tempUserDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-cli-ud-"));
  const tempExtDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-cli-ext-"));
  try {
    const cliArgs = ["--user-data-dir", tempUserDir, "--extensions-dir", tempExtDir, "--version"];
    let rawOut;
    if (platform.startsWith("win32-")) {
      rawOut = execFileSync("cmd.exe", ["/c", path.join(outDir, "bin", "vibecode.cmd"), ...cliArgs], {
        encoding: "utf8",
      });
    } else {
      const binDir = platform.startsWith("darwin-")
        ? path.join(outDir, `${MAC_APP_NAME}.app`, "Contents", "Resources", "app", "bin")
        : path.join(outDir, "bin");
      rawOut = execFileSync(path.join(binDir, "vibecode"), cliArgs, { encoding: "utf8" });
    }
    process.stdout.write(rawOut);
    if (expectedVersion) {
      const firstLine = rawOut.trim().split(/\r?\n/)[0]?.trim();
      if (firstLine !== expectedVersion) {
        throw new Error(`Expected \`vibecode --version\` to print "${expectedVersion}", got "${firstLine}".`);
      }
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
      execFileSync(WINDOWS_TAR, ["-xf", archivePath, "-C", outDir], { stdio: "inherit" });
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
  const revision = process.env.VIBECODE_REVISION;
  const merged = mergeProductJson(upstreamProduct, overrides, revision, { platform });
  assertDistroInvariants(merged);
  fs.writeFileSync(productPath, JSON.stringify(merged, null, 2) + "\n", "utf8");
  patchAppPackageJson(path.join(appRoot, "package.json"), merged.version);

  const builtin = manifest.builtin[0];
  const vsixPath = path.resolve(DESKTOP_DIR, builtin.vsixPath);
  const allowedPacks = allowedPackExtensionIds(manifest);
  cleanStaleBuiltinExtensions(appRoot, builtin.id, allowedPacks);
  const builtinDir = path.join(appRoot, "extensions", builtin.id);
  fs.rmSync(builtinDir, { recursive: true, force: true });
  extractVsixExtensionFolder(vsixPath, builtinDir, true);
  applyBuiltinDefaults(builtinDir, settings);
  rebrandDefaultThemes(appRoot, settings);
  rebrandInitialThemeSplash(appRoot, settings);
  rebrandWorkbenchArt(appRoot);
  if (!inPlaceHotUpdate) {
    hideSignInCount(appRoot);
    closeSecondarySideBar(appRoot);
    turnOnUpdateChecks(appRoot);
    followSystemLanguage(appRoot);
  }
  applyWorkbenchLook(appRoot);
  patchVscodeEngineCompatibility(appRoot);
  renameInMessages(appRoot);
  assertProductChecksums(appRoot);

  const platformVsixDir = path.join(CACHE_OPENVSX_DIR, platform);
  const vsixDir = fs.existsSync(platformVsixDir) ? platformVsixDir : CACHE_OPENVSX_DIR;
  if (fs.existsSync(vsixDir)) {
    const latestVsixByExt = new Map();
    for (const file of fs.readdirSync(vsixDir)) {
      if (!file.endsWith(".vsix")) continue;
      const extDirName = vsixFilenameToExtensionDirName(file);
      if (!allowedPacks.has(extDirName)) continue;
      const fullPath = path.join(vsixDir, file);
      const mtimeMs = fs.statSync(fullPath).mtimeMs;
      const prev = latestVsixByExt.get(extDirName);
      if (!prev || mtimeMs >= prev.mtimeMs) {
        latestVsixByExt.set(extDirName, { fullPath, mtimeMs });
      }
    }
    for (const [extDirName, { fullPath }] of latestVsixByExt.entries()) {
      const destExtDir = path.join(appRoot, "extensions", extDirName);
      fs.rmSync(destExtDir, { recursive: true, force: true });
      extractVsixExtensionFolder(fullPath, destExtDir, false);
    }
  }

  const brandingDest = path.join(appRoot, "vibecode-branding");
  fs.mkdirSync(brandingDest, { recursive: true });
  for (const file of ["logo.svg", "icon.ico", "icon-128.png", "icon-256.png"]) {
    fs.copyFileSync(path.join(BRANDING_DIR, file), path.join(brandingDest, file));
  }

  fs.writeFileSync(path.join(outDir, "default-settings.json"), JSON.stringify(settings, null, 2));
  pruneChromiumLocales(outDir, platform);

  if (inPlaceHotUpdate) {
    console.log(
      "Updated built-in extensions in-place (Vibecode.exe is currently running - press Ctrl+Shift+P -> Developer: Reload Window inside Vibecode Studio to load new UI)",
    );
    try {
      verifyHostCliVersion(outDir, platform, merged.version);
    } catch {
      // Ignore CLI check if host binary is locked during in-place update.
    }
  } else {
    if (platform.startsWith("win32-")) {
      await rebrandWindowsDistro(outDir, merged.version);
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

    verifyHostCliVersion(outDir, platform, merged.version);
  }

  if (packageZip) {
    const zipOut = path.join(OUT_DISTRO_DIR, `Vibecode-Studio-${platform}.zip`);
    fs.rmSync(zipOut, { force: true });
    if (process.platform === "win32") {
      execFileSync(WINDOWS_TAR, ["-a", "-cf", zipOut, "-C", outDir, "."], { stdio: "inherit" });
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
