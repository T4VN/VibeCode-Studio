import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "desktop");
const load = (rel: string) => import(new URL(`../apps/desktop/scripts/${rel}`, import.meta.url).href);
const release = await load("lib/release.mjs");
const macos = await load("lib/macos-bundle.mjs");
const { writeUpdateFeed } = await load("release-feed.mjs");

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-release-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

test("Release versions increase with every revision and every VSCodium release", () => {
  const versions = [
    release.computeReleaseVersion("1.143.17232", 1),
    release.computeReleaseVersion("1.143.17232", 42),
    release.computeReleaseVersion("1.143.17233", 43),
    release.computeReleaseVersion("1.144.3", 44),
  ];
  assert.equal(versions[1], "1.143.172320042");
  const sorted = [...versions].sort((a, b) => {
    const [, aMinor, aPatch] = a.split(".").map(Number);
    const [, bMinor, bPatch] = b.split(".").map(Number);
    return aMinor - bMinor || aPatch - bPatch;
  });
  assert.deepEqual(versions, sorted);
  // Extensions are checked against this version, which only understands plain x.y.z.
  for (const v of versions) assert.match(v, /^\d+\.\d+\.\d+$/);

  assert.equal(release.computeReleaseVersion("1.143.17232", undefined), "1.143.17232");
  assert.throws(() => release.computeReleaseVersion("1.143.17232", 10_000));
  assert.throws(() => release.computeReleaseVersion("1.143.17232-insider", 1));
  assert.equal(release.toWindowsFileVersion("1.143.172320042"), "1.143.17232.42");
});

test("Build commands pass their arguments on, and a missing platform is an error", () => {
  const run = (command: string) => {
    const { status, stdout, stderr } = spawnSync(command, { cwd: path.resolve(desktopDir, "..", ".."), shell: true, encoding: "utf8" });
    return { status, output: stdout + stderr };
  };
  const wrong = run("npm run distro:assemble -- --platform no-such-os");
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.output, /Unsupported platform "no-such-os"/);
  const missing = run("npm run distro:assemble");
  assert.notEqual(missing.status, 0);
  assert.match(missing.output, /--platform/);
  const fetchOne = run("npm run distro:fetch-extensions -- --pack no-such-pack");
  assert.match(fetchOne.output, /Unknown pack "no-such-pack"/);
});

test("Desktop app updates from the Vibecode feed under its own Windows app ID", () => {
  const product = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  assert.equal(
    product.updateUrl,
    `https://raw.githubusercontent.com/${release.RELEASE_REPO}/${release.UPDATE_BRANCH}`,
  );
  assert.equal(product.quality, release.UPDATE_QUALITY);
  // VSCodium's own IDs: reusing them would make our installer replace a VSCodium installation.
  for (const id of ["0FD05EB4", "2E1F05D1", "763CBF88", "88DA3577", "57FD70A5", "67DEE444"]) {
    assert.equal(JSON.stringify(product).includes(id), false);
  }
});

test("Update feed lists only the platforms that were built and keeps the others", (t) => {
  const dir = tempDir(t);
  const assetsDir = path.join(dir, "assets");
  const feedDir = path.join(dir, "feed");
  const version = "1.143.172320042";
  const setup = release.assetNames.windowsSetup(version);
  write(path.join(assetsDir, setup), "installer");
  const macFeed = path.join(feedDir, "stable", "darwin", "arm64", "latest.json");
  write(macFeed, "previous");

  const written = writeUpdateFeed({ assetsDir, feedDir, version, timestamp: 1_800_000_000_000 });
  assert.deepEqual(written, ["win32/x64/user"]);
  assert.equal(fs.readFileSync(macFeed, "utf8"), "previous");

  const feed = JSON.parse(
    fs.readFileSync(path.join(feedDir, "stable", "win32", "x64", "user", "latest.json"), "utf8"),
  );
  assert.equal(feed.productVersion, version);
  assert.equal(feed.sha256hash, createHash("sha256").update("installer").digest("hex"));
  assert.equal(
    feed.url,
    `https://github.com/T4VN/VibeCode-Studio/releases/download/desktop-v${version}/${setup}`,
  );
  assert.equal(feed.timestamp, "1800000000000");
  assert.match(feed.version, /^[0-9a-f]{40}$/);
  assert.throws(() =>
    writeUpdateFeed({ assetsDir: feedDir, feedDir, version, timestamp: 0 }),
  );
});

const machO = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0x00, 0x00, 0x01]);

