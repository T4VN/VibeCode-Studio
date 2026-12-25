import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assetNames, toWindowsFileVersion } from "./lib/release.mjs";

const DESKTOP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function findInnoCompiler() {
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles];
  if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, "Programs"));
  const candidates = roots.filter(Boolean).map((root) => path.join(root, "Inno Setup 6", "ISCC.exe"));
  const found = candidates.find((file) => fs.existsSync(file));
  if (!found) throw new Error("Inno Setup 6 was not found. Install it from https://jrsoftware.org/isdl.php.");
  return found;
}

/** Compiles the installer for an assembled win32-x64 folder and returns the .exe path. */
export function buildWindowsInstaller({ appDir, outDir }) {
  const product = JSON.parse(
    fs.readFileSync(path.join(appDir, "resources", "app", "product.json"), "utf8"),
  );
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-win-"));
  // Inno Setup cannot read paths over 260 characters, and some extensions have very deep folders.
  // It reads the app through this short link instead.
  const shortAppDir = path.join(tempDir, "app");
  fs.symlinkSync(path.resolve(appDir), shortAppDir, "junction");
  try {
    // `target` tells the updater that this copy was installed by setup, so it can update itself.
    // The portable .zip has no target and only links to the download.
    const productJson = path.join(tempDir, "product.json");
    fs.writeFileSync(productJson, JSON.stringify({ ...product, target: "user" }, null, 2));

    const setupName = assetNames.windowsSetup(product.version);
    const defines = {
      AppGuid: product.win32x64UserAppId.replace(/[{}]/g, ""),
      AppVersion: product.version,
      FileVersion: toWindowsFileVersion(product.version),
      AppUserModelId: product.win32AppUserModelId,
      MutexName: product.win32MutexName,
      IconFile: path.join(DESKTOP_DIR, "branding", "icon.ico"),
      AppDir: shortAppDir,
      ProductJson: productJson,
      OutDir: outDir,
      OutName: setupName.replace(/\.exe$/, ""),
    };
    fs.mkdirSync(outDir, { recursive: true });
    execFileSync(
      findInnoCompiler(),
      [
        "/Q",
        ...Object.entries(defines).map(([key, value]) => `/D${key}=${value}`),
        path.join(DESKTOP_DIR, "windows", "installer.iss"),
      ],
      { stdio: "inherit" },
    );
    return path.join(outDir, setupName);
  } finally {
    // The link goes first and on its own, so that the cleanup can never follow it into the app.
    fs.unlinkSync(shortAppDir);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function main() {
  if (process.platform !== "win32") throw new Error("The Windows installer can only be built on Windows.");
  const appDir = path.join(DESKTOP_DIR, "out-distro", "win32-x64");
  const outDir = path.join(DESKTOP_DIR, "out-distro", "release");
  const setup = buildWindowsInstaller({ appDir, outDir });

  const { version } = JSON.parse(
    fs.readFileSync(path.join(appDir, "resources", "app", "product.json"), "utf8"),
  );
  const zip = path.join(outDir, assetNames.windowsZip(version));
  fs.rmSync(zip, { force: true });
  execFileSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-a", "-cf", zip, "-C", appDir, "."], {
    stdio: "inherit",
  });
  console.log(`Packaged ${setup}\nPackaged ${zip}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
