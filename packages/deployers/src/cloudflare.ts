import { sanitizeProjectSlug } from "./security.ts";
import type { DeployFile } from "./types.ts";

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
    byPath.set("package.json", {
      path: "package.json",
      contentType: "application/json",
      content: JSON.stringify(
        {
          name: slug,
          version: "1.0.0",
          private: true,
          type: "module",
          scripts: {
            dev: "cf dev",
            build: "cf build",
            deploy: "cf deploy",
          },
          devDependencies: {
            "@cloudflare/vite-plugin": "^2.2.0",
            "@cloudflare/workers-types": "^5.20261217.1",
            cf: "^1.2.0",
            typescript: "^7.1.2",
            vite: "^8.4.4",
          },
        },
        null,
        2,
      ),
    });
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
      content: `import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  publicDir: "src/public",
  plugins: [cloudflare()],
});
`,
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
