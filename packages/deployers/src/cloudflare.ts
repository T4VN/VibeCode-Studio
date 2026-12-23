import { sanitizeProjectSlug, scanFilesForLeakedSecrets } from "./security.ts";
import type { DeployFile, DeployRequest, DeployResult } from "./types.ts";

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

/**
 * Deploys to the user's own Cloudflare account:
 * - On Desktop IDE with `desktopRunCommand`, executes `cf deploy` directly in the workspace.
 * - Otherwise, if `providerToken` & `accountId` are provided, uploads a Worker script via Cloudflare API.
 * - Always returns the generated `cf-vicode` bundle as `artifacts` if credentials/CLI are absent.
 */
export async function deployToCloudflare(
  req: DeployRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<DeployResult> {
  const leaks = scanFilesForLeakedSecrets(req.files);
  if (leaks.length > 0) {
    return {
      ok: false,
      target: "cloudflare",
      message: `Deploy blocked due to potential leaked secrets: ${leaks.join("; ")}`,
    };
  }

  const bundle = buildCfVicodeProjectBundle(req.projectName, req.files);

  if (req.edition === "desktop" && req.desktopRunCommand) {
    const result = await req.desktopRunCommand("cf", ["deploy"]);
    if (result.code === 0) {
      const match = result.stdout.match(/https:\/\/[^\s]+/);
      return {
        ok: true,
        target: "cloudflare",
        url: match?.[0],
        message: result.stdout.trim() || "Deployed via local `cf deploy`.",
        artifacts: bundle,
      };
    }
    return {
      ok: false,
      target: "cloudflare",
      message: result.stderr.trim() || result.stdout.trim() || `cf deploy exited with code ${result.code}.`,
      artifacts: bundle,
    };
  }

  if (!req.providerToken || !req.accountId) {
    return {
      ok: false,
      target: "cloudflare",
      message:
        "Provide your Cloudflare Account ID & API Token (or run `cf deploy` in Desktop IDE). Generated CF-ViCode bundle in artifacts.",
      artifacts: bundle,
    };
  }

  const scriptName = sanitizeProjectSlug(req.projectName);
  const workerEntry = bundle.find((f) => f.path === "src/index.ts");
  if (!workerEntry) {
    return {
      ok: false,
      target: "cloudflare",
      message: "Missing src/index.ts in CF-ViCode bundle.",
      artifacts: bundle,
    };
  }

  const form = new FormData();
  form.append(
    "metadata",
    new Blob(
      [
        JSON.stringify({
          main_module: "index.js",
          compatibility_date: "2026-12-01",
        }),
      ],
      { type: "application/json" },
    ),
  );
  form.append(
    "index.js",
    new Blob([workerEntry.content], { type: "application/javascript+module" }),
    "index.js",
  );

  try {
    const res = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(req.accountId)}/workers/scripts/${encodeURIComponent(scriptName)}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${req.providerToken}`,
        },
        body: form,
      },
    );

    const payload = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      errors?: Array<{ message?: string }>;
    };

    if (!res.ok || payload.success === false) {
      const errMsg = payload.errors?.map((e) => e.message).filter(Boolean).join("; ");
      return {
        ok: false,
        target: "cloudflare",
        message: errMsg || `Cloudflare API error (HTTP ${res.status}).`,
        artifacts: bundle,
      };
    }

    return {
      ok: true,
      target: "cloudflare",
      message: `Uploaded Worker "${scriptName}" to Cloudflare account ${req.accountId}.`,
      artifacts: bundle,
    };
  } catch (err) {
    return {
      ok: false,
      target: "cloudflare",
      message: err instanceof Error ? err.message : "Network error calling Cloudflare API.",
      artifacts: bundle,
    };
  }
}
