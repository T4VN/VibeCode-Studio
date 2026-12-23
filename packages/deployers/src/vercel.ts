import { sanitizeProjectSlug, scanFilesForLeakedSecrets } from "./security.ts";
import type { DeployRequest, DeployResult } from "./types.ts";

/**
 * Deploys static files directly to Vercel via the Vercel v13 Deployments API.
 */
export async function deployToVercel(
  req: DeployRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<DeployResult> {
  const leaks = scanFilesForLeakedSecrets(req.files);
  if (leaks.length > 0) {
    return {
      ok: false,
      target: "vercel",
      message: `Deploy blocked due to potential leaked secrets: ${leaks.join("; ")}`,
    };
  }

  if (!req.providerToken) {
    return {
      ok: false,
      target: "vercel",
      message: "Vercel Personal Access Token is required.",
    };
  }

  if (!req.files.length) {
    return {
      ok: false,
      target: "vercel",
      message: "Cannot deploy an empty workspace.",
    };
  }

  const name = sanitizeProjectSlug(req.projectName);
  const files = req.files.map((f) => ({
    file: f.path.replace(/^\/+/, ""),
    data: f.content,
  }));

  try {
    const res = await fetchImpl("https://api.vercel.com/v13/deployments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${req.providerToken}`,
      },
      body: JSON.stringify({
        name,
        files,
        projectSettings: { framework: null },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      url?: string;
      error?: { message?: string };
    };

    if (!res.ok || !data.url) {
      return {
        ok: false,
        target: "vercel",
        message: data.error?.message || `Vercel deployment failed (HTTP ${res.status}).`,
      };
    }

    const url = data.url.startsWith("http") ? data.url : `https://${data.url}`;
    return {
      ok: true,
      target: "vercel",
      url,
      message: `Deployed to Vercel: ${url}`,
    };
  } catch (err) {
    return {
      ok: false,
      target: "vercel",
      message: err instanceof Error ? err.message : "Network error calling Vercel API.",
    };
  }
}
