import { scanFilesForLeakedSecrets } from "./security.ts";
import type { DeployRequest, DeployResult } from "./types.ts";

const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;

/**
 * Publishes a static website bundle to `<subdomain>.sdk.io.vn` via `apps/web`.
 * Strictly restricted to `edition === "web"`; Desktop IDE must deploy locally or via BYO cloud.
 */
export async function deployToSdkCloud(
  req: DeployRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<DeployResult> {
  if (req.edition !== "web") {
    return {
      ok: false,
      target: "sdk-cloud",
      message: "Hosting on *.sdk.io.vn is only available in Web Studio edition.",
    };
  }

  const subdomain = (req.subdomain ?? "").trim().toLowerCase();
  if (!SUBDOMAIN_RE.test(subdomain)) {
    return {
      ok: false,
      target: "sdk-cloud",
      message: "Invalid subdomain: use 3-48 lowercase letters, digits, or hyphens.",
    };
  }

  if (!req.accessToken) {
    return {
      ok: false,
      target: "sdk-cloud",
      message: "Sign in with T4VN Account before publishing to *.sdk.io.vn.",
    };
  }

  if (!req.files.length) {
    return {
      ok: false,
      target: "sdk-cloud",
      message: "Cannot publish an empty workspace.",
    };
  }

  const leaks = scanFilesForLeakedSecrets(req.files);
  if (leaks.length > 0) {
    return {
      ok: false,
      target: "sdk-cloud",
      message: `Publish blocked due to potential leaked secrets: ${leaks.join("; ")}`,
    };
  }

  const baseUrl = (req.apiBaseUrl ?? "").replace(/\/+$/, "");
  const endpoint = `${baseUrl}/api/sites`;

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${req.accessToken}`,
      },
      body: JSON.stringify({
        subdomain,
        projectName: req.projectName,
        files: req.files,
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      url?: string;
      error?: string;
      message?: string;
      revision?: number;
      expiresAt?: string | null;
      ttlHours?: number;
    };

    if (!response.ok || data.ok === false) {
      return {
        ok: false,
        target: "sdk-cloud",
        message: data.error || data.message || `Publish failed with HTTP ${response.status}.`,
      };
    }

    const publishedUrl = data.url ?? `https://${subdomain}.sdk.io.vn`;
    const ttlSuffix = data.ttlHours && data.ttlHours > 0 ? ` (active for ${data.ttlHours}h)` : "";
    return {
      ok: true,
      target: "sdk-cloud",
      url: publishedUrl,
      expiresAt: data.expiresAt ?? null,
      ttlHours: data.ttlHours,
      message: data.revision
        ? `Published revision #${data.revision} to ${publishedUrl}${ttlSuffix}.`
        : `Published to ${publishedUrl}${ttlSuffix}.`,
    };
  } catch (err) {
    return {
      ok: false,
      target: "sdk-cloud",
      message: err instanceof Error ? err.message : "Network error while publishing to sdk-cloud.",
    };
  }
}
