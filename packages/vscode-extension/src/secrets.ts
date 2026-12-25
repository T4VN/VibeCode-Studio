import * as vscode from "vscode";
import type { AiProviderId } from "@vibecode/studio-ui";

const KEY_PREFIX = "vibecode.byok.";
/** API keys stored by name. "Xóa mọi API key" must delete these too. */
const NAMED_API_KEYS = ["n8nApiKey"] as const;
const PROVIDERS: readonly AiProviderId[] = ["gemini", "openai", "claude", "custom"];

export class VscodeSecretKeyStore {
  readonly #secrets: vscode.SecretStorage;

  constructor(secrets: vscode.SecretStorage) {
    this.#secrets = secrets;
  }

  async getKey(provider: AiProviderId): Promise<string | undefined> {
    return this.#secrets.get(`${KEY_PREFIX}${provider}`);
  }

  async setKey(provider: AiProviderId, apiKey: string): Promise<void> {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      await this.deleteKey(provider);
      return;
    }
    await this.#secrets.store(`${KEY_PREFIX}${provider}`, trimmed);
  }

  async deleteKey(provider: AiProviderId): Promise<void> {
    await this.#secrets.delete(`${KEY_PREFIX}${provider}`);
  }

  async wipeAllKeys(): Promise<void> {
    await Promise.all([
      ...PROVIDERS.map((p) => this.deleteKey(p)),
      ...NAMED_API_KEYS.map((name) => this.setNamedSecret(name, "")),
    ]);
  }

  async getConfiguredProviders(): Promise<AiProviderId[]> {
    const results = await Promise.all(
      PROVIDERS.map(async (p) => ((await this.getKey(p)) ? p : null)),
    );
    return results.filter((p): p is AiProviderId => p !== null);
  }

  async getNamedSecret(name: string): Promise<string | undefined> {
    return this.#secrets.get(`vibecode.secret.${name}`);
  }

  async setNamedSecret(name: string, value: string): Promise<void> {
    const trimmed = value.trim();
    if (!trimmed) {
      await this.#secrets.delete(`vibecode.secret.${name}`);
      return;
    }
    await this.#secrets.store(`vibecode.secret.${name}`, trimmed);
  }
}
