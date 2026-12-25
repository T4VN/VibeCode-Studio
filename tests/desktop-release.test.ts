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
const { debFiles } = await load("package-linux.mjs");
const { writeUpdateFeed } = await load("release-feed.mjs");
const { applyWorkbenchLook, cleanStaleBuiltinExtensions, extractVsixExtensionFolder, rebrandDefaultThemes, rebrandInitialThemeSplash, renameInMessages } = await load("assemble-distro.mjs");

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

test("The app keeps its data apart from VSCodium", () => {
  const product = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  assert.equal(product.dataFolderName, ".vibecode");
  assert.equal(product.sharedDataFolderName, ".vibecode-shared");
});

test("The Linux package has its own name, so it can live next to VSCodium", () => {
  const product = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  const files: Record<string, string> = debFiles({ ...product, version: "1.143.172320042" }, 900_000);
  assert.match(files["DEBIAN/control"], /^Package: vibecode-studio\nVersion: 1\.143\.172320042$/m);
  assert.ok(files["DEBIAN/control"].endsWith("\n"));
  // The app looks for its menu entry under this name.
  assert.match(files[`usr/share/applications/${product.linuxDesktopName}.desktop`], /^Exec=\/usr\/share\/vibecode\/vibecode %F$/m);
  assert.ok(files[`usr/share/applications/${product.linuxDesktopName}.desktop`].includes(`StartupWMClass=${product.linuxDesktopName}\n`));
  assert.match(files[`usr/share/applications/${product.linuxDesktopName}.UrlHandler.desktop`], /^MimeType=x-scheme-handler\/vibecode;$/m);
  assert.doesNotMatch(JSON.stringify(files).replace("Code-OSS / VSCodium", ""), /codium|visualstudio/i);
  assert.doesNotMatch(JSON.stringify(files), /undefined/);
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

test("Linux hears about new versions, and its Update button downloads the .deb", async (t) => {
  const dir = tempDir(t);
  const version = "1.143.172320042";
  const deb = release.assetNames.linuxDeb(version);
  write(path.join(dir, "assets", deb), "package");
  const feedDir = path.join(dir, "feed");
  assert.deepEqual(writeUpdateFeed({ assetsDir: path.join(dir, "assets"), feedDir, version, timestamp: 0 }), ["linux/x64"]);
  // The app asks for <quality>/<platform>/<arch> on Linux.
  const feed = JSON.parse(fs.readFileSync(path.join(feedDir, "stable", "linux", "x64", "latest.json"), "utf8"));
  assert.equal(feed.url, `https://github.com/T4VN/VibeCode-Studio/releases/download/desktop-v${version}/${deb}`);

  const { mergeProductJson } = await load("assemble-distro.mjs");
  const overrides = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  const upstream = { downloadUrl: "https://github.com/VSCodium/vscodium/releases" };
  assert.equal(mergeProductJson(upstream, overrides, undefined, "linux-x64").downloadUrl, "");
  assert.equal(mergeProductJson(upstream, overrides, undefined, "win32-x64").downloadUrl, overrides.downloadUrl);

  const workflow = fs.readFileSync(path.join(desktopDir, "..", "..", ".github", "workflows", "publish-update-feed.yml"), "utf8");
  assert.ok(workflow.includes('--pattern "*-linux-*.deb"'), "The feed can only offer files that the workflow downloads");
});

test("The app offers a new version at once, also on Linux where VSCodium does not look for one", async (t) => {
  const { turnOnUpdateChecks } = await load("assemble-distro.mjs");
  const root = tempDir(t);
  const workbench = "vs/workbench/workbench.desktop.main.js";
  const files = ["mainImpl.js", workbench, "vs/sessions/sessions.desktop.main.js"];
  const setting = (mode: string, wait: number) =>
    `x={"update.mode":{type:"string",enum:["none","manual","start","default"],default:"${mode}",scope:1},"update.minReleaseAge":{type:"integer",default:${wait},scope:1}}`;
  for (const file of files) write(path.join(root, "out", file), setting("none", 120));
  write(path.join(root, "product.json"), JSON.stringify({ checksums: { [workbench]: "old" } }));

  turnOnUpdateChecks(root);
  turnOnUpdateChecks(root);
  for (const file of files) assert.equal(fs.readFileSync(path.join(root, "out", file), "utf8"), setting("default", 0));
  const { checksums } = JSON.parse(fs.readFileSync(path.join(root, "product.json"), "utf8"));
  assert.equal(checksums[workbench], createHash("sha256").update(setting("default", 0)).digest("base64").replace(/=+$/, ""));

  write(path.join(root, "out", "mainImpl.js"), "changed upstream");
  assert.throws(() => turnOnUpdateChecks(root), /update\.mode was not found/);
});

test("Update feed never goes back to an older version", (t) => {
  const dir = tempDir(t);
  const feedFile = path.join(dir, "feed", "stable", "win32", "x64", "user", "latest.json");
  const publish = (version: string): string[] => {
    write(path.join(dir, version, release.assetNames.windowsSetup(version)), version);
    return writeUpdateFeed({ assetsDir: path.join(dir, version), feedDir: path.join(dir, "feed"), version, timestamp: 0 });
  };
  const offered = () => JSON.parse(fs.readFileSync(feedFile, "utf8")).productVersion;
  publish("1.143.172320042");
  assert.deepEqual(publish("1.143.172320009"), []);
  assert.equal(offered(), "1.143.172320042");
  // A new VSCodium version is newer, even though its last number can be smaller.
  assert.deepEqual(publish("1.144.30043"), ["win32/x64/user"]);
  assert.deepEqual(publish("1.144.30043"), ["win32/x64/user"]);
  assert.equal(offered(), "1.144.30043");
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
  write(path.join(contents, "CodeResources"), "s8ch");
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
  assert.ok(!fs.existsSync(path.join(contents, "CodeResources")), "VSCodium's notarization ticket is still there");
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

/** A zip file without compression. */
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const [nameBuf, data] = [Buffer.from(name), Buffer.from(text)];
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(nameBuf.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(nameBuf.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    central.push(entry, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, end]);
}

test("Mac metadata in an extension is left out, because it breaks the signature of the app", (t) => {
  const dir = tempDir(t);
  const vsix = path.join(dir, "a.vsix");
  write(vsix, zip({
    "extension/package.json": "{}",
    "extension/.debugger/tool": "x",
    "extension/.debugger/__MACOSX/tool/._tool": "junk",
    "extension/lib/._index.js": "junk",
    "extension/lib/a._b.js": "x",
  }));
  extractVsixExtensionFolder(vsix, path.join(dir, "out"));
  const files = fs.readdirSync(path.join(dir, "out"), { recursive: true, withFileTypes: true });
  assert.deepEqual(files.filter((f) => f.isFile()).map((f) => f.name).sort(), ["a._b.js", "package.json", "tool"]);

  const manifest = JSON.parse(fs.readFileSync(path.join(desktopDir, "extensions-manifest.json"), "utf8"));
  assert.equal(manifest.builtin?.[0]?.id, "t4vn.vibecode-studio");
  assert.equal(manifest.builtin?.[0]?.vsixPath, "../../packages/vscode-extension/build/vibecode-studio-1.0.0.vsix");

  write(path.join(dir, "app", "extensions", "t4vn.vibecode-legacy", "package.json"), "{}");
  write(path.join(dir, "app", "extensions", "t4vn.vibecode-studio", "package.json"), "{}");
  write(path.join(dir, "app", "extensions", "theme-defaults", "package.json"), "{}");
  cleanStaleBuiltinExtensions(path.join(dir, "app"), "t4vn.vibecode-studio");
  assert.equal(fs.existsSync(path.join(dir, "app", "extensions", "t4vn.vibecode-legacy")), false);
  assert.equal(fs.existsSync(path.join(dir, "app", "extensions", "t4vn.vibecode-studio")), true);
  assert.equal(fs.existsSync(path.join(dir, "app", "extensions", "theme-defaults")), true);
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

test("Default Dark Modern and Light Modern themes preload Vibecode Forest Emerald with zero #0078D4 or purple left on overridden keys", (t) => {
  const dir = tempDir(t);
  const settings = JSON.parse(fs.readFileSync(path.join(desktopDir, "default-settings.json"), "utf8"));
  const darkCustomizations: Record<string, string> = settings["workbench.colorCustomizations"]["[*Dark Modern]"];
  const lightCustomizations: Record<string, string> = settings["workbench.colorCustomizations"]["[*Light Modern]"];

  const darkThemePath = path.join(dir, "extensions", "theme-defaults", "themes", "dark_modern.json");
  const lightThemePath = path.join(dir, "extensions", "theme-defaults", "themes", "light_modern.json");

  write(
    darkThemePath,
    JSON.stringify({
      $schema: "vscode://schemas/color-theme",
      name: "Dark Modern",
      include: "./dark_plus.json",
      colors: {
        "activityBar.activeBorder": "#0078D4",
        "activityBar.background": "#181818",
        "activityBarBadge.background": "#0078D4",
        "button.background": "#0078D4",
        "button.hoverBackground": "#026EC1",
        "editor.background": "#1F1F1F",
        "editor.foreground": "#CCCCCC",
        "editorGutter.modifiedBackground": "#0078D4",
        "focusBorder": "#0078D4",
        "menu.selectionBackground": "#0078d4",
        "panelTitle.activeBorder": "#0078D4",
        "progressBar.background": "#0078D4",
        "sideBar.background": "#181818",
        "statusBar.background": "#181818",
        "statusBar.debuggingBackground": "#0078D4",
        "statusBar.focusBorder": "#0078D4",
        "statusBarItem.focusBorder": "#0078D4",
        "statusBarItem.remoteBackground": "#0078D4",
        "tab.activeBorderTop": "#0078D4",
        "terminal.tab.activeBorder": "#0078D4",
        "textLink.activeForeground": "#4daafc",
        "textLink.foreground": "#4daafc",
        "welcomePage.progress.foreground": "#0078D4",
      },
    }),
  );

  write(
    lightThemePath,
    JSON.stringify({
      $schema: "vscode://schemas/color-theme",
      name: "Light Modern",
      include: "./light_plus.json",
      colors: {
        "activityBar.activeBorder": "#005FB8",
        "activityBarBadge.background": "#005FB8",
        "button.background": "#005FB8",
        "button.hoverBackground": "#0258A8",
        "editor.background": "#FFFFFF",
        "editorGutter.modifiedBackground": "#005FB8",
        "focusBorder": "#005FB8",
        "list.focusAndSelectionOutline": "#005FB8",
        "menu.selectionBackground": "#005FB8",
        "panelTitle.activeBorder": "#005FB8",
        "progressBar.background": "#005FB8",
        "statusBar.focusBorder": "#005FB8",
        "statusBarItem.focusBorder": "#005FB8",
        "statusBarItem.remoteBackground": "#005FB8",
        "tab.activeBorderTop": "#005FB8",
        "terminal.tab.activeBorder": "#005FB8",
        "textLink.activeForeground": "#005FB8",
        "textLink.foreground": "#005FB8",
      },
    }),
  );

  rebrandDefaultThemes(dir, settings);
  // Idempotent across in-place hot updates.
  rebrandDefaultThemes(dir, settings);

  const darkBuf = fs.readFileSync(darkThemePath);
  const lightBuf = fs.readFileSync(lightThemePath);
  assert.equal(darkBuf[0], 0x7b, "dark_modern.json must start with '{' (no UTF-8 BOM)");
  assert.equal(lightBuf[0], 0x7b, "light_modern.json must start with '{' (no UTF-8 BOM)");
  assert.ok(darkBuf.toString("utf8").endsWith("\n"));
  assert.ok(lightBuf.toString("utf8").endsWith("\n"));

  const dark = JSON.parse(darkBuf.toString("utf8"));
  const light = JSON.parse(lightBuf.toString("utf8"));

  for (const [token, expected] of Object.entries(darkCustomizations)) {
    assert.equal(dark.colors[token], expected, `Expected dark_modern.json token ${token} to equal ${expected}`);
    assert.equal(String(dark.colors[token]).toLowerCase().includes("#0078d4"), false);
  }
  assert.equal(dark.colors["button.background"], "#1d7d4f");
  assert.equal(dark.colors["modernActivityBar.background"], "#25292a");
  assert.equal(dark.colors["modernActivityBarItem.activeBackground"], "#202020");
  assert.equal(dark.colors["modernActivityBarItem.activeForeground"], "#4cc38a");
  assert.equal(dark.colors["editor.background"], "#191919");
  assert.equal(dark.colors["sideBar.background"], "#202020");
  assert.equal(dark.colors["editor.foreground"], "#CCCCCC");
  assert.doesNotMatch(JSON.stringify(dark.colors), /#0078d4|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff|#453b8a|#16141f/i);

  for (const [token, expected] of Object.entries(lightCustomizations)) {
    assert.equal(light.colors[token], expected, `Expected light_modern.json token ${token} to equal ${expected}`);
    assert.equal(String(light.colors[token]).toLowerCase().includes("#0078d4"), false);
    assert.equal(String(light.colors[token]).toLowerCase().includes("#005fb8"), false);
  }
  assert.equal(light.colors["button.background"], "#186f47");
  assert.equal(light.colors["modernActivityBar.background"], "#d4ded9");
  assert.equal(light.colors["modernActivityBarItem.activeBackground"], "#ffffff");
  assert.equal(light.colors["editor.background"], "#FFFFFF");
  assert.doesNotMatch(JSON.stringify(light.colors), /#0078d4|#005fb8|#2f81f7|#6d55e8|#5e47db|#a394ff|#8f7cff|#5449a8|#e9e5fc/i);

  // Also verify cold-boot Electron background + synchronous workbench initial color maps & checksum updates.
  write(
    path.join(dir, "product.json"),
    JSON.stringify({
      checksums: {
        "vs/code/electron-browser/workbench/workbench.js": "old",
        "vs/workbench/workbench.desktop.main.js": "old",
      },
    }),
  );
  write(
    path.join(dir, "out", "mainImpl.js"),
    'L3="#FFFFFF",O3="#1F1F1F",N3="#000000",U3="#FFFFFF",BN="theme",HN="themeBackground",VN="windowSplash"',
  );
  write(
    path.join(dir, "out", "vs", "code", "electron-browser", "workbench", "workbench.js"),
    'a.colorScheme.dark?(s="vs-dark",p="#1E1E1E",u="#CCCCCC"):(s="vs",p="#FFFFFF",u="#000000")',
  );
  write(
    path.join(dir, "out", "vs", "workbench", "workbench.desktop.main.js"),
    '(r=>(r.COLOR_THEME_DARK="Dark 2026",r.COLOR_THEME_LIGHT="Light 2026"))(Nl||={});var pon={"actionBar.toggledBackground":"#383a49","button.background":"#0078D4","editor.background":"#1F1F1F",focusBorder:"#0078D4"},hon={"actionBar.toggledBackground":"#dddddd","button.background":"#005FB8",focusBorder:"#005FB8"};',
  );

  rebrandInitialThemeSplash(dir, settings);
  rebrandInitialThemeSplash(dir, settings);

  assert.match(fs.readFileSync(path.join(dir, "out", "mainImpl.js"), "utf8"), /O3="#191919"/);
  const patchedBootstrap = fs.readFileSync(
    path.join(dir, "out", "vs", "code", "electron-browser", "workbench", "workbench.js"),
    "utf8",
  );
  assert.match(patchedBootstrap, /p="#191919"/);
  const patchedWorkbench = fs.readFileSync(
    path.join(dir, "out", "vs", "workbench", "workbench.desktop.main.js"),
    "utf8",
  );
  assert.match(patchedWorkbench, /COLOR_THEME_DARK="Dark Modern",r\.COLOR_THEME_LIGHT="Light Modern"/);
  assert.match(patchedWorkbench, /"button\.background":"#1d7d4f"/);
  assert.match(patchedWorkbench, /"modernActivityBar\.background":"#25292a"/);
  assert.match(patchedWorkbench, /"editor\.background":"#191919"/);
  assert.doesNotMatch(patchedWorkbench, /#0078d4|#6d55e8|#5e47db|#a394ff|#8f7cff/i);

  const updatedProduct = JSON.parse(fs.readFileSync(path.join(dir, "product.json"), "utf8"));
  const expectedChecksum = (content: string) =>
    createHash("sha256").update(content).digest("base64").replace(/=+$/, "");
  assert.equal(
    updatedProduct.checksums["vs/code/electron-browser/workbench/workbench.js"],
    expectedChecksum(patchedBootstrap),
  );
  assert.equal(
    updatedProduct.checksums["vs/workbench/workbench.desktop.main.js"],
    expectedChecksum(patchedWorkbench),
  );
});

test("The build turns on the app's look once, keeps checksums right and names the app in its texts", (t) => {
  const dir = tempDir(t);
  const main = "vs/workbench/workbench.desktop.main.js";
  const css = "vs/workbench/workbench.desktop.main.css";
  write(path.join(dir, "product.json"), JSON.stringify({ checksums: { [main]: "old", [css]: "old" } }));
  write(
    path.join(dir, "out", main),
    '"workbench.experimental.modernUI":{type:"boolean",default:!1,description:d(1,null)},"workbench.experimental.modernUIUppercaseViewHeaders":{type:"boolean",default:!1},"workbench.welcomePage.extraAnnouncements":{scope:2,type:"boolean",default:!0,tags:[]},"workbench.startupEditor":{scope:5,type:"string",default:"welcomePage"}',
  );
  write(path.join(dir, "out", css), ".stock{color:red}");
  for (const name of ["nls.messages.js", "nls.messages.json"]) {
    write(path.join(dir, "out", name), "Get started with VSCodium. VSCodium's https://github.com/VSCodium/vscodium/wiki");
  }

  applyWorkbenchLook(dir);
  renameInMessages(dir);
  const once = fs.readFileSync(path.join(dir, "out", css), "utf8");
  // An in-place update runs on an app that already has the look.
  applyWorkbenchLook(dir);
  renameInMessages(dir);

  const script = fs.readFileSync(path.join(dir, "out", main), "utf8");
  assert.match(script, /modernUI":\{type:"boolean",default:!0/);
  assert.match(script, /modernUIUppercaseViewHeaders":\{type:"boolean",default:!1/);
  assert.match(script, /extraAnnouncements":\{scope:2,type:"boolean",default:!1/);
  assert.match(script, /startupEditor":\{scope:5,type:"string",default:"none"/);
  const styles = fs.readFileSync(path.join(dir, "out", css), "utf8");
  assert.equal(styles, once);
  assert.ok(styles.startsWith(".stock{color:red}"));
  assert.match(styles, /\.part\.activitybar\.left/);

  const { checksums } = JSON.parse(fs.readFileSync(path.join(dir, "product.json"), "utf8"));
  for (const [name, content] of [[main, script], [css, styles]]) {
    assert.equal(checksums[name], createHash("sha256").update(content).digest("base64").replace(/=+$/, ""));
  }
  assert.equal(
    fs.readFileSync(path.join(dir, "out", "nls.messages.json"), "utf8"),
    "Get started with Vibecode Studio. Vibecode Studio's https://github.com/VSCodium/vscodium/wiki",
  );

  write(path.join(dir, "out", main), "changed upstream");
  assert.throws(() => applyWorkbenchLook(dir), /default of workbench\.experimental\.modernUI was not found/);
});
