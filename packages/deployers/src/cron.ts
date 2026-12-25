import { buildCronWorkerFiles } from "./cloudflare.ts";
import { parseCronSchedule, shortestCronGap, toCloudflareSchedule } from "./cron-schedule.ts";
import type { DeployProviderId } from "./providers.ts";
import type { DeployFile } from "./types.ts";

function sanitizeCronJobSlug(rawName: string): string {
  const slug = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "scheduled-job";
}

function assertNeverProvider(provider: never): never {
  throw new Error(`Unsupported deploy provider: ${String(provider)}`);
}

/**
 * Generates provider-specific scheduled cron configuration and handler files.
 * Throws with a message for the user when the schedule is not valid, rather than use another one.
 */
export function buildCronExportFiles(
  provider: DeployProviderId,
  schedule: string,
  jobName: string,
): DeployFile[] {
  const slug = sanitizeCronJobSlug(jobName);
  const parsed = parseCronSchedule(schedule);
  if (!parsed.ok) throw new Error(parsed.error);
  const safeSchedule = parsed.schedule;

  switch (provider) {
    case "cloudflare":
      return buildCronWorkerFiles({
        folder: `workers/cron-${slug}`,
        name: `cron-${slug}`,
        schedule: toCloudflareSchedule(safeSchedule),
        code: `export default {
  async scheduled(controller: ScheduledController): Promise<void> {
    // TODO: Implement scheduled task logic for "${slug}".
    console.log("Cron job ${slug} ran at", new Date(controller.scheduledTime).toISOString());
  },
} satisfies ExportedHandler;
`,
      });

    case "vercel":
      return [
        {
          path: `vercel.cron.${slug}.json`,
          contentType: "application/json",
          content: `${JSON.stringify(
            {
              $schema: "https://openapi.vercel.sh/vercel.json",
              _note:
                "Merge into vercel.json. Vercel Hobby plan supports daily crons (e.g. '0 1 * * *'); sub-daily intervals require Pro.",
              crons: [
                {
                  path: `/api/cron-${slug}`,
                  schedule: safeSchedule,
                },
              ],
            },
            null,
            2,
          )}\n`,
        },
        {
          path: `api/cron-${slug}.ts`,
          contentType: "text/typescript",
          content: `interface VercelRequestLike {
  headers: Record<string, string | string[] | undefined>;
}

interface VercelResponseLike {
  status(code: number): { json(body: Record<string, unknown>): void };
}

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  const expectedSecret = process.env.CRON_SECRET;
  const rawAuth = req.headers.authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;

  if (!expectedSecret || authHeader !== \`Bearer \${expectedSecret}\`) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }

  // TODO: Implement scheduled task logic for "${slug}" (${safeSchedule}).
  res.status(200).json({
    ok: true,
    job: "${slug}",
    ranAt: new Date().toISOString(),
  });
}
`,
        },
      ];

    case "netlify":
      return [
        {
          path: `netlify/functions/cron-${slug}.ts`,
          contentType: "text/typescript",
          content: `export const config = {
  schedule: "${safeSchedule}",
};

export default async function handler(request: Request): Promise<Response> {
  const payload = (await request.json().catch(() => ({}))) as { next_run?: string };

  // TODO: Implement scheduled task logic for "${slug}".
  return Response.json({
    ok: true,
    job: "${slug}",
    nextRun: payload.next_run ?? null,
    ranAt: new Date().toISOString(),
  });
}
`,
        },
      ];

    case "github-pages":
      if (shortestCronGap(safeSchedule) < 5) {
        throw new Error("GitHub Actions chỉ chạy lịch cách nhau từ 5 phút trở lên. Hãy chọn lịch thưa hơn.");
      }
      return [
        {
          path: `.github/workflows/cron-${slug}.yml`,
          contentType: "application/yaml",
          content: `name: Cron - ${slug}

on:
  schedule:
    - cron: "${safeSchedule}"
  workflow_dispatch:

jobs:
  run-cron:
    runs-on: ubuntu-latest
    steps:
      - name: Trigger scheduled endpoint
        env:
          CRON_TARGET_URL: \${{ secrets.CRON_TARGET_URL }}
          CRON_SECRET: \${{ secrets.CRON_SECRET }}
        run: |
          node -e '
            const targetUrl = process.env.CRON_TARGET_URL;
            if (!targetUrl) {
              console.error("Missing CRON_TARGET_URL repository secret.");
              process.exit(1);
            }
            if (process.env.CRON_SECRET && !targetUrl.startsWith("https://")) {
              console.error("CRON_TARGET_URL must start with https:// so that CRON_SECRET stays private.");
              process.exit(1);
            }
            const headers = process.env.CRON_SECRET
              ? { Authorization: "Bearer " + process.env.CRON_SECRET }
              : {};
            fetch(targetUrl, { method: "POST", headers })
              .then((res) => {
                if (!res.ok) throw new Error("HTTP " + res.status);
                console.log("Cron job ${slug} succeeded:", res.status);
              })
              .catch((err) => {
                console.error("Cron job ${slug} failed:", err);
                process.exit(1);
              });
          '
`,
        },
      ];

    default:
      return assertNeverProvider(provider);
  }
}
