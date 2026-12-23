import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, "..");

function resolveAutoPlatform() {
  return `${process.platform}-${process.arch}`;
}

function getExecutablePath(distroDir, platform) {
  if (platform.startsWith("win32-")) {
    return path.join(distroDir, "Vibecode.exe");
  }
  if (platform.startsWith("darwin-")) {
    return path.join(distroDir, "Vibecode.app", "Contents", "MacOS", "Electron");
  }
  return path.join(distroDir, "vibecode");
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const platform = resolveAutoPlatform();
  const distroDir = path.join(DESKTOP_DIR, "out-distro", platform);
  const exePath = getExecutablePath(distroDir, platform);

  if (dryRun) {
    console.log(`[dry-run] Resolved platform=${platform}, executable=${exePath}, exists=${fs.existsSync(exePath)}`);
    return;
  }

  if (!fs.existsSync(exePath)) {
    console.log(`Standalone binary not found at ${exePath}. Running assemble-distro.mjs --platform auto...`);
    execFileSync(
      process.execPath,
      [path.join(__dirname, "assemble-distro.mjs"), "--platform", "auto"],
      { cwd: DESKTOP_DIR, stdio: "inherit" },
    );
  }

  if (!fs.existsSync(exePath)) {
    throw new Error(`Expected assembled executable at ${exePath}`);
  }

  const child = spawn(exePath, process.argv.slice(2), {
    cwd: distroDir,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  console.log(`Launched Vibecode Studio (${platform}) -> ${exePath} (PID ${child.pid})`);
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
