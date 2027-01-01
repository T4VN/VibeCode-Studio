import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopDir = path.join(repoRoot, "apps", "desktop");
const load = (rel: string) => import(new URL(`../apps/desktop/scripts/${rel}`, import.meta.url).href);
const release = await load("lib/release.mjs");
const macos = await load("lib/macos-bundle.mjs");
const { debFiles } = await load("package-linux.mjs");
const {
  findMakeAppx,
  renderAppxManifest,
  stripStoreSelfUpdate,
  toMsixVersion,
} = await load("package-msix.mjs");
const { writeUpdateFeed } = await load("release-feed.mjs");
const { resolveRelease } = await load("resolve-release.mjs");
const {
  allowedPackExtensionIds,
  applyWorkbenchLook,
  assertProductChecksums,
  cleanStaleBuiltinExtensions,
  extractVsixExtensionFolder,
  mergeProductJson,
  patchVscodeEngineCompatibility,
  pruneChromiumLocales,
  rebrandDefaultThemes,
  rebrandInitialThemeSplash,
  renameInMessages,
  shouldSkipPackVsixEntry,
  vsixFilenameToExtensionDirName,
} = await load("assemble-distro.mjs");
const {
  EXTENSIONS_MANIFEST_REL_PATH,
  syncWorkspaceVersion,
  WORKSPACE_PACKAGE_JSON_PATHS,
} = await import(new URL("../scripts/sync-version.mjs", import.meta.url).href);

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-release-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

test("Unified App + Extension version is 1.6.2 across all workspace package.json files and extensions-manifest.json", (t) => {
  assert.equal(release.APP_VERSION, "1.6.2");
  assert.equal(release.readAppVersion(repoRoot), "1.6.2");

  for (const relPath of WORKSPACE_PACKAGE_JSON_PATHS as string[]) {
    const fullPath = path.join(repoRoot, relPath);
    const buf = fs.readFileSync(fullPath);
    assert.equal(buf[0], 0x7b, `${relPath} must start with '{' (no UTF-8 BOM)`);
    const pkg = JSON.parse(buf.toString("utf8"));
    assert.equal(pkg.version, "1.6.2", `Expected ${relPath} version to be 1.6.2`);
  }

  const manifestBuf = fs.readFileSync(path.join(repoRoot, EXTENSIONS_MANIFEST_REL_PATH));
  assert.equal(manifestBuf[0], 0x7b, "extensions-manifest.json must not have a UTF-8 BOM");
  const manifest = JSON.parse(manifestBuf.toString("utf8"));
  assert.equal(manifest.builtin?.[0]?.id, "t4vn.vibecode-studio");
  assert.equal(
    manifest.builtin?.[0]?.vsixPath,
    `../../packages/vscode-extension/build/vibecode-studio-${release.APP_VERSION}.vsix`,
  );

  // Verify sync-version.mjs updates all 6 files atomically without BOM and rejects invalid versions.
  const dir = tempDir(t);
  for (const relPath of WORKSPACE_PACKAGE_JSON_PATHS as string[]) {
    write(path.join(dir, relPath), JSON.stringify({ name: relPath, version: "1.0.0" }, null, 2) + "\n");
  }
  write(
    path.join(dir, EXTENSIONS_MANIFEST_REL_PATH),
    JSON.stringify(
      { builtin: [{ id: "t4vn.vibecode-studio", vsixPath: "../../packages/vscode-extension/build/vibecode-studio-1.0.0.vsix" }] },
      null,
      2,
    ) + "\n",
  );

  const synced = syncWorkspaceVersion({ rootDir: dir, targetVersion: "1.1.0" });
  assert.equal(synced.version, "1.1.0");
  assert.equal(synced.updatedFiles.length, 6);
  for (const relPath of WORKSPACE_PACKAGE_JSON_PATHS as string[]) {
    const buf = fs.readFileSync(path.join(dir, relPath));
    assert.equal(buf[0], 0x7b);
    assert.equal(JSON.parse(buf.toString("utf8")).version, "1.1.0");
  }
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(dir, EXTENSIONS_MANIFEST_REL_PATH), "utf8")).builtin[0].vsixPath,
    "../../packages/vscode-extension/build/vibecode-studio-1.1.0.vsix",
  );

  // Default targetVersion reads from root package.json.
  write(path.join(dir, "package.json"), JSON.stringify({ name: "root", version: "1.2.3" }, null, 2) + "\n");
  assert.equal(syncWorkspaceVersion({ rootDir: dir }).version, "1.2.3");
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(dir, "packages/vscode-extension/package.json"), "utf8")).version,
    "1.2.3",
  );
  assert.throws(() => syncWorkspaceVersion({ rootDir: dir, targetVersion: "1.2.3-beta" }), /expected plain x\.y\.z/);
});

