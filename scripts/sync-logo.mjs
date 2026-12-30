import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const LOGO_SVG_PATH = path.join(ROOT, "assets", "logo.svg");
const PREVIEW_HTML_PATH = path.join(ROOT, "assets", "logo-preview.html");

const SVG_TARGETS = [
  path.join(ROOT, "packages", "vscode-extension", "media", "logo.svg"),
  path.join(ROOT, "apps", "desktop", "branding", "logo.svg"),
];

const VSCODE_EXT_MEDIA_DIR = path.join(ROOT, "packages", "vscode-extension", "media");
const DESKTOP_BRANDING_DIR = path.join(ROOT, "apps", "desktop", "branding");
const MSIX_ASSETS_DIR = path.join(ROOT, "apps", "desktop", "windows", "msix-assets");

const MSIX_TARGETS = [
  { key: "msix-50", file: "StoreLogo.png", width: 50, height: 50 },
  { key: "msix-44", file: "Square44x44Logo.png", width: 44, height: 44 },
  { key: "msix-150", file: "Square150x150Logo.png", width: 150, height: 150 },
  { key: "msix-310x150", file: "Wide310x150Logo.png", width: 310, height: 150, iconSize: 120 },
];

/** The branch alone, in the colour of the text around it, for places too small for the full tile. */
function buildMarkSvg(logoSvg) {
  const mark = logoSvg.match(/<g id="vsLogoMark"[\s\S]*?<\/g>/)?.[0];
  if (!mark) throw new Error('assets/logo.svg must keep its branch in <g id="vsLogoMark">.');
  const shape = mark.replace(' id="vsLogoMark"', "").replaceAll("url(#vsLogoBranch)", "currentColor");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="8 8 48 48" fill="none">\n  ${shape}\n</svg>\n`;
}

function findBrowserBinary() {
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          ]
        : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];

  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

function killProcessTree(proc) {
  if (!proc?.pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      proc.kill("SIGKILL");
    }
  } catch {
    // Ignore if already exited.
  }
}

async function waitForJson(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      // Retry until ready.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for CDP at ${url}`);
}

