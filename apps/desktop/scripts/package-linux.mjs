import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assetNames } from "./lib/release.mjs";

const DESKTOP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE = "vibecode-studio";
const APP_DIR = "usr/share/vibecode";

// The libraries that VSCodium's own .deb asks for.
const DEPENDS = [
  "ca-certificates",
  "libasound2t64 (>= 1.2.12) | libasound2 (>= 1.0.17)",
  "libatk-bridge2.0-0 (>= 2.5.3)",
  "libatk1.0-0 (>= 2.11.90)",
  "libatspi2.0-0 (>= 2.9.90)",
  "libc6 (>= 2.29)",
  "libcairo2 (>= 1.6.0)",
  "libcups2 (>= 1.6.0)",
  "libcurl3-gnutls | libcurl3-nss | libcurl4 | libcurl3",
  "libdbus-1-3 (>= 1.9.14)",
  "libexpat1 (>= 2.1~beta3)",
  "libgbm1 (>= 17.1.0~rc2)",
  "libglib2.0-0 (>= 2.39.4)",
  "libgtk-3-0 (>= 3.9.10)",
  "libnspr4 (>= 2:4.9-2~)",
  "libnss3 (>= 2:3.30)",
  "libpango-1.0-0 (>= 1.14.0)",
  "libstdc++6 (>= 5.2)",
  "libudev1 (>= 183)",
  "libx11-6 (>= 2:1.4.99.1)",
  "libxcb1 (>= 1.9.2)",
  "libxcomposite1 (>= 1:0.4.4-1)",
  "libxdamage1 (>= 1:1.1)",
  "libxext6",
  "libxfixes3",
  "libxkbcommon0 (>= 0.5.0)",
  "libxkbfile1 (>= 1:1.1.0)",
  "libxrandr2",
  "xdg-utils (>= 1.0.2)",
];

/** The text files of the package, by path. Menus, icons and file types need no install script. */
export function debFiles(product, installedKb) {
  const id = product.linuxDesktopName;
  const app = `/${APP_DIR}/${product.applicationName}`;
  return {
    "DEBIAN/control": `Package: ${PACKAGE}
Version: ${product.version}
Section: devel
Priority: optional
Architecture: amd64
Maintainer: T4VN <security@t4vn.com>
Homepage: https://vibecode.t4vn.com
Installed-Size: ${installedKb}
Depends: ${DEPENDS.join(", ")}
Description: ${product.nameLong}
 Free, open-source AI coding team for beginners (Teach), pro devs (Vibe),
 and FDEs. Built on Code-OSS / VSCodium with BYOK, official CLIs, Ollama,
 n8n workflows, and 1-click multi-cloud deployment.
`,
    [`usr/share/applications/${id}.desktop`]: `[Desktop Entry]
Name=${product.nameLong}
Comment=Code with AI
Comment[vi]=Lập trình cùng AI
GenericName=Text Editor
Exec=${app} %F
Icon=${product.linuxIconName}
Type=Application
StartupNotify=false
StartupWMClass=${id}
Categories=TextEditor;Development;IDE;
MimeType=text/plain;inode/directory;application/x-vibecode-workspace;
Actions=new-empty-window;
Keywords=vibecode;code;editor;

[Desktop Action new-empty-window]
Name=New Empty Window
Name[vi]=Cửa sổ trống mới
Exec=${app} --new-window %F
Icon=${product.linuxIconName}
`,
    [`usr/share/applications/${id}.UrlHandler.desktop`]: `[Desktop Entry]
Name=${product.nameLong} - URL Handler
Exec=${app} --open-url %U
Icon=${product.linuxIconName}
Type=Application
NoDisplay=true
StartupNotify=true
Categories=TextEditor;Development;IDE;
MimeType=x-scheme-handler/${product.urlProtocol};
`,
    "usr/share/mime/packages/vibecode-workspace.xml": `<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-vibecode-workspace">
    <comment>${product.nameLong} Workspace</comment>
    <glob pattern="*.code-workspace"/>
  </mime-type>
</mime-info>
`,
  };
}

function buildDeb({ appDir, outDir }) {
  const product = JSON.parse(
    fs.readFileSync(path.join(appDir, "resources", "app", "product.json"), "utf8"),
  );
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-deb-"));
  try {
    fs.chmodSync(root, 0o755);
    const dest = path.join(root, APP_DIR);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    execFileSync("cp", ["-a", appDir, dest]);
    // The browser sandbox needs this where the system does not let normal users create one.
    fs.chmodSync(path.join(dest, "chrome-sandbox"), 0o4755);

    fs.mkdirSync(path.join(root, "usr", "bin"), { recursive: true });
    fs.symlinkSync("../share/vibecode/bin/vibecode", path.join(root, "usr", "bin", "vibecode"));

    const copies = {
      "usr/share/icons/hicolor/128x128/apps": ["branding/icon-128.png", `${product.linuxIconName}.png`],
      "usr/share/icons/hicolor/256x256/apps": ["branding/icon-256.png", `${product.linuxIconName}.png`],
      [`usr/share/doc/${PACKAGE}`]: ["../../LICENSE", "copyright"],
    };
    for (const [dir, [from, name]] of Object.entries(copies)) {
      fs.mkdirSync(path.join(root, dir), { recursive: true });
      fs.copyFileSync(path.join(DESKTOP_DIR, from), path.join(root, dir, name));
    }

    const installedKb = Number(execFileSync("du", ["-sk", root], { encoding: "utf8" }).split("\t")[0]);
    for (const [file, text] of Object.entries(debFiles(product, installedKb))) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    }
    // Everyone may read the app, and only its owner (root) may change it.
    execFileSync("chmod", ["-R", "u+rwX,go+rX,go-w", root]);

    fs.mkdirSync(outDir, { recursive: true });
    const deb = path.join(outDir, assetNames.linuxDeb(product.version));
    execFileSync("dpkg-deb", ["--root-owner-group", "-Zxz", "--build", root, deb], { stdio: "inherit" });
    return deb;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function main() {
  if (process.platform !== "linux") throw new Error("The .deb can only be built on Linux.");
  const outDistro = path.join(DESKTOP_DIR, "out-distro");
  const deb = buildDeb({ appDir: path.join(outDistro, "linux-x64"), outDir: path.join(outDistro, "release") });
  console.log(`Packaged ${deb}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
