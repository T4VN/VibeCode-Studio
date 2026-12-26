import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const extRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Ensure dist/extension.cjs is built first
execFileSync(process.execPath, [path.join(extRoot, "scripts", "build-ext.mjs")], {
  stdio: "inherit",
});

function escapeXml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  // Valid deterministic DOS date (1980-01-01 00:00:00) so strict ZIP readers never see month/day 0.
  const dosTime = 0x0000;
  const dosDate = 0x0021;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
    const compressed = deflateRawSync(rawData);
    const crc = crc32(rawData);

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // Deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawData.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);

    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawData.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);

    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

const pkg = JSON.parse(readFileSync(path.join(extRoot, "package.json"), "utf8").replace(/^\uFEFF/, ""));
const nlsEnPath = path.join(extRoot, "package.nls.json");
const nlsViPath = path.join(extRoot, "package.nls.vi.json");
const nlsEn = existsSync(nlsEnPath)
  ? JSON.parse(readFileSync(nlsEnPath, "utf8").replace(/^\uFEFF/, ""))
  : {};
function resolveNls(raw) {
  return String(raw ?? "").replace(/^%([^%]+)%$/, (_m, key) =>
    typeof nlsEn[key] === "string" ? nlsEn[key] : `%${key}%`,
  );
}
const resolvedDisplayName = resolveNls(pkg.displayName);
const resolvedDescription = resolveNls(pkg.description);
const repoUrl =
  (typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url) ||
  "https://github.com/T4VN/VibeCode-Studio.git";
const homepageUrl = pkg.homepage || "https://vibecode.t4vn.com";
const supportUrl =
  (typeof pkg.bugs === "string" ? pkg.bugs : pkg.bugs?.url) ||
  "https://github.com/T4VN/VibeCode-Studio/issues";
const qnaUrl = typeof pkg.qna === "string" ? pkg.qna : supportUrl;

const contentTypesXml = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="md" ContentType="text/markdown"/>
  <Default Extension="txt" ContentType="text/plain"/>
  <Default Extension="cjs" ContentType="application/javascript"/>
  <Default Extension="svg" ContentType="image/svg+xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
</Types>
`;

const vsixManifestXml = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(pkg.name)}" Version="${escapeXml(pkg.version)}" Publisher="${escapeXml(pkg.publisher)}"/>
    <DisplayName>${escapeXml(resolvedDisplayName)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(resolvedDescription)}</Description>
    <Tags>${escapeXml((pkg.keywords || []).join(","))}</Tags>
    <Categories>${escapeXml((pkg.categories || []).join(","))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(pkg.engines?.vscode || "^1.90.0")}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="${escapeXml((pkg.extensionDependencies || []).join(","))}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="${escapeXml((pkg.extensionPack || []).join(","))}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="${existsSync(nlsViPath) ? "vi" : ""}"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="${escapeXml(repoUrl)}"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Getstarted" Value="${escapeXml(homepageUrl)}"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.GitHub" Value="${escapeXml(repoUrl)}"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="${escapeXml(supportUrl)}"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Learn" Value="${escapeXml(homepageUrl)}"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value="${escapeXml(pkg.galleryBanner?.color || "#121715")}"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value="${escapeXml(pkg.galleryBanner?.theme || "dark")}"/>
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true"/>
      <Property Id="Microsoft.VisualStudio.Services.CustomerQnALink" Value="${escapeXml(qnaUrl)}"/>
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/media/icon.png</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.png" Addressable="true"/>
  </Assets>
</PackageManifest>
`;

const entries = [
  { name: "[Content_Types].xml", data: contentTypesXml },
  { name: "extension.vsixmanifest", data: vsixManifestXml },
  { name: "extension/package.json", data: readFileSync(path.join(extRoot, "package.json")) },
  ...(existsSync(nlsEnPath) ? [{ name: "extension/package.nls.json", data: readFileSync(nlsEnPath) }] : []),
  ...(existsSync(nlsViPath) ? [{ name: "extension/package.nls.vi.json", data: readFileSync(nlsViPath) }] : []),
  { name: "extension/README.md", data: readFileSync(path.join(extRoot, "README.md")) },
  { name: "extension/CHANGELOG.md", data: readFileSync(path.join(extRoot, "CHANGELOG.md")) },
  { name: "extension/LICENSE.txt", data: readFileSync(path.join(extRoot, "..", "..", "LICENSE")) },
  { name: "extension/dist/extension.cjs", data: readFileSync(path.join(extRoot, "dist", "extension.cjs")) },
];

function collectDirFiles(dir, prefix) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const zipPath = `${prefix}/${name}`;
    const st = statSync(full);
    if (st.isDirectory()) {
      collectDirFiles(full, zipPath);
    } else if (st.isFile()) {
      entries.push({ name: zipPath, data: readFileSync(full) });
    }
  }
}

collectDirFiles(path.join(extRoot, "themes"), "extension/themes");
collectDirFiles(path.join(extRoot, "media"), "extension/media");

const buildDir = path.join(extRoot, "build");
mkdirSync(buildDir, { recursive: true });
const outVsixName = `${pkg.name}-${pkg.version}.vsix`;
for (const existing of readdirSync(buildDir)) {
  if (existing.startsWith(`${pkg.name}-`) && existing.endsWith(".vsix") && existing !== outVsixName) {
    rmSync(path.join(buildDir, existing), { force: true });
  }
}
const outVsix = path.join(buildDir, outVsixName);
writeFileSync(outVsix, createZip(entries));
console.log(`[pack:vsix] Wrote ${outVsix} (${entries.length} entries)`);
