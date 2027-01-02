import * as vscode from "vscode";
import { sanitizeMcpServers } from "../agents/mcp-client.ts";
import { readMentions } from "../attachments.ts";
import type { Turn } from "../chat-service.ts";
import { buildActivePowersPrompt, matchTriggeredPowers } from "../workflows.ts";
import type { AppParts } from "./app-parts.ts";
import { PINNED_POWERS_KEY, readOpenFileName } from "./workspace-context.ts";

/** The workflows that join a message on their own or because they are pinned. */
export class PowerPicker {
  readonly #app: AppParts;
  readonly #dismissedPowers = new Set<string>();

  constructor(app: AppParts) {
    this.#app = app;
  }

  #readPinnedPowers(): string[] {
    const raw = this.#app.workspaceState?.get<unknown>(PINNED_POWERS_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.filter((s): s is string => typeof s === "string" && s.length > 0);
  }

  async #savePinnedPowers(slugs: readonly string[]): Promise<void> {
    await this.#app.workspaceState?.update(PINNED_POWERS_KEY, [...new Set(slugs)]);
  }

  async togglePinPower(rawSlug: string): Promise<void> {
    const slug = rawSlug.trim().toLowerCase();
    if (!slug) return;
    this.#dismissedPowers.delete(slug);
    const current = this.#readPinnedPowers();
    const next = current.includes(slug) ? current.filter((s) => s !== slug) : [...current, slug];
    await this.#savePinnedPowers(next);
    await this.#app.page.refresh();
  }

  async enablePower(rawSlug: string): Promise<void> {
    const slug = rawSlug.trim().toLowerCase();
    if (!slug) return;
    this.#dismissedPowers.delete(slug);
    const current = this.#readPinnedPowers();
    if (!current.includes(slug)) {
      await this.#savePinnedPowers([...current, slug]);
    }
    await this.#app.page.refresh();
  }

  async dismissPower(rawSlug: string): Promise<void> {
    const slug = rawSlug.trim().toLowerCase();
    if (!slug) return;
    this.#dismissedPowers.add(slug);
    const current = this.#readPinnedPowers();
    if (current.includes(slug)) {
      await this.#savePinnedPowers(current.filter((s) => s !== slug));
    }
    await this.#app.page.refresh();
  }

  computePowers(promptText: string, explicitSlug?: string | null) {
    const workflows = this.#app.workflows.loadWorkflows();
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const mentionedFiles = root && promptText ? readMentions(root, promptText) : [];
    const configuredMcpServers = sanitizeMcpServers(
      vscode.workspace.getConfiguration("vibecode").get<unknown>("mcp.servers"),
    );
    return matchTriggeredPowers({
      prompt: promptText,
      activeFilePath: readOpenFileName(),
      mentionedFiles,
      workflows,
      explicitSlug,
      pinnedSlugs: this.#readPinnedPowers(),
      dismissedSlugs: [...this.#dismissedPowers],
      workspaceTrusted: vscode.workspace.isTrusted !== false,
      configuredMcpServers,
    });
  }

  enrichTurnWithPowers(base: Turn, promptText: string, explicitWorkflowSlug: string | null = null): Turn {
    const powerMatches = this.computePowers(promptText, explicitWorkflowSlug);
    const activePowerMcpIds = [...new Set(powerMatches.active.flatMap((p) => p.activeMcpServerIds))];
    const powersPrompt = buildActivePowersPrompt(powerMatches.active);
    return {
      ...base,
      ...(explicitWorkflowSlug ? { explicitWorkflowSlug } : {}),
      ...(activePowerMcpIds.length > 0 ? { activePowerMcpIds } : {}),
      ...(powersPrompt ? { powersPrompt } : {}),
    };
  }
}
