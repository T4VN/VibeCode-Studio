import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { validateN8nBaseUrl } from "./n8n-client.ts";
import { buildN8nPreviewHtml } from "./n8n-preview-graph.ts";

export * from "./n8n-preview-graph.ts";

interface PreviewEntry {
  readonly panel: vscode.WebviewPanel;
  readonly uri: vscode.Uri;
  readonly fileLabel: string;
  pushedWorkflow: { id: string; name: string } | null;
  statusMessage: string;
  statusError: boolean;
}

export class N8nWorkflowPreviewManager implements vscode.Disposable {
  readonly #panels = new Map<string, PreviewEntry>();
  readonly #openN8nUrl: (url: string, external?: boolean) => Promise<void>;
  readonly #pushFile: (
    uri: vscode.Uri,
  ) => Promise<{ ok: true; id: string; name: string; baseUrl: string; updated?: boolean } | { ok: false; error: string }>;
  readonly #getBaseUrl: () => string;
  readonly #getLinkedWorkflow: (uri: vscode.Uri) => { id: string; name: string } | null;
  readonly #debugWorkflow: (id: string, name: string) => Promise<string | null>;

  constructor(opts: {
    openN8nUrl: (url: string, external?: boolean) => Promise<void>;
    pushFile: (
      uri: vscode.Uri,
    ) => Promise<{ ok: true; id: string; name: string; baseUrl: string; updated?: boolean } | { ok: false; error: string }>;
    getBaseUrl: () => string;
    getLinkedWorkflow?: (uri: vscode.Uri) => { id: string; name: string } | null;
    debugWorkflow?: (id: string, name: string) => Promise<string | null>;
  }) {
    this.#openN8nUrl = opts.openN8nUrl;
    this.#pushFile = opts.pushFile;
    this.#getBaseUrl = opts.getBaseUrl;
    this.#getLinkedWorkflow = opts.getLinkedWorkflow ?? (() => null);
    this.#debugWorkflow = opts.debugWorkflow ?? (async () => null);
  }

  async open(uri: vscode.Uri): Promise<void> {
    const key = uri.toString();
    const existing = this.#panels.get(key);
    if (existing) {
      await this.#render(existing);
      existing.panel.reveal(vscode.ViewColumn.Active);
      return;
    }

    const fileLabel = vscode.workspace.asRelativePath(uri, (vscode.workspace.workspaceFolders?.length ?? 0) > 1);
    const panel = vscode.window.createWebviewPanel(
      "vibecode.n8nWorkflowPreview",
      tr`Sơ đồ: ${fileLabel}`,
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    );

    const entry: PreviewEntry = {
      panel,
      uri,
      fileLabel,
      pushedWorkflow: null,
      statusMessage: "",
      statusError: false,
    };
    this.#panels.set(key, entry);

    if (typeof panel.onDidDispose === "function") {
      panel.onDidDispose(() => {
        this.#panels.delete(key);
      });
    }

    panel.webview.onDidReceiveMessage((msg) => {
      void this.#handleMessage(entry, msg as Record<string, unknown>);
    });

    await this.#render(entry);
  }

  async refreshForUri(uri?: vscode.Uri): Promise<void> {
    if (uri) {
      const entry = this.#panels.get(uri.toString());
      if (entry) await this.#render(entry);
      return;
    }
    await Promise.all([...this.#panels.values()].map((entry) => this.#render(entry)));
  }

  async #render(entry: PreviewEntry): Promise<void> {
    let rawText = "";
    try {
      const bytes = await vscode.workspace.fs.readFile(entry.uri);
      rawText = new TextDecoder().decode(bytes);
    } catch (err) {
      entry.statusMessage = err instanceof Error ? err.message : String(err);
      entry.statusError = true;
    }
    entry.panel.title = tr`Sơ đồ: ${entry.fileLabel}`;
    const linkedWorkflow = this.#getLinkedWorkflow(entry.uri) ?? entry.pushedWorkflow;
    entry.panel.webview.html = buildN8nPreviewHtml({
      fileLabel: entry.fileLabel,
      rawText,
      statusMessage: entry.statusMessage || undefined,
      statusError: entry.statusError,
      pushedWorkflow: entry.pushedWorkflow,
      linkedWorkflow,
    });
  }

  async #handleMessage(entry: PreviewEntry, msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    if (type === "openJson") {
      const doc = await vscode.workspace.openTextDocument(entry.uri);
      await vscode.window.showTextDocument(doc);
      return;
    }
    if (type === "openN8n") {
      const check = validateN8nBaseUrl(this.#getBaseUrl());
      if (!check.ok) {
        entry.statusMessage = check.error;
        entry.statusError = true;
        await this.#render(entry);
        return;
      }
      await this.#openN8nUrl(check.url);
      return;
    }
    if (type === "openPushedWorkflow") {
      if (!entry.pushedWorkflow) return;
      const check = validateN8nBaseUrl(this.#getBaseUrl());
      if (!check.ok) {
        entry.statusMessage = check.error;
        entry.statusError = true;
        await this.#render(entry);
        return;
      }
      await this.#openN8nUrl(`${check.url}/workflow/${encodeURIComponent(entry.pushedWorkflow.id)}`);
      return;
    }
    if (type === "openCredentials") {
      const check = validateN8nBaseUrl(this.#getBaseUrl());
      if (!check.ok) {
        entry.statusMessage = check.error;
        entry.statusError = true;
        await this.#render(entry);
        return;
      }
      await this.#openN8nUrl(`${check.url}/credentials`);
      return;
    }
    if (type === "debugWorkflow") {
      const linked = this.#getLinkedWorkflow(entry.uri) ?? entry.pushedWorkflow;
      if (!linked) return;
      const errMsg = await this.#debugWorkflow(linked.id, linked.name);
      if (errMsg) {
        entry.statusMessage = errMsg;
        entry.statusError = false;
        await this.#render(entry);
      }
      return;
    }
    if (type === "pushToN8n") {
      const result = await this.#pushFile(entry.uri);
      if (result.ok) {
        entry.pushedWorkflow = { id: result.id, name: result.name };
        entry.statusMessage = result.updated
          ? tr`Đã cập nhật "${result.name}" trên n8n.`
          : tr`Đã đưa "${result.name}" lên n8n.`;
        entry.statusError = false;
      } else {
        entry.statusMessage = result.error;
        entry.statusError = true;
      }
      await this.#render(entry);
    }
  }

  dispose(): void {
    for (const entry of [...this.#panels.values()]) {
      entry.panel.dispose();
    }
    this.#panels.clear();
  }
}
