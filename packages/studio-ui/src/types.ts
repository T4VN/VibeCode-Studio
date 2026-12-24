export interface VirtualFile {
  path: string;
  content: string;
  contentType?: string;
}

export type AiProviderId = "openai" | "gemini" | "claude" | "custom";

export interface T4vnUserSession {
  sub: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
  plan?: string;
  authMode: "oidc";
  expiresAt?: number;
}
