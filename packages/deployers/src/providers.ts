import { SECRET_GREP_PATTERN, sanitizeProjectSlug } from "./security.ts";
import { buildCfVicodeProjectBundle } from "./cloudflare.ts";
import type { DeployFile } from "./types.ts";

export type DeployProviderId = "cloudflare" | "vercel" | "netlify" | "github-pages";

export const DEPLOY_PROVIDER_IDS: readonly DeployProviderId[] = Object.freeze([
  "cloudflare",
  "vercel",
  "netlify",
  "github-pages",
]);

export interface DeployProviderSpec {
  readonly id: DeployProviderId;
  readonly label: string;
  readonly domainHint: string;
  readonly freeTierNote: string;
  readonly loginCommand: string;
  readonly devCommand: string;
  readonly deployCommand: string;
  /** Makes the files that go online, so that they can be checked before the deploy command runs. */
  readonly buildCommand?: string;
  readonly configHint: string;
}

export const DEPLOY_PROVIDERS: Readonly<Record<DeployProviderId, DeployProviderSpec>> = Object.freeze({
  cloudflare: Object.freeze({
    id: "cloudflare",
    label: "Cloudflare",
    domainHint: "*.workers.dev / *.pages.dev",
    freeTierNote: "Free Workers + Pages + D1 + R2 + minute/hourly Cron",
    loginCommand: "cf auth login",
    devCommand: "cf dev",
    buildCommand: "cf build",
    // Only a project with cloudflare.config.ts can be built ahead. Others go with a plain "cf deploy".
    deployCommand: "cf deploy --prebuilt",
    configHint: "cloudflare.config.ts",
  }),
  vercel: Object.freeze({
    id: "vercel",
    label: "Vercel",
    domainHint: "*.vercel.app",
    freeTierNote: "Free Hobby tier for Next.js/Vite/Static (daily Cron)",
    loginCommand: "npx vercel login",
    devCommand: "npx vercel dev",
    // Also reads the settings of the project from Vercel. It builds with the values that Vercel keeps for it.
    buildCommand: "npx vercel build --prod --yes",
    deployCommand: "npx vercel deploy --prebuilt --prod",
    configHint: "vercel.json",
  }),
  netlify: Object.freeze({
    id: "netlify",
    label: "Netlify",
    domainHint: "*.netlify.app",
    freeTierNote: "Free 100GB bandwidth + Scheduled Functions",
    loginCommand: "npx netlify login",
    devCommand: "npx netlify dev",
    buildCommand: "npx netlify build --offline",
    // Without its own build, which would replace the files that were checked.
    deployCommand: "npx netlify deploy --prod --no-build",
    configHint: "netlify.toml",
  }),
  "github-pages": Object.freeze({
    id: "github-pages",
    label: "GitHub Pages",
    domainHint: "*.github.io",
    freeTierNote: "Free static hosting + GitHub Actions Cron (2,000 min/mo)",
    loginCommand: "gh auth login",
    devCommand: "npx vite",
    deployCommand: "git push origin main",
    configHint: ".github/workflows/deploy.yml",
  }),
});

/**
 * Type guard checking whether an unknown value is a supported DeployProviderId.
 */
export function isDeployProviderId(value: unknown): value is DeployProviderId {
  return typeof value === "string" && (DEPLOY_PROVIDER_IDS as readonly string[]).includes(value);
}

function assertNeverProvider(provider: never): never {
  throw new Error(`Unsupported deploy provider: ${String(provider)}`);
}

/**
 * Generates clean starter deployment configuration files for the selected provider.
 */
export function buildDeployConfigFiles(
  provider: DeployProviderId,
  projectName?: string,
): DeployFile[] {
  const slug = sanitizeProjectSlug(projectName ?? "vibecode-app");

  switch (provider) {
    case "cloudflare":
      return buildCfVicodeProjectBundle(slug, []);

    case "vercel":
      return [
        {
          path: "vercel.json",
          contentType: "application/json",
          content: `${JSON.stringify(
            {
              $schema: "https://openapi.vercel.sh/vercel.json",
              cleanUrls: true,
              headers: [
                {
                  source: "/(.*)",
                  headers: [
                    { key: "X-Content-Type-Options", value: "nosniff" },
                    { key: "X-Frame-Options", value: "DENY" },
                    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
                  ],
                },
              ],
            },
            null,
            2,
          )}\n`,
        },
      ];

    case "netlify":
      return [
        {
          path: "netlify.toml",
          contentType: "application/toml",
          content: `# Netlify deployment configuration for ${slug}
# Deploy: npx netlify deploy --prod

[build]
  command = "npm run build"
  publish = "dist"

[[headers]]
  for = "/*"
  [headers.values]
    X-Content-Type-Options = "nosniff"
    X-Frame-Options = "DENY"
    Referrer-Policy = "strict-origin-when-cross-origin"

# Uncomment below for Single Page Application (SPA) client-side routing fallback:
# [[redirects]]
#   from = "/*"
#   to = "/index.html"
#   status = 200
`,
        },
      ];

    case "github-pages":
      return [
        {
          path: ".github/workflows/deploy.yml",
          contentType: "application/yaml",
          content: `name: Deploy ${slug} to GitHub Pages

on:
  push:
    branches: ["main"]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Install and build
        run: |
          if [ -f package-lock.json ]; then npm ci; elif [ -f package.json ]; then npm install; fi
          if [ -f package.json ]; then npm run build --if-present; fi
      - name: Collect the files of a site without a build
        run: |
          if [ ! -f package.json ] && [ ! -d dist ]; then
            mkdir dist
            git ls-files -z \\
              | grep -zE '\\.(html|css|js|mjs|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|txt|xml|webmanifest|pdf|mp3|mp4|webm)$' \\
              | grep -zvE '(^|/)\\.|^(workflows|workers|migrations|node_modules)/' \\
              | xargs -0 -r cp --parents -t dist
          fi
          if [ ! -f dist/index.html ]; then
            echo "::error::dist/index.html was not found. The build must write the site to dist."
            exit 1
          fi
      - name: Check for secret keys
        run: |
          if grep -rElI -e '${SECRET_GREP_PATTERN}' dist; then
            echo "::error::These files contain a secret key, so the site was not published. An example of a database address with a password counts too."
            exit 1
          fi
      - name: Setup Pages
        uses: actions/configure-pages@v5
      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: "./dist"

  deploy:
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
`,
        },
      ];

    default:
      return assertNeverProvider(provider);
  }
}
