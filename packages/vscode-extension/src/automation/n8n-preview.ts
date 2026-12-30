import fs from "node:fs";
import path from "node:path";
import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { isSecretFile } from "../agents/workspace-copy.ts";
import {
  auditWorkflowCredentials,
  validateN8nBaseUrl,
  type N8nCredentialAudit,
  type N8nCredentialListOutcome,
} from "./n8n-client.ts";
import {
  applyN8nQuickEditPatch,
  buildN8nPreviewHtml,
  buildN8nPreviewHydrateModel,
  parseN8nWorkflowGraph,
  type N8nQuickEditPatch,
} from "./n8n-preview-graph.ts";

export * from "./n8n-preview-graph.ts";

interface PreviewEntry {
  readonly panel: vscode.WebviewPanel;
  readonly uri: vscode.Uri;
  readonly fileLabel: string;
  pushedWorkflow: { id: string; name: string } | null;
  statusMessage: string;
  statusError: boolean;
  mode: "uninitialized" | "graph" | "error";
  renderSeq: number;
}

function isWithinDirectory(rootDir: string, targetPath: string): boolean {
  const rel = path.relative(rootDir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function resolveSafeN8nWorkspaceFile(
  fsPath: string,
  workspaceRoots: readonly string[],
  isTrusted: boolean,
): { ok: true; relPath: string } | { ok: false; error: string } {
  if (!isTrusted) {
    return { ok: false, error: tr("Hãy tin cậy thư mục dự án trước khi sửa tệp quy trình.") };
  }
  if (!fsPath.toLowerCase().endsWith(".n8n.json")) {
    return { ok: false, error: tr("Chỉ hỗ trợ chỉnh nhanh các tệp .n8n.json trong dự án.") };
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(fsPath);
  } catch {
    return { ok: false, error: tr("Không tìm thấy tệp quy trình trên đĩa.") };
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { ok: false, error: tr("Không sửa tệp quy trình qua liên kết tượng trưng (symlink).") };
  }

  let realTarget: string;
  try {
    realTarget = fs.realpathSync(fsPath);
  } catch {
    return { ok: false, error: tr("Không đọc được đường dẫn thật của tệp quy trình.") };
  }

  for (const root of workspaceRoots) {
    let realRoot: string;
    try {
      realRoot = fs.realpathSync(root);
    } catch {
      continue;
    }
    if (isWithinDirectory(realRoot, realTarget)) {
      const relPath = path.relative(realRoot, realTarget).replaceAll("\\", "/");
      if (isSecretFile(relPath)) {
        return { ok: false, error: tr("Không được phép sửa tệp bí mật.") };
      }
      return { ok: true, relPath };
    }
  }
  return { ok: false, error: tr("Tệp quy trình nằm ngoài thư mục dự án đang mở.") };
}

export class N8nWorkflowPreviewManager implements vscode.Disposable {
  readonly #panels = new Map<string, PreviewEntry>();
  readonly #editQueues = new Map<string, Promise<void>>();
  readonly #docTimers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #disposables: vscode.Disposable[] = [];
  readonly #openN8nUrl: (url: string, external?: boolean) => Promise<void>;
  readonly #pushFile: (
    uri: vscode.Uri,
  ) => Promise<{ ok: true; id: string; name: string; baseUrl: string; updated?: boolean } | { ok: false; error: string }>;
  readonly #getBaseUrl: () => string;
  readonly #getLinkedWorkflow: (uri: vscode.Uri) => { id: string; name: string } | null;
  readonly #debugWorkflow: (id: string, name: string) => Promise<string | null>;
  readonly #listCredentials: () => Promise<N8nCredentialListOutcome | null>;

  constructor(opts: {
    openN8nUrl: (url: string, external?: boolean) => Promise<void>;
    pushFile: (
      uri: vscode.Uri,
    ) => Promise<{ ok: true; id: string; name: string; baseUrl: string; updated?: boolean } | { ok: false; error: string }>;
    getBaseUrl: () => string;
    getLinkedWorkflow?: (uri: vscode.Uri) => { id: string; name: string } | null;
    debugWorkflow?: (id: string, name: string) => Promise<string | null>;
    listCredentials?: () => Promise<N8nCredentialListOutcome | null>;
  }) {
    this.#openN8nUrl = opts.openN8nUrl;
    this.#pushFile = opts.pushFile;
    this.#getBaseUrl = opts.getBaseUrl;
    this.#getLinkedWorkflow = opts.getLinkedWorkflow ?? (() => null);
    this.#debugWorkflow = opts.debugWorkflow ?? (async () => null);
    this.#listCredentials = opts.listCredentials ?? (async () => null);

    if (typeof vscode.workspace.onDidChangeTextDocument === "function") {
      this.#disposables.push(
        vscode.workspace.onDidChangeTextDocument((event) => {
          const key = event.document.uri.toString();
          if (!this.#panels.has(key)) return;
          const prev = this.#docTimers.get(key);
          if (prev) clearTimeout(prev);
          const timer = setTimeout(() => {
            this.#docTimers.delete(key);
            const entry = this.#panels.get(key);
            if (entry) void this.#render(entry, event.document.getText());
          }, 120);
          timer.unref?.();
          this.#docTimers.set(key, timer);
        }),
      );
    }
    if (typeof vscode.workspace.onDidSaveTextDocument === "function") {
      this.#disposables.push(
        vscode.workspace.onDidSaveTextDocument((doc) => {
          const entry = this.#panels.get(doc.uri.toString());
          if (entry) void this.#render(entry, doc.getText());
        }),
      );
    }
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
      mode: "uninitialized",
      renderSeq: 0,
    };
    this.#panels.set(key, entry);

    if (typeof panel.onDidDispose === "function") {
      panel.onDidDispose(() => {
        const timer = this.#docTimers.get(key);
        if (timer) clearTimeout(timer);
        this.#docTimers.delete(key);
        this.#editQueues.delete(key);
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

  async #readText(uri: vscode.Uri): Promise<string> {
    const openDoc = vscode.workspace.textDocuments?.find((d) => d.uri.toString() === uri.toString());
    if (openDoc) return openDoc.getText();
    const bytes = await vscode.workspace.fs.readFile(uri);
    return new TextDecoder().decode(bytes);
  }

  async #computeCredentialAudit(rawText: string): Promise<N8nCredentialAudit | null> {
    const parsed = parseN8nWorkflowGraph(rawText);
    if (!parsed.ok || parsed.graph.credentialNames.length === 0) return null;
    try {
      const remote = await this.#listCredentials();
      return auditWorkflowCredentials(parsed.graph.nodes, remote);
    } catch {
      return null;
    }
  }

  async #render(entry: PreviewEntry, overrideText?: string): Promise<void> {
    const seq = ++entry.renderSeq;
    let rawText = overrideText ?? "";
    if (overrideText === undefined) {
      try {
        rawText = await this.#readText(entry.uri);
      } catch (err) {
        entry.statusMessage = err instanceof Error ? err.message : String(err);
        entry.statusError = true;
      }
    }
    if (seq !== entry.renderSeq) return;
    entry.panel.title = tr`Sơ đồ: ${entry.fileLabel}`;
    const linkedWorkflow = this.#getLinkedWorkflow(entry.uri) ?? entry.pushedWorkflow;
    const credentialAudit = await this.#computeCredentialAudit(rawText);
    if (seq !== entry.renderSeq || this.#panels.get(entry.uri.toString()) !== entry) return;
    const renderOpts = {
      fileLabel: entry.fileLabel,
      rawText,
      statusMessage: entry.statusMessage || undefined,
      statusError: entry.statusError,
      pushedWorkflow: entry.pushedWorkflow,
      linkedWorkflow,
      credentialAudit,
    };

    const hydrated = buildN8nPreviewHydrateModel(renderOpts);
    if (hydrated.ok && entry.mode === "graph" && typeof entry.panel.webview.postMessage === "function") {
      await entry.panel.webview.postMessage({ type: "hydrateGraph", model: hydrated.model });
      return;
    }

    entry.mode = hydrated.ok ? "graph" : "error";
    entry.panel.webview.html = buildN8nPreviewHtml(renderOpts);
  }

  #enqueueEdit(entry: PreviewEntry, patch: N8nQuickEditPatch): Promise<void> {
    const key = entry.uri.toString();
    const prev = this.#editQueues.get(key) ?? Promise.resolve();
    const next = prev
      .then(() => this.#applyQuickEdit(entry, patch))
      .catch((err: unknown) => {
        entry.statusMessage = err instanceof Error ? err.message : String(err);
        entry.statusError = true;
        return this.#render(entry);
      });
    this.#editQueues.set(key, next);
    return next;
  }

  async #applyQuickEdit(entry: PreviewEntry, patch: N8nQuickEditPatch): Promise<void> {
    const roots = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    const safeTarget = resolveSafeN8nWorkspaceFile(
      entry.uri.fsPath,
      roots,
      vscode.workspace.isTrusted !== false,
    );
    if (!safeTarget.ok) {
      entry.statusMessage = safeTarget.error;
      entry.statusError = true;
      await this.#render(entry);
      return;
    }

    const doc = await vscode.workspace.openTextDocument(entry.uri);
    const currentText = doc.getText();
    const patched = applyN8nQuickEditPatch(currentText, patch, safeTarget.relPath);
    if (!patched.ok) {
      entry.statusMessage = patched.error;
      entry.statusError = true;
      await this.#render(entry, currentText);
      return;
    }
    if (!patched.changed) return;

    const lastLine = Math.max(0, doc.lineCount - 1);
    const lastChar = doc.lineCount > 0 ? doc.lineAt(lastLine).text.length : 0;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(entry.uri, new vscode.Range(0, 0, lastLine, lastChar), patched.nextText);
    const applied = await vscode.workspace.applyEdit(edit);
    if (!applied) {
      entry.statusMessage = tr("Không áp dụng được các thay đổi.");
      entry.statusError = true;
      await this.#render(entry, currentText);
      return;
    }
    if (doc.isDirty) {
      const saved = await doc.save();
      if (!saved) {
        entry.statusMessage = tr`Chưa lưu được ${entry.fileLabel}. Hãy lưu tệp này rồi thử lại.`;
        entry.statusError = true;
        await this.#render(entry, doc.getText());
        return;
      }
    }
    entry.statusMessage = tr("Đã lưu thay đổi vào tệp quy trình.");
    entry.statusError = false;
    await this.#render(entry, patched.nextText);
  }

  async #handleMessage(entry: PreviewEntry, msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    if (type === "quickEditPatch") {
      const rawPatch = msg.patch;
      if (typeof rawPatch === "object" && rawPatch !== null && !Array.isArray(rawPatch)) {
        await this.#enqueueEdit(entry, rawPatch as N8nQuickEditPatch);
      }
      return;
    }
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
    for (const timer of this.#docTimers.values()) clearTimeout(timer);
    this.#docTimers.clear();
    this.#editQueues.clear();
    for (const d of this.#disposables.splice(0)) d.dispose();
    for (const entry of [...this.#panels.values()]) {
      entry.panel.dispose();
    }
    this.#panels.clear();
  }
}
