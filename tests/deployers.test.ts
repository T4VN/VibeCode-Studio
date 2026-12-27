import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import {
  DEPLOY_PROVIDER_IDS,
  DEPLOY_PROVIDERS,
  buildCfVicodeProjectBundle,
  buildCronExportFiles,
  parseCronSchedule,
  buildDeployConfigFiles,
  isDeployProviderId,
  scanFilesForLeakedSecrets,
  type DeployProviderId,
} from "../packages/deployers/src/index.ts";
import { SECRET_GREP_PATTERN } from "../packages/deployers/src/security.ts";

test("DEPLOY_PROVIDER_IDS, DEPLOY_PROVIDERS, and isDeployProviderId cover all 4 providers", () => {
  assert.deepEqual(DEPLOY_PROVIDER_IDS, ["cloudflare", "vercel", "netlify", "github-pages"]);

  for (const id of DEPLOY_PROVIDER_IDS) {
    assert.equal(isDeployProviderId(id), true);
    const spec = DEPLOY_PROVIDERS[id];
    assert.equal(spec.id, id);
    assert.ok(spec.label.length > 0);
    assert.ok(spec.domainHint.length > 0);
    assert.ok(spec.freeTierNote.length > 0);
    assert.ok(spec.loginCommand.length > 0);
    assert.ok(spec.devCommand.length > 0);
    assert.ok(spec.deployCommand.length > 0);
    assert.ok(spec.configHint.length > 0);
  }

  assert.equal(DEPLOY_PROVIDERS.cloudflare.label, "Cloudflare");
  assert.equal(DEPLOY_PROVIDERS.cloudflare.domainHint, "*.workers.dev / *.pages.dev");
  assert.equal(
    DEPLOY_PROVIDERS.cloudflare.freeTierNote,
    "Free Workers + Pages + D1 + R2 + minute/hourly Cron",
  );
  assert.equal(DEPLOY_PROVIDERS.cloudflare.loginCommand, "cf auth login");
  assert.equal(DEPLOY_PROVIDERS.cloudflare.devCommand, "cf dev");
  assert.equal(DEPLOY_PROVIDERS.cloudflare.deployCommand, "cf deploy --prebuilt");
  assert.equal(DEPLOY_PROVIDERS.cloudflare.configHint, "cloudflare.config.ts");

  assert.equal(DEPLOY_PROVIDERS.vercel.label, "Vercel");
  assert.equal(DEPLOY_PROVIDERS.vercel.domainHint, "*.vercel.app");
  assert.equal(
    DEPLOY_PROVIDERS.vercel.freeTierNote,
    "Free Hobby tier for Next.js/Vite/Static (daily Cron)",
  );
  assert.equal(DEPLOY_PROVIDERS.vercel.loginCommand, "npx vercel login");
  assert.equal(DEPLOY_PROVIDERS.vercel.devCommand, "npx vercel dev");
  assert.equal(DEPLOY_PROVIDERS.vercel.deployCommand, "npx vercel deploy --prebuilt --prod");
  assert.equal(DEPLOY_PROVIDERS.vercel.configHint, "vercel.json");

  assert.equal(DEPLOY_PROVIDERS.netlify.label, "Netlify");
  assert.equal(DEPLOY_PROVIDERS.netlify.domainHint, "*.netlify.app");
  assert.equal(
    DEPLOY_PROVIDERS.netlify.freeTierNote,
    "Free 100GB bandwidth + Scheduled Functions",
  );
  assert.equal(DEPLOY_PROVIDERS.netlify.loginCommand, "npx netlify login");
  assert.equal(DEPLOY_PROVIDERS.netlify.devCommand, "npx netlify dev");
  assert.equal(DEPLOY_PROVIDERS.netlify.deployCommand, "npx netlify deploy --prod --no-build");
  assert.equal(DEPLOY_PROVIDERS.netlify.configHint, "netlify.toml");

  assert.equal(DEPLOY_PROVIDERS["github-pages"].label, "GitHub Pages");
  assert.equal(DEPLOY_PROVIDERS["github-pages"].domainHint, "*.github.io");
  assert.equal(
    DEPLOY_PROVIDERS["github-pages"].freeTierNote,
    "Free static hosting + GitHub Actions Cron (2,000 min/mo)",
  );
  assert.equal(DEPLOY_PROVIDERS["github-pages"].loginCommand, "gh auth login");
  assert.equal(DEPLOY_PROVIDERS["github-pages"].devCommand, "npx vite");
  assert.equal(DEPLOY_PROVIDERS["github-pages"].deployCommand, "git push origin main");
  assert.equal(DEPLOY_PROVIDERS["github-pages"].configHint, ".github/workflows/deploy.yml");

  for (const invalid of ["aws", "heroku", "", null, undefined, 123, {}]) {
    assert.equal(isDeployProviderId(invalid), false);
  }
});