function createUpstreamMacApp(dir: string): void {
  const contents = path.join(dir, "VSCodium.app", "Contents");
  const plist = (keys: Record<string, string>) =>
    `<plist><dict>\n${Object.entries(keys)
      .map(([k, v]) => `\t<key>${k}</key>\n\t<string>${v}</string>`)
      .join("\n")}\n\t<key>CFBundleURLSchemes</key>\n\t<array>\n\t\t<string>vscodium</string>\n\t</array>\n</dict></plist>`;
  write(
    path.join(contents, "Info.plist"),
    plist({
      CFBundleDisplayName: "VSCodium",
      CFBundleExecutable: "VSCodium",
      CFBundleIconFile: "VSCodium.icns",
      CFBundleIconName: "VSCodium",
      CFBundleIdentifier: "com.vscodium",
      CFBundleName: "VSCodium",
      CFBundleShortVersionString: "1.143.17232",
      CFBundleVersion: "1.143.17232",
      NSCameraUsageDescription: "An application in Visual Studio Code wants to use the Camera.",
      NSHumanReadableCopyright: "Copyright (C) 2026 VSCodium. All rights reserved",
    }),
  );
  write(path.join(contents, "MacOS", "VSCodium"), machO);
  for (const kind of ["", " (GPU)", " (Plugin)", " (Renderer)"]) {
    const name = `VSCodium Helper${kind}`;
    const helper = path.join(contents, "Frameworks", `${name}.app`, "Contents");
    write(path.join(helper, "MacOS", name), machO);
    write(
      path.join(helper, "Info.plist"),
      plist({ CFBundleIdentifier: "com.vscodium.helper", CFBundleName: name }),
    );
  }
  const framework = path.join(contents, "Frameworks", "Electron Framework.framework", "Versions", "A");
  write(path.join(framework, "Electron Framework"), machO);
  write(path.join(framework, "Libraries", "libffmpeg.dylib"), machO);
  const resources = path.join(contents, "Resources");
  write(path.join(resources, "VSCodium.icns"), "old icon");
  write(path.join(resources, "app", "node_modules", "pty.node"), machO);
  // Same first four bytes as a universal Mach-O file.
  write(path.join(resources, "app", "Example.class"), Buffer.from("cafebabe00000034", "hex"));
  write(
    path.join(resources, "app", "bin", "codium"),
    `REMOTE_CLI="$(which -a 'codium')"\nELECTRON="$CONTENTS/MacOS/VSCodium"\n`,
  );
}

test("macOS rebrand renames the bundle, executables and helpers consistently", (t) => {
  const dir = tempDir(t);
  createUpstreamMacApp(dir);
  const app: string = macos.rebrandMacApp(dir, {
    version: "1.143.172320042",
    iconPath: path.join(desktopDir, "branding", "icon.icns"),
  });
  const contents = path.join(app, "Contents");
  const plist = fs.readFileSync(path.join(contents, "Info.plist"), "utf8");
  const value = (key: string) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)`).exec(plist)?.[1];

  // Every name in Info.plist has to match a real file, otherwise macOS or Electron will not start.
  assert.ok(fs.existsSync(path.join(contents, "MacOS", value("CFBundleExecutable") ?? "?")));
  assert.ok(fs.existsSync(path.join(contents, "Resources", value("CFBundleIconFile") ?? "?")));
  for (const kind of ["", " (GPU)", " (Plugin)", " (Renderer)"]) {
    const name = `${value("CFBundleName")} Helper${kind}`;
    assert.ok(fs.existsSync(path.join(contents, "Frameworks", `${name}.app`, "Contents", "MacOS", name)));
  }

  const product = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  assert.equal(value("CFBundleIdentifier"), product.darwinBundleIdentifier);
  assert.equal(value("CFBundleShortVersionString"), "1.143.172320042");
  assert.equal(value("CFBundleIconName"), undefined);
  assert.match(plist, new RegExp(`<string>${product.urlProtocol}</string>`));
  assert.doesNotMatch(plist, /<string>vscodium|Visual Studio Code/);

  const cli = fs.readFileSync(path.join(contents, "Resources", "app", "bin", "vibecode"), "utf8");
  assert.match(cli, /MacOS\/Vibecode"/);
  assert.doesNotMatch(cli, /codium/i);
});

test("macOS signing covers nested code first and gives each part its own entitlements", (t) => {
  const dir = tempDir(t);
  createUpstreamMacApp(dir);
  const app: string = macos.rebrandMacApp(dir, {
    version: "1.143.1",
    iconPath: path.join(desktopDir, "branding", "icon.icns"),
  });
  const { files, bundles } = macos.collectSignTargets(app);
  assert.deepEqual(files.map((f: string) => path.basename(f)).sort(), ["libffmpeg.dylib", "pty.node"]);
  assert.equal(bundles.length, 6);
  assert.equal(bundles.at(-1), app);

  const entitlements = new Map(
    bundles.map((b: string) => [path.basename(b), macos.entitlementsFor(b)]),
  );
  assert.equal(entitlements.get("Vibecode.app"), "app.plist");
  assert.equal(entitlements.get("Vibecode Helper (Plugin).app"), "helper-plugin.plist");
  assert.equal(entitlements.get("Vibecode Helper (Renderer).app"), "helper.plist");
  assert.equal(entitlements.get("Vibecode Helper.app"), "helper.plist");
  assert.equal(entitlements.get("Electron Framework.framework"), null);
  for (const file of new Set(entitlements.values())) {
    if (file) assert.ok(fs.existsSync(path.join(desktopDir, "macos", String(file))));
  }
});
