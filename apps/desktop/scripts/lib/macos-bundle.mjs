import fs from "node:fs";
import path from "node:path";

export const MAC_APP_NAME = "Vibecode";
export const MAC_BUNDLE_ID = "com.t4vn.vibecode";
const UPSTREAM_NAME = "VSCodium";

export function setPlistString(plist, key, value) {
  const pattern = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`);
  if (!pattern.test(plist)) {
    throw new Error(`Info.plist is missing the "${key}" key.`);
  }
  return plist.replace(pattern, (_all, open, close) => `${open}${value}${close}`);
}

export function rebrandInfoPlist(plist) {
  return plist
    .replaceAll("com.vscodium", MAC_BUNDLE_ID)
    .replaceAll("<string>vscodium</string>", "<string>vibecode</string>")
    .replaceAll("Visual Studio Code", "Vibecode Studio")
    .replaceAll(UPSTREAM_NAME, MAC_APP_NAME);
}

export function rebrandMainInfoPlist(plist, version) {
  let out = rebrandInfoPlist(plist);
  out = setPlistString(out, "CFBundleDisplayName", "Vibecode Studio");
  out = setPlistString(out, "CFBundleName", MAC_APP_NAME);
  out = setPlistString(out, "CFBundleExecutable", MAC_APP_NAME);
  out = setPlistString(out, "CFBundleIconFile", `${MAC_APP_NAME}.icns`);
  out = setPlistString(out, "CFBundleShortVersionString", version);
  out = setPlistString(out, "CFBundleVersion", version);
  out = setPlistString(
    out,
    "NSHumanReadableCopyright",
    "Copyright (c) T4VN. Based on VSCodium / Code-OSS (MIT License).",
  );
  // CFBundleIconName points at a compiled asset catalog, which would win over our .icns file.
  return out.replace(/\s*<key>CFBundleIconName<\/key>\s*<string>[^<]*<\/string>/, "");
}

/**
 * Renames VSCodium.app to Vibecode.app. Electron starts its helper processes from
 * `<CFBundleName> Helper*.app`, so the bundle name, executables and helper bundles must all be
 * renamed together or the app fails to launch. This invalidates the upstream signature: the
 * bundle has to be re-signed afterwards (see package-macos.mjs).
 */
export function rebrandMacApp(outDir, { version, iconPath }) {
  const appPath = path.join(outDir, `${MAC_APP_NAME}.app`);
  fs.renameSync(path.join(outDir, `${UPSTREAM_NAME}.app`), appPath);
  const contents = path.join(appPath, "Contents");
  // VSCodium's notarization ticket, stapled after it was signed. Apple rejects our signature if it stays.
  fs.rmSync(path.join(contents, "CodeResources"), { force: true });

  const mainPlist = path.join(contents, "Info.plist");
  fs.writeFileSync(mainPlist, rebrandMainInfoPlist(fs.readFileSync(mainPlist, "utf8"), version));
  fs.renameSync(
    path.join(contents, "MacOS", UPSTREAM_NAME),
    path.join(contents, "MacOS", MAC_APP_NAME),
  );

  const frameworks = path.join(contents, "Frameworks");
  const helpers = fs
    .readdirSync(frameworks)
    .filter((name) => name.startsWith(`${UPSTREAM_NAME} Helper`) && name.endsWith(".app"));
  if (helpers.length === 0) {
    throw new Error("No VSCodium helper apps found: the upstream macOS bundle layout has changed.");
  }
  for (const helper of helpers) {
    const upstreamExe = helper.slice(0, -".app".length);
    const helperApp = path.join(frameworks, helper.replace(UPSTREAM_NAME, MAC_APP_NAME));
    fs.renameSync(path.join(frameworks, helper), helperApp);
    fs.renameSync(
      path.join(helperApp, "Contents", "MacOS", upstreamExe),
      path.join(helperApp, "Contents", "MacOS", upstreamExe.replace(UPSTREAM_NAME, MAC_APP_NAME)),
    );
    const helperPlist = path.join(helperApp, "Contents", "Info.plist");
    fs.writeFileSync(helperPlist, rebrandInfoPlist(fs.readFileSync(helperPlist, "utf8")));
  }

  const resources = path.join(contents, "Resources");
  fs.rmSync(path.join(resources, `${UPSTREAM_NAME}.icns`), { force: true });
  fs.copyFileSync(iconPath, path.join(resources, `${MAC_APP_NAME}.icns`));

  const binDir = path.join(resources, "app", "bin");
  const cli = fs
    .readFileSync(path.join(binDir, "codium"), "utf8")
    .replaceAll("'codium'", "'vibecode'")
    .replaceAll(`MacOS/${UPSTREAM_NAME}`, `MacOS/${MAC_APP_NAME}`);
  fs.writeFileSync(path.join(binDir, "vibecode"), cli, { mode: 0o755 });
  fs.rmSync(path.join(binDir, "codium"));

  return appPath;
}

const MACHO_MAGICS = new Set([0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe]);
const FAT_MAGICS = new Set([0xcafebabe, 0xcafebabf]);

export function isMachO(filePath) {
  const fd = fs.openSync(filePath, "r");
  try {
    const head = Buffer.alloc(8);
    if (fs.readSync(fd, head, 0, 8, 0) < 8) return false;
    const magic = head.readUInt32BE(0);
    // Java .class files share 0xcafebabe, but have a version number (>= 45) here, not a slice count.
    return MACHO_MAGICS.has(magic) || (FAT_MAGICS.has(magic) && head.readUInt32BE(4) < 20);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Lists what has to be signed, innermost first. A bundle's main executable is left out because
 * codesign signs it together with the bundle.
 */
export function collectSignTargets(appPath) {
  const files = [];
  const bundles = [];

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(full);
        if (/\.(app|framework)$/.test(entry.name)) bundles.push(full);
      } else if (entry.isFile() && isMachO(full)) {
        files.push(full);
      }
    }
  };
  walk(appPath);

  const isMainExecutable = (file) => {
    const parts = file.split(path.sep);
    const name = parts.at(-1);
    if (parts.at(-2) === "MacOS" && parts.at(-3) === "Contents" && parts.at(-4)?.endsWith(".app")) {
      return true;
    }
    return parts.at(-3) === "Versions" && parts.at(-4) === `${name}.framework`;
  };

  return { files: files.filter((file) => !isMainExecutable(file)), bundles: [...bundles, appPath] };
}

/** Entitlement file for the parts of Vibecode itself; null means no entitlements are needed. */
export function entitlementsFor(target) {
  const name = path.basename(target);
  if (name.endsWith(" Helper (Plugin).app")) return "helper-plugin.plist";
  if (/ Helper( \((GPU|Renderer)\))?\.app$/.test(name)) return "helper.plist";
  if (name === `${MAC_APP_NAME}.app`) return "app.plist";
  return null;
}
