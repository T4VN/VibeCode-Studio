export type StudioEdition = "web" | "desktop";

export interface DeployFile {
  path: string;
  content: string;
  contentType?: string;
}

export interface DeployRequest {
  edition: StudioEdition;
  files: DeployFile[];
  projectName: string;
  subdomain?: string;
  apiBaseUrl?: string;
  accessToken?: string | null;
  providerToken?: string;
  accountId?: string;
  desktopRunCommand?: (
    cmd: string,
    args: string[],
  ) => Promise<{ code: number; stdout: string; stderr: string }>;
}

export interface DeployResult {
  ok: boolean;
  target: "sdk-cloud" | "cloudflare" | "vercel" | "vps-ssh";
  url?: string;
  message: string;
  artifacts?: DeployFile[];
  expiresAt?: string | null;
  ttlHours?: number;
}