test("Release versions use clean unified x.y.z by default and still support optional numeric revisions", () => {
  assert.equal(release.computeReleaseVersion("1.0.1", undefined), "1.0.1");
  assert.equal(release.computeReleaseVersion("1.0.1", ""), "1.0.1");
  assert.equal(release.toWindowsFileVersion("1.0.1"), "1.0.1.0");
  assert.equal(release.releaseTag("1.0.1"), "desktop-v1.0.1");
  assert.equal(release.assetNames.windowsSetup("1.0.1"), "Vibecode-Studio-Setup-x64-1.0.1.exe");
  assert.equal(release.assetNames.macDmg("arm64", "1.0.1"), "Vibecode-Studio-macOS-arm64-1.0.1.dmg");
  assert.equal(release.assetNames.macZip("arm64", "1.0.1"), "Vibecode-Studio-darwin-arm64-1.0.1.zip");
  assert.equal(release.assetNames.linuxDeb("1.0.1"), "Vibecode-Studio-linux-x64-1.0.1.deb");
  assert.equal(release.assetNames.vsix("1.0.1"), "vibecode-studio-1.0.1.vsix");

  const versions = [
    release.computeReleaseVersion("1.0.1", 1),
    release.computeReleaseVersion("1.0.1", 42),
    release.computeReleaseVersion("1.0.3", 1),
    release.computeReleaseVersion("1.1.0", 1),
  ];
  assert.equal(versions[1], "1.0.10042");
  const sorted = [...versions].sort((a, b) => {
    const [, aMinor, aPatch] = a.split(".").map(Number);
    const [, bMinor, bPatch] = b.split(".").map(Number);
    return aMinor - bMinor || aPatch - bPatch;
  });
  assert.deepEqual(versions, sorted);
  for (const v of versions) assert.match(v, /^\d+\.\d+\.\d+$/);

  assert.throws(() => release.computeReleaseVersion("1.0.1", 10_000));
  assert.throws(() => release.computeReleaseVersion("1.0.1-insider", 1));
  assert.equal(release.toWindowsFileVersion("1.143.172320042"), "1.143.17232.42");
});

test("resolveRelease uses unified package.json version, pins upstream VSCodium tag, and blocks duplicate published releases", async (t) => {
  const dir = tempDir(t);
  write(path.join(dir, "package.json"), JSON.stringify({ name: "@vibecode/monorepo", version: "1.0.1" }));

  const mockFetch = (tagStatus: number, draft = false) =>
    async (url: string) => {
      if (url.endsWith("/repos/VSCodium/vscodium/releases/latest")) {
        return { ok: true, status: 200, json: async () => ({ tag_name: "1.143.17232" }) };
      }
      if (url.includes("/releases/tags/desktop-v1.0.1")) {
        return {
          ok: tagStatus === 200,
          status: tagStatus,
          json: async () => ({ tag_name: "desktop-v1.0.1", draft }),
        };
      }
      throw new Error(`Unexpected URL ${url}`);
    };

  const resolved = await resolveRelease({
    env: { VIBECODE_PUBLISH: "true" },
    fetchImpl: mockFetch(404),
    rootDir: dir,
  });
  assert.deepEqual(resolved, {
    upstream: "1.143.17232",
    version: "1.0.1",
    tag: "desktop-v1.0.1",
  });

  // Already-published release fails fast when publishing, telling maintainer to run version:sync.
  await assert.rejects(
    () =>
      resolveRelease({
        env: { VIBECODE_PUBLISH: "true" },
        fetchImpl: mockFetch(200, false),
        rootDir: dir,
      }),
    /npm run version:sync -- 1\.0\.2/,
  );

  // Draft release or non-publish test run is allowed to proceed.
  const draftResolved = await resolveRelease({
    env: { VIBECODE_PUBLISH: "true" },
    fetchImpl: mockFetch(200, true),
    rootDir: dir,
  });
  assert.equal(draftResolved.version, "1.0.1");

  // Verify release-desktop.yml enforces all 5 Apple secrets, clean unified versions, and VSIX attachment.
  const workflow = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "release-desktop.yml"), "utf8");
  for (const secret of [
    "APPLE_DEVELOPER_ID_P12_BASE64",
    "APPLE_DEVELOPER_ID_P12_PASSWORD",
    "APPLE_API_KEY_P8_BASE64",
    "APPLE_API_KEY_ID",
    "APPLE_API_ISSUER_ID",
  ]) {
    assert.ok(workflow.includes(`secrets.${secret} != ''`), `Expected HAS_APPLE_SIGNING to check ${secret}`);
  }
  assert.match(workflow, /cp packages\/vscode-extension\/build\/vibecode-studio-\*\.vsix apps\/desktop\/out-distro\/release\//);
  assert.doesNotMatch(workflow, /^\s*VIBECODE_REVISION:\s*\$\{\{\s*github\.run_number\s*\}\}\s*$/m);
});

