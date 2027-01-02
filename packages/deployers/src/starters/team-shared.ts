import { CF_DEV_DEPENDENCIES } from "../cloudflare.ts";
import type { DeployFile } from "../types.ts";

export const TEAM_SPACE_PASSCODE_HELPER_TS = `export function verifyTeamPasscode(request: Request, expected?: string): boolean {
  const cleanExpected = (expected ?? "").trim();
  if (!cleanExpected) return true;
  const provided = (request.headers.get("x-team-passcode") ?? "").trim();
  const enc = new TextEncoder();
  const a = enc.encode(cleanExpected);
  const b = enc.encode(provided);
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw: unknown = await request.json();
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    return raw as Record<string, unknown>;
  } catch {
    return null;
  }
}
`;

export function buildTeamSpaceInfraFiles(
  slug: string,
  workerModuleFile: string,
  seedFile: string,
): DeployFile[] {
  return [
    {
      path: "package.json",
      content: `${JSON.stringify(
        {
          name: slug,
          version: "1.0.0",
          private: true,
          type: "module",
          scripts: { dev: "cf dev", build: "cf build", deploy: "cf deploy" },
          devDependencies: CF_DEV_DEPENDENCIES,
        },
        null,
        2,
      )}\n`,
    },
    {
      path: "cloudflare.config.ts",
      content: `import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: ${JSON.stringify(slug)},
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-12-01",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "single-page-application",
      runWorkerFirst: false,
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ databaseName: ${JSON.stringify(`${slug}-db`)} }),
    },
  },
});
`,
    },
    {
      path: "vite.config.ts",
      content: `import fs from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, type Plugin } from "vite";

const ROOT_ASSETS = ["index.html", "styles.css", "app.js", ${JSON.stringify(seedFile)}] as const;

const rootAssets = (): Plugin => ({
  name: "root-assets",
  enforce: "post",
  applyToEnvironment: (env) => env.name === "client",
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      for (const key of Object.keys(bundle)) delete bundle[key];
      for (const file of ROOT_ASSETS) {
        if (fs.existsSync(file)) {
          this.emitFile({ type: "asset", fileName: file, source: fs.readFileSync(file) });
        }
      }
    },
  },
});

export default defineConfig({
  publicDir: false,
  plugins: [cloudflare(), rootAssets()],
});
`,
    },
    {
      path: "tsconfig.json",
      content: `${JSON.stringify(
        {
          compilerOptions: {
            target: "ESNext",
            module: "ESNext",
            moduleResolution: "Bundler",
            allowImportingTsExtensions: true,
            types: ["@cloudflare/workers-types", "node"],
            strict: true,
            skipLibCheck: true,
            noEmit: true,
          },
          include: ["src", "worker", "cloudflare.config.ts", "vite.config.ts"],
        },
        null,
        2,
      )}\n`,
    },
    {
      path: "src/index.ts",
      content: `import spaceWorker, { type Env as SpaceEnv } from "../worker/${workerModuleFile}";

export interface Env extends SpaceEnv {
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return spaceWorker.fetch(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  },
};
`,
    },
  ];
}
