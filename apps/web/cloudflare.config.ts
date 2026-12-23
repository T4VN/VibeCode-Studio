import { defineConfig, bindings } from "cf/config";

export default defineConfig(({ mode }) => {
  if (mode === "studio") {
    // Account 1 (t4vn.com): Web Studio UI at https://vibecode.t4vn.com
    return {
      worker: {
        name: "vibecode-studio-ui",
        entrypoint: "./src/index.ts",
        compatibilityDate: "2026-12-01",
        // domains: ["vibecode.t4vn.com"], // Uncomment for Account 1 custom domain deploy
        assets: {
          htmlHandling: "auto-trailing-slash",
          notFoundHandling: "single-page-application",
          runWorkerFirst: false,
        },
        env: {
          ASSETS: bindings.assets(),
          HOST_ROLE: bindings.text("studio-only"),
          ACCOUNT_ISSUER: bindings.text("https://account.t4vn.com"),
          OAUTH_CLIENT_ID: bindings.text("vibecode-web"),
          SDK_API_ORIGIN: bindings.text("https://api.sdk.io.vn"),
          STUDIO_HOSTS: bindings.text("vibecode.t4vn.com,t4vn.com,www.t4vn.com"),
          DEV_AUTH_MOCK: bindings.text("0"),
          SITE_TTL_HOURS: bindings.text("48"),
        },
      },
    };
  }

  if (mode === "sdk-host") {
    // Account 2 (sdk.io.vn): End-User Multisite & Publish API (api.sdk.io.vn + *.sdk.io.vn)
    return {
      worker: {
        name: "vibecode-sdk-multisite",
        entrypoint: "./src/index.ts",
        compatibilityDate: "2026-12-01",
        triggers: [{ type: "scheduled", schedule: "0 */6 * * *" }],
        assets: {
          runWorkerFirst: true,
        },
        env: {
          HOST_ROLE: bindings.text("sdk-only"),
          ACCOUNT_ISSUER: bindings.text("https://account.t4vn.com"),
          OAUTH_CLIENT_ID: bindings.text("vibecode-web"),
          STUDIO_HOSTS: bindings.text("vibecode.t4vn.com,t4vn.com,www.t4vn.com"),
          API_HOSTS: bindings.text("api.sdk.io.vn"),
          WILDCARD_ROOT_DOMAIN: bindings.text("sdk.io.vn"),
          DEV_AUTH_MOCK: bindings.text("0"),
          SITE_TTL_HOURS: bindings.text("48"),
          // Uncomment Free Tier bindings on Account 2 when deploying to production:
          // DB: bindings.d1({ name: "vibecode-studio-db" }),
          // SITES_KV: bindings.kv(),
          // SITES_R2: bindings.r2({ name: "vibecode-studio-sites" }),
        },
      },
    };
  }

  // Default / development: hybrid local mode (`cf dev` / default `cf build`)
  return {
    worker: {
      name: "vibecode-studio-web",
      entrypoint: "./src/index.ts",
      compatibilityDate: "2026-12-01",
      assets: {
        htmlHandling: "auto-trailing-slash",
        notFoundHandling: "single-page-application",
        runWorkerFirst: true,
      },
      env: {
        ASSETS: bindings.assets(),
        HOST_ROLE: bindings.text("hybrid"),
        ACCOUNT_ISSUER: bindings.text("https://account.t4vn.com"),
        OAUTH_CLIENT_ID: bindings.text("vibecode-web"),
        SDK_API_ORIGIN: bindings.text("https://api.sdk.io.vn"),
        STUDIO_HOSTS: bindings.text("vibecode.t4vn.com,t4vn.com,www.t4vn.com"),
        API_HOSTS: bindings.text("api.sdk.io.vn"),
        WILDCARD_ROOT_DOMAIN: bindings.text("sdk.io.vn"),
        DEV_AUTH_MOCK: bindings.text(mode === "development" ? "1" : "0"),
        SITE_TTL_HOURS: bindings.text("48"),
      },
    },
  };
});
