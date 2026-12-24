import fs from "node:fs";
import { computeReleaseVersion, releaseTag } from "./lib/release.mjs";

// Picks one VSCodium release for all platforms and prints the matching Vibecode version.
const headers = { Accept: "application/vnd.github+json", "User-Agent": "vibecode-studio-builder" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const res = await fetch("https://api.github.com/repos/VSCodium/vscodium/releases/latest", { headers });
if (!res.ok) throw new Error(`Failed to query VSCodium releases: HTTP ${res.status}`);

const upstream = (await res.json()).tag_name;
const version = computeReleaseVersion(upstream, process.env.VIBECODE_REVISION);
const output = `upstream=${upstream}\nversion=${version}\ntag=${releaseTag(version)}\n`;
process.stdout.write(output);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, output);
