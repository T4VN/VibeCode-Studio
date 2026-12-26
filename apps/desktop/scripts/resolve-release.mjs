import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeReleaseVersion,
  readAppVersion,
  RELEASE_REPO,
  releaseTag,
  suggestNextPatchVersion,
} from "./lib/release.mjs";

/**
 * Picks one VSCodium upstream base tag for all platforms, resolves the unified Vibecode Studio
 * release version from root package.json (`1.0.1`), and guards against accidentally overwriting
 * an already-published GitHub Release of the same version.
 */
export async function resolveRelease({
  env = process.env,
  fetchImpl = globalThis.fetch,
  rootDir,
} = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "vibecode-studio-builder",
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;

  const upstreamRes = await fetchImpl("https://api.github.com/repos/VSCodium/vscodium/releases/latest", {
    headers,
  });
  if (!upstreamRes.ok) {
    throw new Error(`Failed to query VSCodium releases: HTTP ${upstreamRes.status}`);
  }

  const upstream = (await upstreamRes.json()).tag_name;
  const baseVersion = readAppVersion(rootDir);
  const version = computeReleaseVersion(baseVersion, env.VIBECODE_REVISION);
  const tag = releaseTag(version);

  const repo = env.GITHUB_REPOSITORY || RELEASE_REPO;
  const existingRes = await fetchImpl(
    `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`,
    { headers },
  );
  if (existingRes.status === 200) {
    const existing = await existingRes.json();
    if (!existing?.draft) {
      const next = suggestNextPatchVersion(baseVersion);
      const msg =
        `GitHub Release "${tag}" (version ${version}) is already published. ` +
        `Run \`npm run version:sync -- ${next}\` to bump the unified App + Extension version before releasing.`;
      if (env.VIBECODE_PUBLISH !== "false") {
        throw new Error(msg);
      }
      process.stderr.write(`Warning: ${msg}\n`);
    }
  } else if (existingRes.status !== 404) {
    throw new Error(`Failed to check existing GitHub Release "${tag}" in ${repo}: HTTP ${existingRes.status}`);
  }

  return { upstream, version, tag };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { upstream, version, tag } = await resolveRelease();
  const output = `upstream=${upstream}\nversion=${version}\ntag=${tag}\n`;
  process.stdout.write(output);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, output);
}
