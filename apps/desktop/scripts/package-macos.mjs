import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectSignTargets, entitlementsFor, MAC_APP_NAME } from "./lib/macos-bundle.mjs";
import { assetNames } from "./lib/release.mjs";

const DESKTOP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTITLEMENTS_DIR = path.join(DESKTOP_DIR, "macos");
const TRANSIENT_ERRORS = /timestamp was expected|timestamp service is not available|specified item could not be found in the keychain/i;

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}.`);
  return value;
}

const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });

function codesign(args) {
  for (let attempt = 1; ; attempt++) {
    try {
      execFileSync("codesign", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return;
    } catch (err) {
      const message = String(err.stderr || err.message);
      if (attempt >= 4 || !TRANSIENT_ERRORS.test(message)) throw new Error(`codesign failed: ${message}`);
      console.log(`codesign attempt ${attempt} hit a transient error, retrying...`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 10_000);
    }
  }
}

/** Entitlements a third-party binary already has, minus the debug one that notarization rejects. */
function readEntitlements(file) {
  try {
    const xml = execFileSync("codesign", ["-d", "--entitlements", "-", "--xml", file], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const cleaned = xml.replace(/<key>com\.apple\.security\.get-task-allow<\/key>\s*<(true|false)\/>/, "");
    return cleaned.includes("<key>") ? cleaned : null;
  } catch {
    return null; // Not signed upstream.
  }
}

function signApp(appPath, identity, tempDir) {
  const base = ["--force", "--sign", identity, "--options", "runtime", "--timestamp"];
  const extensionsDir = path.join(appPath, "Contents", "Resources", "app", "extensions") + path.sep;
  const { files, bundles } = collectSignTargets(appPath);
  console.log(`Signing ${files.length} binaries and ${bundles.length} bundles...`);

  const signWithOwnEntitlements = (target) => {
    let plist = entitlementsFor(target);
    if (plist) {
      plist = path.join(ENTITLEMENTS_DIR, plist);
    } else if (target.startsWith(extensionsDir)) {
      const existing = readEntitlements(target);
      plist = path.join(tempDir, "entitlements.plist");
      // Extension tools (language servers, debuggers) often use a JIT or load their own libraries.
      fs.writeFileSync(
        plist,
        existing ?? fs.readFileSync(path.join(ENTITLEMENTS_DIR, "helper-plugin.plist"), "utf8"),
      );
    }
    codesign([...base, ...(plist ? ["--entitlements", plist] : []), target]);
  };

  for (const target of [...files, ...bundles]) signWithOwnEntitlements(target);
  run("codesign", ["--verify", "--deep", "--strict", "--verbose=2", appPath]);
}

function notarize(file, tempDir) {
  const keyPath = path.join(tempDir, "notary-key.p8");
  if (!fs.existsSync(keyPath)) {
    fs.writeFileSync(keyPath, Buffer.from(requireEnv("APPLE_API_KEY_P8_BASE64"), "base64"), {
      mode: 0o600,
    });
  }
  const auth = [
    "--key", keyPath,
    "--key-id", requireEnv("APPLE_API_KEY_ID"),
    "--issuer", requireEnv("APPLE_API_ISSUER_ID"),
  ];
  console.log(`Notarizing ${path.basename(file)}...`);
  let output;
  try {
    output = execFileSync(
      "xcrun",
      ["notarytool", "submit", file, ...auth, "--wait", "--timeout", "45m", "--output-format", "json"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
  } catch (err) {
    output = String(err.stdout || "");
    if (!output.trim()) throw err;
  }
  const result = JSON.parse(output);
  if (result.status !== "Accepted") {
    if (result.id) run("xcrun", ["notarytool", "log", result.id, ...auth]);
    throw new Error(`Apple did not accept ${path.basename(file)}: ${result.status ?? output}`);
  }
}

function main() {
  const platform = process.argv[2];
  if (!["darwin-arm64", "darwin-x64"].includes(platform)) {
    throw new Error("Usage: package-macos.mjs <darwin-arm64|darwin-x64>");
  }
  if (process.platform !== "darwin") throw new Error("Signing and notarization only work on macOS.");

  const identity = requireEnv("APPLE_SIGNING_IDENTITY");
  for (const name of ["APPLE_API_KEY_P8_BASE64", "APPLE_API_KEY_ID", "APPLE_API_ISSUER_ID"]) {
    requireEnv(name);
  }

  const arch = platform.slice("darwin-".length);
  const appPath = path.join(DESKTOP_DIR, "out-distro", platform, `${MAC_APP_NAME}.app`);
  const product = JSON.parse(
    fs.readFileSync(path.join(appPath, "Contents", "Resources", "app", "product.json"), "utf8"),
  );
  const releaseDir = path.join(DESKTOP_DIR, "out-distro", "release");
  fs.mkdirSync(releaseDir, { recursive: true });
  const zipPath = path.join(releaseDir, assetNames.macZip(arch, product.version));
  const dmgPath = path.join(releaseDir, assetNames.macDmg(arch, product.version));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-mac-"));

  try {
    signApp(appPath, identity, tempDir);

    // The app is notarized and stapled by itself first, so the copy that the auto-updater
    // installs from the .zip also opens without a network check.
    const submission = path.join(tempDir, "submission.zip");
    run("ditto", ["-c", "-k", "--keepParent", appPath, submission]);
    // Check what Apple will unpack, which can differ from the app on this disk.
    const unpacked = path.join(tempDir, "unpacked");
    run("ditto", ["-x", "-k", submission, unpacked]);
    run("codesign", ["--verify", "--deep", "--strict", "--verbose=2", path.join(unpacked, `${MAC_APP_NAME}.app`)]);
    fs.rmSync(unpacked, { recursive: true, force: true });
    notarize(submission, tempDir);
    run("xcrun", ["stapler", "staple", appPath]);
    run("spctl", ["--assess", "--type", "execute", "--verbose=2", appPath]);
    fs.rmSync(zipPath, { force: true });
    run("ditto", ["-c", "-k", "--keepParent", appPath, zipPath]);

    const dmgRoot = path.join(tempDir, "dmg");
    fs.mkdirSync(dmgRoot);
    run("ditto", [appPath, path.join(dmgRoot, `${MAC_APP_NAME}.app`)]);
    fs.symlinkSync("/Applications", path.join(dmgRoot, "Applications"));
    run("hdiutil", [
      "create", "-volname", "Vibecode Studio", "-srcfolder", dmgRoot,
      "-fs", "HFS+", "-format", "UDZO", "-ov", dmgPath,
    ]);
    codesign(["--force", "--sign", identity, "--timestamp", dmgPath]);
    notarize(dmgPath, tempDir);
    run("xcrun", ["stapler", "staple", dmgPath]);
    run("xcrun", ["stapler", "validate", dmgPath]);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  console.log(`Packaged ${dmgPath}\nPackaged ${zipPath}`);
}

main();