test("buildDeployConfigFiles generates clean configs for all 4 providers with zero leaked secrets", () => {
  // Cloudflare
  const cfFiles = buildDeployConfigFiles("cloudflare", "My Starter App");
  const cfConfig = (files: typeof cfFiles) => files.find((f) => f.path === "cloudflare.config.ts")?.content ?? "";
  assert.deepEqual(cfFiles.map((f) => f.path), ["package.json", "cloudflare.config.ts", "vite.config.ts", "src/index.ts"]);
  assert.match(cfConfig(cfFiles), /name: "my-starter-app"/);
  assert.match(cfConfig(cfFiles), /compatibilityDate: "\d{4}-\d{2}-\d{2}"/);
  assert.match(cfConfig(buildDeployConfigFiles("cloudflare")), /name: "vibecode-app"/);
  assert.doesNotMatch(JSON.stringify([cfFiles, DEPLOY_PROVIDERS]), /wrangler/);

  // Vercel
  const vercelFiles = buildDeployConfigFiles("vercel");
  assert.equal(vercelFiles.length, 1);
  assert.equal(vercelFiles[0].path, "vercel.json");
  const vercelJson = JSON.parse(vercelFiles[0].content) as {
    $schema: string;
    cleanUrls: boolean;
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  };
  assert.match(vercelJson.$schema, /vercel\.json/);
  assert.equal(vercelJson.cleanUrls, true);
  const headerKeys = vercelJson.headers[0].headers.map((h) => h.key);
  assert.ok(headerKeys.includes("X-Content-Type-Options"));
  assert.ok(headerKeys.includes("X-Frame-Options"));
  assert.ok(headerKeys.includes("Referrer-Policy"));

  // Netlify
  const netlifyFiles = buildDeployConfigFiles("netlify", "Shop Front");
  assert.equal(netlifyFiles.length, 1);
  assert.equal(netlifyFiles[0].path, "netlify.toml");
  assert.match(netlifyFiles[0].content, /\[build\]/);
  assert.match(netlifyFiles[0].content, /\[\[headers\]\]/);
  assert.match(netlifyFiles[0].content, /X-Content-Type-Options/);
  assert.match(netlifyFiles[0].content, /# \[\[redirects\]\]/);

  // GitHub Pages
  const ghFiles = buildDeployConfigFiles("github-pages", "Docs Site");
  assert.equal(ghFiles.length, 1);
  assert.equal(ghFiles[0].path, ".github/workflows/deploy.yml");
  assert.match(ghFiles[0].content, /actions\/checkout@v4/);
  assert.match(ghFiles[0].content, /actions\/configure-pages@v5/);
  assert.match(ghFiles[0].content, /actions\/upload-pages-artifact@v3/);
  assert.match(ghFiles[0].content, /actions\/deploy-pages@v4/);

  // Secret scan across all generated config files
  const allConfigFiles = DEPLOY_PROVIDER_IDS.flatMap((provider) =>
    buildDeployConfigFiles(provider, "Demo Project"),
  );
  assert.deepEqual(scanFilesForLeakedSecrets(allConfigFiles), []);
});

test("buildCronExportFiles generates provider-specific cron files with zero leaked secrets", () => {
  // Cloudflare
  const cfCron = buildCronExportFiles("cloudflare", "*/15 * * * *", "Sync Inventory");
  const cfFile = (name: string) => cfCron.find((f) => f.path === `workers/cron-sync-inventory/${name}`)?.content ?? "";
  assert.match(cfFile("cloudflare.config.ts"), /triggers\.scheduled\(\{ schedule: "\*\/15 \* \* \* \*" \}\)/);
  assert.match(cfFile("src/index.ts"), /async scheduled\(/);
  assert.match(cfFile("package.json"), /"deploy": "cf deploy"/);
  assert.match(cfFile("vite.config.ts"), /@cloudflare\/vite-plugin/);
  // Cloudflare counts weekdays from 1 = Sunday, so numbers would run on the wrong day.
  const weekdays = buildCronExportFiles("cloudflare", "0 6 * * 1-5", "x").find((f) => f.path.endsWith("cloudflare.config.ts"));
  assert.match(weekdays?.content ?? "", /"0 6 \* \* MON-FRI"/);

  // Vercel
  const vercelCron = buildCronExportFiles("vercel", "0 1 * * *", "Daily Report");
  assert.equal(vercelCron.length, 2);
  const vercelSnippet = vercelCron.find((f) => f.path === "vercel.cron.daily-report.json");
  const vercelHandler = vercelCron.find((f) => f.path === "api/cron-daily-report.ts");
  assert.ok(vercelSnippet, "Expected vercel.cron.<slug>.json");
  assert.ok(vercelHandler, "Expected api/cron-<slug>.ts");
  const parsedVercelCron = JSON.parse(vercelSnippet.content) as {
    _note: string;
    crons: Array<{ path: string; schedule: string }>;
  };
  assert.match(parsedVercelCron._note, /Hobby/i);
  assert.match(parsedVercelCron._note, /0 1 \* \* \*/);
  assert.deepEqual(parsedVercelCron.crons, [
    { path: "/api/cron-daily-report", schedule: "0 1 * * *" },
  ]);
  assert.match(vercelHandler.content, /process\.env\.CRON_SECRET/);
  assert.match(vercelHandler.content, /Bearer /);
  assert.match(vercelHandler.content, /401/);

  // Netlify
  const netlifyCron = buildCronExportFiles("netlify", "0 6 * * 1-5", "Weekday Digest");
  assert.equal(netlifyCron.length, 1);
  assert.equal(netlifyCron[0].path, "netlify/functions/cron-weekday-digest.ts");
  assert.match(netlifyCron[0].content, /export const config\s*=\s*\{\s*schedule:\s*"0 6 \* \* 1-5"/);
  assert.match(netlifyCron[0].content, /export default async function handler/);

  // GitHub Pages (GitHub Actions Cron)
  const ghCron = buildCronExportFiles("github-pages", "30 2 * * *", "Nightly Ping");
  assert.equal(ghCron.length, 1);
  assert.equal(ghCron[0].path, ".github/workflows/cron-nightly-ping.yml");
  assert.match(ghCron[0].content, /schedule:/);
  assert.match(ghCron[0].content, /cron:\s*"30 2 \* \* \*"/);
  assert.match(ghCron[0].content, /workflow_dispatch:/);
  assert.match(ghCron[0].content, /\$\{\{\s*secrets\.CRON_TARGET_URL\s*\}\}/);

  // Secret scan across all generated cron files
  const allCronFiles = DEPLOY_PROVIDER_IDS.flatMap((provider) =>
    buildCronExportFiles(provider, "0 1 * * *", "Health Check"),
  );
  assert.deepEqual(scanFilesForLeakedSecrets(allCronFiles), []);
});

test("GitHub Actions: schedules under five minutes are refused, a secret only goes over https", () => {
  const build = (schedule: string) => buildCronExportFiles("github-pages", schedule, "x");
  for (const bad of ["* * * * *", "*/4 * * * *", "0,3 * * * *", "1-9/2 5 * * *", "58,0 * * * *"]) {
    assert.throws(() => build(bad), /5 phút/, bad);
  }
  for (const good of ["*/5 * * * *", "0,30 * * * *", "0 1 * * *", "58 * * * *", "0,58 1 * * *"]) assert.ok(build(good), good);
  assert.ok(buildCronExportFiles("cloudflare", "* * * * *", "x"));
  assert.match(build("0 1 * * *")[0].content, /CRON_SECRET && !targetUrl\.startsWith\("https:\/\/"\)/);
  assert.equal(parseCronSchedule("0 0 * * 7/2").ok, false);
  assert.equal(parseCronSchedule("0 0 * * 7").ok, true);
});

test("GitHub Pages: the published folder is checked for the same keys as in the app", () => {
  const workflow = buildDeployConfigFiles("github-pages", "Docs Site")[0].content;
  assert.ok(workflow.includes(`grep -rElI -e '${SECRET_GREP_PATTERN}' dist`));
  assert.doesNotMatch(SECRET_GREP_PATTERN, /'|\(\?/);
  assert.match("x ghp_" + "a".repeat(24), new RegExp(SECRET_GREP_PATTERN));
  assert.ok(workflow.indexOf("Check for secret keys") < workflow.indexOf("upload-pages-artifact"));
});

test("buildCronExportFiles prevents path traversal and refuses invalid schedules", () => {
  const maliciousJobNames = [
    "../../../etc/passwd",
    "..\\..\\windows\\system32",
    "../../",
    "   ",
    "job/with/slashes?and=query#hash",
  ];
  const invalidSchedules = [
    "",
    "   ",
    "not a valid cron",
    "* * *",
    "0 * * * *\"\nmalicious = true",
    "0 * * * *\nrun: rm -rf /",
  ];

  for (const provider of DEPLOY_PROVIDER_IDS) {
    for (const badJob of maliciousJobNames) {
      const files = buildCronExportFiles(provider, "0 2 * * *", badJob);
      assert.ok(files.length > 0);
      for (const file of files) {
        assert.equal(file.path.includes(".."), false, `Path traversal in ${file.path}`);
        assert.equal(file.path.includes("\\"), false, `Backslash in ${file.path}`);
        assert.equal(file.path.startsWith("/"), false, `Absolute path in ${file.path}`);
      }
      assert.deepEqual(scanFilesForLeakedSecrets(files), []);
    }

    for (const badSchedule of invalidSchedules) {
      assert.throws(() => buildCronExportFiles(provider, badSchedule, "safe-job"), /Lịch|Phần/);
    }
  }
});

test("parseCronSchedule checks every field, knows names and shortcuts, and never guesses", () => {
  const good: Record<string, string> = {
    "@daily": "0 0 * * *",
    "@Hourly": "0 * * * *",
    " */15  8-17 * * 1,3 ": "*/15 8-17 * * 1,3",
    "0 0 1 JAN mon-fri": "0 0 1 1 1-5",
    "0 0 * * 7": "0 0 * * 0",
    "0 0 * * 5-7": "0 0 * * 0,5,6",
  };
  for (const [input, schedule] of Object.entries(good)) assert.deepEqual(parseCronSchedule(input), { ok: true, schedule });
  for (const bad of ["@often", "99 * * * *", "* 24 * * *", "* * 0 * *", "* * * 13 *", "* * * * 8", "30-10 * * * *", "*/0 * * * *", "MON * * * *", "1,, * * * *"]) {
    assert.equal(parseCronSchedule(bad).ok, false, bad);
  }
});

test("Cloudflare: a plain site goes online file by file, a site with a build does not", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-site-"));
  const before = process.cwd();
  t.after(() => {
    process.chdir(before);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  // The two packages are not installed here, so small copies stand in for them.
  write("node_modules/vite/package.json", '{"type":"module","main":"index.js"}');
  write("node_modules/vite/index.js", "export const defineConfig = (config) => config;");
  write("node_modules/@cloudflare/vite-plugin/package.json", '{"type":"module","main":"index.js"}');
  write("node_modules/@cloudflare/vite-plugin/index.js", 'export const cloudflare = () => ({ name: "cloudflare" });');
  for (const file of buildDeployConfigFiles("cloudflare", "shop")) write(file.path, file.content);
  const plain = '<script src="main.js" defer></script>';
  for (const file of ["contact.html", "main.js", "img/a.png", ".env", "server.pem", "README.md", ".git/a.json", "tests/a.js", "eslint.config.js"]) {
    write(file, "x");
  }
  process.chdir(dir);
  let run = 0;
  const plugins = async (html: string) => {
    write("index.html", html);
    const copy = `vite.config.${++run}.ts`;
    fs.copyFileSync(path.join(dir, "vite.config.ts"), path.join(dir, copy));
    const loaded = await import(pathToFileURL(path.join(dir, copy)).href);
    return loaded.default.plugins.filter(Boolean);
  };

  const [, site] = await plugins(plain);
  const online: string[] = [];
  const bundle = { "assets/index-1.css": {} };
  site.generateBundle.handler.call({ emitFile: (file: { fileName: string }) => online.push(file.fileName) }, {}, bundle);
  assert.deepEqual(online.sort(), ["contact.html", "img/a.png", "index.html", "main.js"]);
  assert.deepEqual(bundle, {});
  online.length = 0;
  const compiled = { "index.html": { type: "asset" }, "assets/index-1.js": { type: "chunk" } };
  site.generateBundle.handler.call({ emitFile: (file: { fileName: string }) => online.push(file.fileName) }, {}, compiled);
  assert.deepEqual(online.sort(), ["contact.html", "img/a.png", "main.js"]);
  assert.equal(Object.keys(compiled).length, 2, "what Vite made of a module stays");

  assert.equal((await plugins('<script type="module" src="/src/main.tsx"></script>')).length, 1);
  assert.equal((await plugins('<script type="module" src="app.jsx"></script>')).length, 1);
  write("package.json", '{"dependencies":{"vue":"^3"}}');
  assert.equal((await plugins(plain)).length, 1);
});

test("existing exports remain intact (buildCfVicodeProjectBundle & scanFilesForLeakedSecrets)", () => {
  const bundle = buildCfVicodeProjectBundle("Smoke App", [
    { path: "index.html", content: "<h1>Hello</h1>" },
  ]);
  assert.ok(bundle.some((f) => f.path === "cloudflare.config.ts"));
  assert.deepEqual(scanFilesForLeakedSecrets(bundle), []);

  const provider: DeployProviderId = "cloudflare";
  assert.equal(isDeployProviderId(provider), true);
});