async function rasterizeViaBrowser(browserPath, svgContent, targets) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-logo-cdp-"));
  const port = 19333;
  const proc = spawn(
    browserPath,
    [
      "--headless=new",
      "--disable-gpu",
      `--remote-debugging-port=${port}`,
      "--remote-allow-origins=*",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  try {
    const targetsJson = targets.map((t) =>
      typeof t === "number" ? { key: String(t), width: t, height: t, iconSize: t } : { iconSize: Math.min(t.width, t.height), ...t },
    );
    const cdpTargets = await waitForJson(`http://127.0.0.1:${port}/json/list`);
    const pageTarget = cdpTargets.find((t) => t.type === "page") ?? cdpTargets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("No CDP page target found.");
    }

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });

    let msgId = 1;
    const sendCdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        const onMsg = (event) => {
          const msg = JSON.parse(String(event.data));
          if (msg.id !== id) return;
          ws.removeEventListener("message", onMsg);
          if (msg.error) reject(new Error(msg.error.message));
          else resolve(msg.result);
        };
        ws.addEventListener("message", onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    await sendCdp("Runtime.enable");
    const expr = `(async () => {
      const svg = ${JSON.stringify(svgContent)};
      const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      const img = new Image();
      img.src = url;
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
      const out = {};
      for (const t of ${JSON.stringify(targetsJson)}) {
        const c = document.createElement("canvas");
        c.width = t.width;
        c.height = t.height;
        const ctx = c.getContext("2d");
        ctx.clearRect(0, 0, t.width, t.height);
        const dx = Math.round((t.width - t.iconSize) / 2);
        const dy = Math.round((t.height - t.iconSize) / 2);
        ctx.drawImage(img, dx, dy, t.iconSize, t.iconSize);
        out[t.key] = c.toDataURL("image/png").split(",")[1];
      }
      return out;
    })()`;

    const evalRes = await sendCdp("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    ws.close();

    const b64Map = evalRes.result.value;
    const out = {};
    for (const t of targetsJson) {
      out[t.key] = Buffer.from(b64Map[t.key], "base64");
    }
    return out;
  } finally {
    killProcessTree(proc);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Ignore transient Windows file lock on temp profile dir.
    }
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function renderFallbackPng(width, height = width) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      raw[px] = 27;
      raw[px + 1] = 96;
      raw[px + 2] = 67;
      raw[px + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function buildIcoFromPngs(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(entries.length * 16);
  let offset = 6 + dir.length;
  for (let i = 0; i < entries.length; i++) {
    const { size, png } = entries[i];
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
  }

  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

/** Apple icon container; ic07-ic10 hold PNG data at 128, 256, 512 and 1024 px. */
function buildIcnsFromPngs(pngBySize) {
  const types = { 128: "ic07", 256: "ic08", 512: "ic09", 1024: "ic10" };
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, "ascii");
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  };
  const body = Object.entries(types).map(([size, type]) => chunk(type, pngBySize[size]));
  return chunk("icns", Buffer.concat(body));
}

async function main() {
  if (!fs.existsSync(LOGO_SVG_PATH)) {
    throw new Error(`Missing source logo: ${LOGO_SVG_PATH}`);
  }
  const svgContent = fs.readFileSync(LOGO_SVG_PATH, "utf8").trim();
  if (!svgContent.includes("<svg")) {
    throw new Error("assets/logo.svg must contain a valid <svg> root element.");
  }

  for (const target of SVG_TARGETS) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${svgContent}\n`, "utf8");
  }

  fs.mkdirSync(VSCODE_EXT_MEDIA_DIR, { recursive: true });
  fs.writeFileSync(path.join(VSCODE_EXT_MEDIA_DIR, "activity-icon.svg"), buildMarkSvg(svgContent), "utf8");
  fs.mkdirSync(DESKTOP_BRANDING_DIR, { recursive: true });
  fs.writeFileSync(path.join(DESKTOP_BRANDING_DIR, "mark.svg"), buildMarkSvg(svgContent), "utf8");

  if (fs.existsSync(PREVIEW_HTML_PATH)) {
    const html = fs.readFileSync(PREVIEW_HTML_PATH, "utf8");
    const markerRegex = /<!-- STUDIO_LOGO_SVG_START -->[\s\S]*?<!-- STUDIO_LOGO_SVG_END -->/;
    const replacement = `<!-- STUDIO_LOGO_SVG_START -->\n  <script id="studio-logo-data" type="image/svg+xml">${svgContent}</script>\n  <!-- STUDIO_LOGO_SVG_END -->`;
    if (markerRegex.test(html)) {
      fs.writeFileSync(PREVIEW_HTML_PATH, html.replace(markerRegex, replacement), "utf8");
    }
  }

  const browser = findBrowserBinary();
  const baseSizes = [32, 128, 256, 512, 1024];
  let pngMap;
  if (browser) {
    pngMap = await rasterizeViaBrowser(browser, svgContent, [...baseSizes, ...MSIX_TARGETS]);
  } else {
    pngMap = {};
    for (const size of baseSizes) pngMap[size] = renderFallbackPng(size);
    for (const t of MSIX_TARGETS) pngMap[t.key] = renderFallbackPng(t.width, t.height);
  }

  fs.writeFileSync(path.join(VSCODE_EXT_MEDIA_DIR, "icon.png"), pngMap[128]);
  fs.writeFileSync(path.join(DESKTOP_BRANDING_DIR, "icon-128.png"), pngMap[128]);
  fs.writeFileSync(path.join(DESKTOP_BRANDING_DIR, "icon-256.png"), pngMap[256]);
  fs.writeFileSync(
    path.join(DESKTOP_BRANDING_DIR, "icon.ico"),
    buildIcoFromPngs([
      { size: 32, png: pngMap[32] },
      { size: 256, png: pngMap[256] },
    ]),
  );

  fs.writeFileSync(path.join(DESKTOP_BRANDING_DIR, "icon.icns"), buildIcnsFromPngs(pngMap));

  fs.mkdirSync(MSIX_ASSETS_DIR, { recursive: true });
  for (const t of MSIX_TARGETS) {
    fs.writeFileSync(path.join(MSIX_ASSETS_DIR, t.file), pngMap[t.key]);
  }

  console.log(
    `Logo synced (${browser ? "browser-rasterized" : "fallback-png"}): ext/desktop SVG + logo-preview.html + extension icon.png + desktop branding PNG/ICO/ICNS + MSIX assets.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
