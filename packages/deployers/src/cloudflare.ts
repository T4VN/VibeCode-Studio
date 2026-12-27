import { sanitizeProjectSlug } from "./security.ts";
import type { DeployFile } from "./types.ts";

/** Versions that `cf dev`, `cf build` and `cf deploy` need in the project itself. */
export const CF_DEV_DEPENDENCIES: Readonly<Record<string, string>> = {
  "@cloudflare/vite-plugin": "^2.2.0",
  "@cloudflare/workers-types": "^5.20261217.1",
  "@types/node": "^22.20.8",
  cf: "^1.2.0",
  typescript: "^7.1.2",
  vite: "^8.4.4",
};

function cfPackageJson(name: string): DeployFile {
  return {
    path: "package.json",
    contentType: "application/json",
    content: JSON.stringify(
      {
        name,
        version: "1.0.0",
        private: true,
        type: "module",
        scripts: { dev: "cf dev", build: "cf build", deploy: "cf deploy" },
        devDependencies: CF_DEV_DEPENDENCIES,
      },
      null,
      2,
    ),
  };
}

/**
 * Vite takes only index.html and what it can bundle. Of a site without a build it would leave out the
 * other pages and every script without type="module", so such a site goes online file by file.
 */
const SITE_VITE_CONFIG = String.raw`import fs from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, type Plugin } from "vite";

const read = (file: string): string => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");

/** React, Vue, TypeScript and npm packages need a build. Plain HTML, CSS and JavaScript do not. */
function isPlainSite(): boolean {
  const html = read("index.html");
  const packages = (JSON.parse(read("package.json") || "{}") as { dependencies?: object }).dependencies ?? {};
  return html !== "" && Object.keys(packages).length === 0 && !/\ssrc=["']?(?:\.?\/)?(?:src\/|[^"'\s>]+\.(?:tsx?|jsx|vue|svelte)\b)/i.test(html);
}

// Only these files go online, and never the ones that are yours alone.
const WEB_FILE =
  /\.(?:html?|css|js|mjs|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|txt|xml|webmanifest|pdf|mp3|mp4|webm)$/i;
const NOT_ONLINE =
  /(?:^|\/)(?:\.|node_modules\/)|^(?:src|dist|build|out|tests?|workers|workflows|migrations)\/|^(?:package|package-lock|tsconfig[^/]*|requirements)\.(?:json|txt)$|^[^/]+\.config\.m?js$/i;

/** Puts the files of a plain site online as you wrote them. */
const plainSite = (): Plugin => ({
  name: "plain-site",
  enforce: "post",
  applyToEnvironment: (environment) => environment.name === "client",
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      // Vite read a script with type="module": it can import TypeScript or styles, so that result stays.
      const hasModules = Object.values(bundle).some((file) => file.type === "chunk");
      if (!hasModules) for (const name of Object.keys(bundle)) delete bundle[name];
      const add = (folder: string): void => {
        for (const entry of fs.readdirSync(folder || ".", { withFileTypes: true })) {
          const file = folder + entry.name;
          if (NOT_ONLINE.test(entry.isDirectory() ? file + "/" : file)) continue;
          if (entry.isDirectory()) add(file + "/");
          else if (entry.isFile() && WEB_FILE.test(file) && !(file in bundle)) {
            this.emitFile({ type: "asset", fileName: file, source: fs.readFileSync(file) });
          }
        }
      };
      add("");
    },
  },
});

export default defineConfig({
  publicDir: "src/public",
  plugins: [cloudflare(), isPlainSite() && plainSite()],
});
`;

export interface CronWorkerSpec {
  /** Folder of its own, so that it never touches the site of the project. */
  readonly folder: string;
  readonly name: string;
  /** Five fields, already in the form Cloudflare reads. */
  readonly schedule: string;
  /** The `env` entries of the config, one per line. Secrets are only named here, never given. */
  readonly env?: readonly string[];
  /** Code of src/index.ts, with a scheduled() handler. */
  readonly code: string;
  readonly otherFiles?: readonly DeployFile[];
}

/** A small project that runs with `cf dev` and goes online with `cf deploy`. */
export function buildCronWorkerFiles(spec: CronWorkerSpec): DeployFile[] {
  const env = spec.env ?? [];
  const inFolder = (file: DeployFile): DeployFile => ({ ...file, path: `${spec.folder}/${file.path}` });
  return [
    cfPackageJson(spec.name),
    {
      path: "cloudflare.config.ts",
      contentType: "text/typescript",
      content: `import { ${env.length > 0 ? "bindings, " : ""}defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "${spec.name}",
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-12-01",
${env.length > 0 ? `    env: {\n${env.map((line) => `      ${line}`).join("\n")}\n    },\n` : ""}    // UTC, 7 hours behind Vietnam.
    triggers: [triggers.scheduled({ schedule: "${spec.schedule}" })],
  },
});
`,
    },
    {
      path: "vite.config.ts",
      contentType: "text/typescript",
      content: `import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({ plugins: [cloudflare()] });
`,
    },
    {
      path: "tsconfig.json",
      contentType: "application/json",
      content: `${JSON.stringify(
        {
          compilerOptions: {
            target: "ESNext",
            module: "ESNext",
            moduleResolution: "Bundler",
            types: ["@cloudflare/workers-types"],
            strict: true,
            skipLibCheck: true,
            noEmit: true,
          },
          include: ["src"],
        },
        null,
        2,
      )}\n`,
    },
    { path: "src/index.ts", contentType: "text/typescript", content: spec.code },
    ...(spec.otherFiles ?? []),
  ].map(inFolder);
}

/**
 * Wraps workspace files into a ready-to-run CF-ViCode project bundle (`cloudflare.config.ts` + `@cloudflare/vite-plugin`).
 */
export function buildCfVicodeProjectBundle(
  projectName: string,
  files: readonly DeployFile[],
): DeployFile[] {
  const slug = sanitizeProjectSlug(projectName);
  const byPath = new Map<string, DeployFile>();

  for (const file of files) {
    const cleanPath = file.path.replace(/^\/+/, "");
    if (!cleanPath || cleanPath.includes("..")) continue;
    const isAlreadySrcOrRoot =
      cleanPath.startsWith("src/") ||
      cleanPath === "package.json" ||
      cleanPath === "cloudflare.config.ts" ||
      cleanPath === "vite.config.ts" ||
      cleanPath === "tsconfig.json";
    const targetPath = isAlreadySrcOrRoot ? cleanPath : `src/public/${cleanPath}`;
    byPath.set(targetPath, { ...file, path: targetPath });
  }

  if (!byPath.has("package.json")) {
    byPath.set("package.json", cfPackageJson(slug));
  }

  if (!byPath.has("cloudflare.config.ts")) {
    byPath.set("cloudflare.config.ts", {
      path: "cloudflare.config.ts",
      contentType: "text/typescript",
      content: `import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "${slug}",
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-12-01",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "single-page-application",
      runWorkerFirst: false,
    },
    env: {
      ASSETS: bindings.assets(),
    },
  },
});
`,
    });
  }

  if (!byPath.has("vite.config.ts")) {
    byPath.set("vite.config.ts", {
      path: "vite.config.ts",
      contentType: "text/typescript",
      content: SITE_VITE_CONFIG,
    });
  }

  if (!byPath.has("src/index.ts")) {
    byPath.set("src/index.ts", {
      path: "src/index.ts",
      contentType: "text/typescript",
      content: `interface Env {
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return Response.json({ status: "ok", app: "${slug}" });
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  },
};
`,
    });
  }

  return Array.from(byPath.values());
}