test("mergeProductJson and patchVscodeEngineCompatibility preserve vscodeVersion 1.143.17232 for extensions while setting product.version 1.6.2", (t) => {
  const overrides = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  const freshMerged = mergeProductJson(
    { version: "1.143.17232", nameShort: "VSCodium", nameLong: "VSCodium", linkProtectionTrustedDomains: [] },
    overrides,
    undefined,
    "1.6.2",
  );
  assert.equal(freshMerged.version, "1.6.2");
  assert.equal(freshMerged.vscodeVersion, "1.143.17232");

  // In-place hot update on an already-assembled product.json preserves vscodeVersion while bumping version.
  const hotUpdateMerged = mergeProductJson(freshMerged, overrides, undefined, { appVersion: "1.6.2" });
  assert.equal(hotUpdateMerged.version, "1.6.2");
  assert.equal(hotUpdateMerged.vscodeVersion, "1.143.17232");

  const dir = tempDir(t);
  const wbRel = "vs/workbench/workbench.desktop.main.js";
  const sessRel = "vs/sessions/sessions.desktop.main.js";
  const extNodeRel = "vs/workbench/api/node/extensionHostProcess.js";
  const extWorkerRel = "vs/workbench/api/worker/extensionHostWorkerMain.js";

  write(
    path.join(dir, "product.json"),
    JSON.stringify({
      version: "1.4.0",
      vscodeVersion: "1.143.17232",
      checksums: {
        [wbRel]: "old",
        [sessRel]: "old",
        [extNodeRel]: "old",
      },
    }),
  );

  const mkWorkbenchBundle = () =>
    [
      'getProductVersion(){return{version:this.productService.version,date:this.productService.date}}',
      'if(!CRe(a.local.manifest.engines.vscode,this.productService.version,this.productService.date))warn();',
      'async function xIi(s,o,e,t,i,n,r){let a={"X-Market-Client-Id":`VSCode ${s}`,"User-Agent":`VSCode ${s} (${o.nameShort})`};return a}',
      'getProductCurrentVersion(){return{version:this.productService.version,date:this.productService.date}}getProductUpdateVersion(){switch(this.updateService.state.type){case"available for download":case"downloaded":case"updating":case"ready":{let e=this.updateService.state.update.productVersion;if(e)return{version:e}}}}',
      'return{commit:this._productService.commit,version:this._productService.version,quality:this._productService.quality,date:this._productService.date}',
    ].join(";");

  write(path.join(dir, "out", wbRel), mkWorkbenchBundle());
  write(path.join(dir, "out", sessRel), mkWorkbenchBundle());
  write(
    path.join(dir, "out", "mainImpl.js"),
    [
      'getProductVersion(){return{version:this.productService.version,date:this.productService.date}}',
      'async function AA(i,n,e,t,r,o,s){let a={"X-Market-Client-Id":`VSCode ${i}`,"User-Agent":`VSCode ${i} (${n.nameShort})`};return a}',
      'let c=nx(this.productService.version);',
    ].join(";"),
  );
  for (const rel of ["vs/code/node/cliProcessMain.js", "vs/code/electron-utility/sharedProcess/sharedProcessMain.js"]) {
    write(
      path.join(dir, "out", rel),
      [
        'getProductVersion(){return{version:this.productService.version,date:this.productService.date}}',
        'if(!Ap(s.engines.vscode,this.productService.version,this.productService.date))throw new Error(h(3275,null,a,this.productService.version));',
        'async function n1(i,n,e,t,r,o,s){let a={"X-Market-Client-Id":`VSCode ${i}`,"User-Agent":`VSCode ${i} (${n.nameShort})`};return a}',
      ].join(";"),
    );
  }
  for (const rel of [extNodeRel, extWorkerRel]) {
    write(
      path.join(dir, "out", rel),
      'function createApi(t){return{version:t.version.replace(/^([0-9]+\\.[0-9]+\\.[0-5]).*$/,"$1"),ai:A2}}',
    );
  }

  patchVscodeEngineCompatibility(dir);
  const firstPassWb = fs.readFileSync(path.join(dir, "out", wbRel), "utf8");
  // Idempotent on hot updates.
  patchVscodeEngineCompatibility(dir);
  assert.equal(fs.readFileSync(path.join(dir, "out", wbRel), "utf8"), firstPassWb);
  assertProductChecksums(dir);

  assert.match(firstPassWb, /\{version:this\.productService\.vscodeVersion\|\|this\.productService\.version,date:this\.productService\.date\}/);
  assert.match(firstPassWb, /engines\.vscode,this\.productService\.vscodeVersion\|\|this\.productService\.version,this\.productService\.date\)/);
  assert.match(firstPassWb, /s=o\.vscodeVersion\|\|s;let a=\{"X-Market-Client-Id":`VSCode \$\{s\}`/);
  assert.match(firstPassWb, /this\.updateService\.state\.update\.vscodeVersion;/);
  assert.match(firstPassWb, /version:this\._productService\.vscodeVersion\|\|this\._productService\.version,quality:this\._productService\.quality/);

  // Auto-updater in mainImpl.js still compares against productService.version (1.0.1).
  const mainImpl = fs.readFileSync(path.join(dir, "out", "mainImpl.js"), "utf8");
  assert.match(mainImpl, /let c=nx\(this\.productService\.version\);/);
  assert.match(mainImpl, /i=n\.vscodeVersion\|\|i;let a=\{"X-Market-Client-Id"/);

  const sharedProc = fs.readFileSync(
    path.join(dir, "out", "vs/code/electron-utility/sharedProcess/sharedProcessMain.js"),
    "utf8",
  );
  assert.match(sharedProc, /!Ap\(s\.engines\.vscode,this\.productService\.vscodeVersion\|\|this\.productService\.version,this\.productService\.date\)/);
  assert.match(sharedProc, /\(3275,null,a,this\.productService\.vscodeVersion\|\|this\.productService\.version\)/);

  const extNode = fs.readFileSync(path.join(dir, "out", extNodeRel), "utf8");
  assert.match(extNode, /return\{version:\(t\.vscodeVersion\|\|t\.version\)\.replace/);
});

test("Build commands pass their arguments on, and a missing platform is an error", () => {
  const run = (command: string) => {
    const { status, stdout, stderr } = spawnSync(command, { cwd: repoRoot, shell: true, encoding: "utf8" });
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

test("The app opens links to its own extension without asking, and no others", () => {
  const product = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  assert.deepEqual(product.trustedExtensionProtocolHandlers, ["t4vn.vibecode-studio"]);
  for (const domain of product.linkProtectionTrustedDomains) assert.match(domain, /^https:\/\/([a-z]+\.)?t4vn\.com$/);
  const merged = mergeProductJson({ version: "1.143.17232" }, product, undefined, "1.4.0");
  assert.deepEqual(merged.trustedExtensionProtocolHandlers, ["t4vn.vibecode-studio"]);
});

test("The app keeps its data apart from VSCodium", () => {
  const product = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  assert.equal(product.dataFolderName, ".vibecode");
  assert.equal(product.sharedDataFolderName, ".vibecode-shared");
});

test("The Linux package has its own name, so it can live next to VSCodium", () => {
  const product = JSON.parse(fs.readFileSync(path.join(desktopDir, "product.overrides.json"), "utf8"));
  const files: Record<string, string> = debFiles({ ...product, version: "1.0.1" }, 900_000);
  assert.match(files["DEBIAN/control"], /^Package: vibecode-studio\nVersion: 1\.0\.1$/m);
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
  const version = "1.0.1";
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
  assert.equal(mergeProductJson(upstream, overrides, undefined, { platform: "linux-x64" }).downloadUrl, "");
  assert.equal(mergeProductJson(upstream, overrides, undefined, { platform: "win32-x64" }).downloadUrl, overrides.downloadUrl);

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

test("Command names of the app follow the language of the computer", async (t) => {
  const { followSystemLanguage } = await load("assemble-distro.mjs");
  const root = tempDir(t);
  const workbench = "vs/workbench/workbench.desktop.main.js";
  const files = ["mainImpl.js", "vs/code/electron-utility/sharedProcess/sharedProcessMain.js", workbench, "vs/sessions/sessions.desktop.main.js"];
  const editor =
    "let n=JSON.parse(nls);Xm=n.userLocale,F$=n.osLocale,Zm=1;" +
    "class S{async createExtensionScannerInput(e,t,r,o,s,a,l){let c=await o;return c}}";
  for (const file of files) write(path.join(root, "out", file), editor);
  write(path.join(root, "product.json"), JSON.stringify({ checksums: { [workbench]: "old" } }));

  followSystemLanguage(root);
  const { checksums } = JSON.parse(fs.readFileSync(path.join(root, "product.json"), "utf8"));
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, "out", file), "utf8");
    if (file === workbench) assert.equal(checksums[file], createHash("sha256").update(text).digest("base64").replace(/=+$/, ""));
    const languageFor = (osLocale: string, type: number, language?: string) =>
      new Function("nls", "type", "language", `let Xm,F$,Zm;${text};return new S().createExtensionScannerInput(0,!1,type,language)`)(
        JSON.stringify({ userLocale: "en", osLocale }), type, language,
      );
    assert.equal(await languageFor("vi-vn", 0, "en"), "vi");
    assert.equal(await languageFor("vi", 0, "en"), "vi");
    assert.equal(await languageFor("en-us", 0, "en"), "en");
    assert.equal(await languageFor("vi-vn", 1, "en"), "en", "Extensions the user installed keep the language of the editor");
  }

  write(path.join(root, "out", "mainImpl.js"), "changed upstream");
  assert.throws(() => followSystemLanguage(root), /language of the computer was not found/);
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
    version: "1.0.1",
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
  assert.equal(value("CFBundleShortVersionString"), "1.0.1");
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

test("Mac metadata in an extension is left out, VSIX folder names strip version/hash suffixes cleanly, and stale extensions are cleaned", (t) => {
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

  assert.equal(
    vsixFilenameToExtensionDirName("muhammad-sammy.csharp-11.10.5-ga83ff0cc93.vsix"),
    "muhammad-sammy.csharp",
  );
  assert.equal(
    vsixFilenameToExtensionDirName("llvm-vs-code-extensions.vscode-clangd-0.6.0.vsix"),
    "llvm-vs-code-extensions.vscode-clangd",
  );
  assert.equal(
    vsixFilenameToExtensionDirName("redhat.vscode-yaml-2.1.2026122508.vsix"),
    "redhat.vscode-yaml",
  );
  assert.equal(vsixFilenameToExtensionDirName("esbenp.prettier-vscode-latest.vsix"), "esbenp.prettier-vscode");

  const manifest = JSON.parse(fs.readFileSync(path.join(desktopDir, "extensions-manifest.json"), "utf8"));
  assert.equal(manifest.builtin?.[0]?.id, "t4vn.vibecode-studio");
  assert.equal(manifest.builtin?.[0]?.vsixPath, "../../packages/vscode-extension/build/vibecode-studio-1.6.2.vsix");

  write(path.join(dir, "app", "extensions", "t4vn.vibecode-legacy", "package.json"), "{}");
  write(path.join(dir, "app", "extensions", "muhammad-sammy.csharp-11.10.5", "package.json"), "{}");
  write(path.join(dir, "app", "extensions", "t4vn.vibecode-studio", "package.json"), "{}");
  write(path.join(dir, "app", "extensions", "theme-defaults", "package.json"), "{}");
  cleanStaleBuiltinExtensions(path.join(dir, "app"), "t4vn.vibecode-studio");
  assert.equal(fs.existsSync(path.join(dir, "app", "extensions", "t4vn.vibecode-legacy")), false);
  assert.equal(fs.existsSync(path.join(dir, "app", "extensions", "muhammad-sammy.csharp-11.10.5")), false);
  assert.equal(fs.existsSync(path.join(dir, "app", "extensions", "t4vn.vibecode-studio")), true);
  assert.equal(fs.existsSync(path.join(dir, "app", "extensions", "theme-defaults")), true);
});

test("macOS signing covers nested code first and gives each part its own entitlements", (t) => {
  const dir = tempDir(t);
  createUpstreamMacApp(dir);
  const app: string = macos.rebrandMacApp(dir, {
    version: "1.0.1",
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

test("Windows installer registers AppUserModelId with DisplayName, IconUri, and ShowInSettings", () => {
  const iss = fs.readFileSync(path.join(desktopDir, "windows", "installer.iss"), "utf8");
  assert.match(iss, /\[Registry\]/);
  assert.match(iss, /Software\\Classes\\AppUserModelId\\\{#AppUserModelId\}/);
  assert.match(iss, /ValueName:\s*"DisplayName";\s*ValueData:\s*"\{#AppName\}";\s*Flags:\s*uninsdeletekey/);
  assert.match(iss, /ValueName:\s*"IconUri";\s*ValueData:\s*"\{app\}\\resources\\app\\extensions\\t4vn\.vibecode-studio\\media\\icon\.png"/);
  assert.match(iss, /ValueName:\s*"ShowInSettings";\s*ValueData:\s*"1"/);
  assert.match(iss, /^AppPublisher=T4VN$/m);
  assert.match(iss, /^PrivilegesRequired=lowest$/m);
  assert.match(iss, /^UninstallDisplayName=\{#AppName\}$/m);
  assert.match(iss, /Flags:[^\r\n]*\bskipifsilent\b/);
  assert.match(iss, /^Compression=lzma2\/ultra64$/m);
  assert.match(iss, /^LZMADictionarySize=65536$/m);
  assert.match(iss, /^LZMANumBlockThreads=2$/m);
  assert.match(iss, /Type:\s*filesandordirs;\s*Name:\s*"\{app\}\\locales"/);
});

test("SignPath Foundation OSS code signing policy and opt-in GitHub Actions workflow wiring", () => {
  const securityMd = fs.readFileSync(path.join(repoRoot, "SECURITY.md"), "utf8");
  assert.match(securityMd, /^## Code Signing Policy$/m);
  assert.ok(
    securityMd.includes(
      "Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).",
    ),
    "SECURITY.md must include exact SignPath Foundation attribution",
  );

  const workflow = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "release-desktop.yml"), "utf8");
  for (const secret of [
    "SIGNPATH_API_TOKEN",
    "SIGNPATH_ORGANIZATION_ID",
    "SIGNPATH_PROJECT_SLUG",
    "SIGNPATH_SIGNING_POLICY_SLUG",
  ]) {
    assert.ok(workflow.includes(`secrets.${secret} != ''`), `Expected HAS_SIGNPATH_SIGNING to check ${secret}`);
  }
  assert.match(workflow, /HAS_SIGNPATH_SIGNING:/);
  assert.match(workflow, /uses:\s*signpath\/github-action-submit-signing-request@v3/);
  assert.match(workflow, /Get-AuthenticodeSignature/);
  assert.match(workflow, /\$sig\.Status\s*-ne\s*"Valid"/);
});

test("Microsoft Store .msix helpers, manifest template, visual PNG dimensions, and CI workflow step", (t) => {
  // 1. toMsixVersion validates numeric major.minor.patch and converts to 4-part MSIX version
  assert.equal(toMsixVersion("1.6.0"), "1.6.0.0");
  assert.equal(toMsixVersion("2.10.3"), "2.10.3.0");
  assert.throws(() => toMsixVersion("1.6.0-beta"), /Invalid semver/);
  assert.throws(() => toMsixVersion("1.6"), /Invalid semver/);
  assert.throws(() => toMsixVersion("1.6.70000"), /out of range/);

  // 2. stripStoreSelfUpdate removes updateUrl without mutating input, while preserving quality/nameShort/extensionsGallery
  const originalProduct = {
    nameShort: "Vibecode Studio",
    quality: "stable",
    updateUrl: "https://raw.githubusercontent.com/T4VN/VibeCode-Studio/desktop-updates",
    extensionsGallery: { serviceUrl: "https://open-vsx.org/vscode/gallery" },
  };
  const storeProduct = stripStoreSelfUpdate(originalProduct);
  assert.equal("updateUrl" in storeProduct, false);
  assert.equal(storeProduct.quality, "stable");
  assert.equal(storeProduct.nameShort, "Vibecode Studio");
  assert.deepEqual(storeProduct.extensionsGallery, originalProduct.extensionsGallery);
  assert.equal(originalProduct.updateUrl, "https://raw.githubusercontent.com/T4VN/VibeCode-Studio/desktop-updates");

  // 3. renderAppxManifest escapes XML special chars, declares required capabilities/aliases/protocols, and leaves 0 {{...}}
  const template = fs.readFileSync(path.join(desktopDir, "windows", "AppxManifest.xml.template"), "utf8");
  const rendered = renderAppxManifest(template, {
    identityName: "T4VN.VibecodeStudio",
    publisher: 'CN=T4VN & Partners <Dev> "Quoted"',
    msixVersion: toMsixVersion("1.6.0"),
    displayName: "Vibecode Studio",
    publisherDisplayName: "T4VN & Co",
  });
  assert.doesNotMatch(rendered, /\{\{[^}]+\}\}/);
  assert.ok(rendered.includes('Name="T4VN.VibecodeStudio"'));
  assert.ok(rendered.includes('Publisher="CN=T4VN &amp; Partners &lt;Dev&gt; &quot;Quoted&quot;"'));
  assert.ok(rendered.includes("<PublisherDisplayName>T4VN &amp; Co</PublisherDisplayName>"));
  assert.ok(rendered.includes('Version="1.6.0.0"'));
  assert.ok(rendered.includes('EntryPoint="Windows.FullTrustApplication"'));
  assert.ok(rendered.includes('Executable="app\\Vibecode.exe"'));
  assert.ok(rendered.includes('<rescap:Capability Name="runFullTrust" />'));
  // Real AppData files, which other programs see and which stay after uninstalling. Needs its own capability.
  assert.ok(rendered.includes("<desktop6:FileSystemWriteVirtualization>disabled</desktop6:FileSystemWriteVirtualization>"));
  assert.ok(rendered.includes('<rescap:Capability Name="unvirtualizedResources" />'));
  // Windows 10 version 1903 is the first that knows that capability.
  assert.match(rendered, /<TargetDeviceFamily\s+Name="Windows\.Desktop"\s+MinVersion="10\.0\.18362\.0"/);
  assert.ok(rendered.includes('<uap5:ExecutionAlias Alias="vibecode.exe" />'));
  assert.ok(rendered.includes('<uap:Protocol Name="vibecode">'));
  assert.throws(() => renderAppxManifest("<x>{{UNKNOWN_KEY}}</x>", { version: "1.6.0" }), /Unreplaced placeholder/);

  // 4. findMakeAppx picks the highest Windows SDK version first
  const sdkDir = tempDir(t);
  write(path.join(sdkDir, "10.0.19041.0", "x64", "makeappx.exe"), "old");
  write(path.join(sdkDir, "10.0.26100.0", "x64", "makeappx.exe"), "new");
  assert.equal(
    findMakeAppx({ env: { PATH: "" }, kitsRoot: sdkDir }),
    path.join(sdkDir, "10.0.26100.0", "x64", "makeappx.exe"),
  );

  // 5. All 4 Microsoft Store MSIX PNG assets exist with exact pixel dimensions
  const expectedAssets: Array<[string, number, number]> = [
    ["StoreLogo.png", 50, 50],
    ["Square44x44Logo.png", 44, 44],
    ["Square150x150Logo.png", 150, 150],
    ["Wide310x150Logo.png", 310, 150],
  ];
  for (const [file, expectedWidth, expectedHeight] of expectedAssets) {
    const fullPath = path.join(desktopDir, "windows", "msix-assets", file);
    assert.ok(fs.existsSync(fullPath), `Missing MSIX asset: ${file}`);
    const png = fs.readFileSync(fullPath);
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${file} must be a valid PNG`);
    assert.equal(png.readUInt32BE(16), expectedWidth, `${file} width mismatch`);
    assert.equal(png.readUInt32BE(20), expectedHeight, `${file} height mismatch`);
  }

  // 6. release-desktop.yml wires the parallel .msix build with optional Partner Center secrets
  const workflow = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "release-desktop.yml"), "utf8");
  assert.match(workflow, /name:\s*Package Windows Microsoft Store \.msix/);
  assert.match(workflow, /npm run package:msix --workspace=@vibecode\/desktop/);
  assert.ok(workflow.includes("MSIX_IDENTITY_NAME: ${{ secrets.MSIX_IDENTITY_NAME }}"));
  assert.ok(workflow.includes("MSIX_PUBLISHER: ${{ secrets.MSIX_PUBLISHER }}"));
  assert.ok(workflow.includes("MSIX_PUBLISHER_DISPLAY_NAME: ${{ secrets.MSIX_PUBLISHER_DISPLAY_NAME }}"));
  assert.equal(release.assetNames.windowsMsix("1.6.0"), "Vibecode-Studio-Store-x64-1.6.0.msix");
});

test("Desktop slimming invariants: manifest cap/exclusions, stale pack cleanup, locale pruning, and VSIX dev-junk filter", (t) => {
  // 1. extensions-manifest.json keeps <= 6 Open VSX packs and excludes heavy 1-click extensions
  const manifest = JSON.parse(fs.readFileSync(path.join(desktopDir, "extensions-manifest.json"), "utf8"));
  const allowedPacks: Set<string> = allowedPackExtensionIds(manifest);
  assert.ok(allowedPacks.size <= 6, `Expected <= 6 bundled Open VSX packs, got ${allowedPacks.size}`);
  for (const excluded of [
    "muhammad-sammy.csharp",
    "rust-lang.rust-analyzer",
    "ms-python.python",
    "detachhead.basedpyright",
    "charliermarsh.ruff",
    "vadimcn.vscode-lldb",
    "eamodio.gitlens",
    "ritwickdey.LiveServer",
  ]) {
    assert.equal(allowedPacks.has(excluded), false, `${excluded} must stay 1-click installable, not bundled`);
  }
  assert.deepEqual(manifest.packs["teach-lang"], []);

  // 2. cleanStaleBuiltinExtensions removes unallowed third-party packs while keeping builtin, ms-vscode.*, and dotless built-ins
  const dir = tempDir(t);
  const appRoot = path.join(dir, "app");
  for (const ext of [
    "t4vn.vibecode-studio",
    "usernamehw.errorlens",
    "muhammad-sammy.csharp",
    "ms-vscode.js-debug",
    "theme-defaults",
    "git",
    "markdown-language-features",
  ]) {
    write(path.join(appRoot, "extensions", ext, "package.json"), "{}");
  }
  cleanStaleBuiltinExtensions(appRoot, "t4vn.vibecode-studio", allowedPacks);
  assert.equal(fs.existsSync(path.join(appRoot, "extensions", "muhammad-sammy.csharp")), false);
  for (const kept of [
    "t4vn.vibecode-studio",
    "usernamehw.errorlens",
    "ms-vscode.js-debug",
    "theme-defaults",
    "git",
    "markdown-language-features",
  ]) {
    assert.equal(fs.existsSync(path.join(appRoot, "extensions", kept)), true, `Expected ${kept} to be preserved`);
  }

  // 3. pruneChromiumLocales prunes win32/linux locales (keeping en-US/en-GB/vi), skips darwin, and throws if en-US.pak missing
  for (const platform of ["win32-x64", "linux-x64"]) {
    const out = path.join(dir, platform);
    for (const pak of ["en-US.pak", "en-GB.pak", "vi.pak", "fr.pak", "ja.pak", "de.pak"]) {
      write(path.join(out, "locales", pak), "pak");
    }
    const removed = pruneChromiumLocales(out, platform);
    assert.equal(removed, 3);
    assert.deepEqual(fs.readdirSync(path.join(out, "locales")).sort(), ["en-GB.pak", "en-US.pak", "vi.pak"]);
  }
  const missingFallbackDir = path.join(dir, "win32-missing");
  write(path.join(missingFallbackDir, "locales", "fr.pak"), "pak");
  assert.throws(() => pruneChromiumLocales(missingFallbackDir, "win32-x64"), /en-US\.pak/);

  const macOut = path.join(dir, "darwin-arm64");
  write(path.join(macOut, "locales", "fr.pak"), "pak");
  assert.equal(pruneChromiumLocales(macOut, "darwin-arm64"), 0);
  assert.equal(fs.existsSync(path.join(macOut, "locales", "fr.pak")), true);

  // 4. shouldSkipPackVsixEntry skips dev sourcemaps/tests/changelogs on third-party packs, never legal files or isBuiltin
  assert.equal(shouldSkipPackVsixEntry("dist/server.js.map", false), true);
  assert.equal(shouldSkipPackVsixEntry("CHANGELOG.md", false), true);
  assert.equal(shouldSkipPackVsixEntry("test/fixture.js", false), true);
  assert.equal(shouldSkipPackVsixEntry("LICENSE", false), false);
  assert.equal(shouldSkipPackVsixEntry("LICENSE.txt", false), false);
  assert.equal(shouldSkipPackVsixEntry("ThirdPartyNotices.txt", false), false);
  assert.equal(shouldSkipPackVsixEntry("dist/server.js.map", true), false);
  assert.equal(shouldSkipPackVsixEntry("CHANGELOG.md", true), false);
});
