import {
  buildCfVicodeProjectBundle,
  deployToCloudflare,
  deployToSdkCloud,
  deployToVercel,
  generateVpsDeployBundle,
} from "@vibecode/deployers";
import {
  ByokKeyStore,
  DEFAULT_AI_MODELS,
  parseVibeFilesFromResponse,
  streamAiGeneration,
  testAiProviderConnection,
} from "../ai/relay.ts";
import { T4vnSsoClient } from "../auth/t4vn-sso.ts";
import { mergeGeneratedFiles, removeWorkspaceFile, upsertWorkspaceFile } from "../editor/workspace-editor.ts";
import {
  clearWorkspaceDraft,
  createZipArchive,
  extractZipArchive,
  readDroppedDataTransfer,
  saveWorkspaceDraft,
  WorkspaceFsAdapter,
  type ProjectCheckpoint,
} from "../fs/adapter.ts";
import {
  buildIdeSystemPrompt,
  buildNestedFileTree,
  detectLanguageFromPath,
  type IdeDiagnosticItem,
  type IdePersona,
  type TreeNode,
} from "../ide/ide-agent.ts";
import { mountPreviewIframe, type MountedPreview } from "../preview/sandbox.ts";
import {
  auditWorkspaceCompliance,
  buildVibeSystemPrompt,
  STARTER_TEMPLATES,
} from "../rules/cf-vicode-rules.ts";
import {
  buildStrixSecurityPromptAddon,
  buildWorkspaceSecurityContext,
  formatStrixSastMarkdownReport,
  isSecurityScanIntent,
  runLocalStrixSastScan,
  type StrixSastReport,
} from "../rules/strix-security.ts";
import type {
  AiKeyStorageMode,
  AiProviderId,
  SiteCategory,
  StudioMountOptions,
  VirtualFile,
  WebCodeEditorHandle,
  WebDiffEditorHandle,
  WebEditorDiagnostic,
  WebEditorFactory,
} from "../types.ts";
import { renderStudioLogo } from "./brand.ts";
import { renderFileTypeBadge, renderIcon } from "./icons.ts";
import { escapeHtml, renderRichChatMarkdown } from "./markdown.ts";
import { STUDIO_CSS } from "./styles.ts";
import {
  extractBrandAccentFromFiles,
  formatRemainingTtlBadge,
  renderCommandPaletteOverlay,
  renderMenuDropdown,
  renderSignInModalOverlay,
} from "./workbench-views.ts";

type ActivityView = "explorer" | "search" | "git" | "audit" | "deploy" | "extensions";
type ExperienceMode = "simple" | "pro";
type LayoutMode = "code" | "split" | "preview";
type BottomTab = "problems" | "console" | "output" | "checkpoints" | "specs";
type ViewportMode = "desktop" | "mobile";

const SETTINGS_TAB_ID = "__settings__";
const DIFF_TAB_PREFIX = "__diff__:";

interface AppliedFileStat {
  path: string;
  added: number;
  removed: number;
  before: string;
  after: string;
}

interface ChatEntry {
  role: "user" | "ai";
  text: string;
  proposedFiles?: VirtualFile[];
  appliedFiles?: AppliedFileStat[];
}

function computeLineDelta(before: string, after: string): { added: number; removed: number } {
  if (!before) {
    return { added: after ? after.split("\n").length : 0, removed: 0 };
  }
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  const oldCounts = new Map<string, number>();
  for (const line of oldLines) {
    oldCounts.set(line, (oldCounts.get(line) ?? 0) + 1);
  }
  let shared = 0;
  for (const line of newLines) {
    const rem = oldCounts.get(line) ?? 0;
    if (rem > 0) {
      shared += 1;
      oldCounts.set(line, rem - 1);
    }
  }
  return {
    added: Math.max(0, newLines.length - shared),
    removed: Math.max(0, oldLines.length - shared),
  };
}

interface PublishedSiteSummary {
  subdomain: string;
  url: string;
  updated_at?: string;
  expires_at?: string | null;
}

const PROVIDER_LABELS: Record<AiProviderId, string> = {
  gemini: "Gemini",
  openai: "OpenAI",
  claude: "Claude",
  custom: "Custom AI",
};

const QUICK_PROMPTS = [
  "Tạo landing page giới thiệu sản phẩm chuẩn SEO 100 điểm",
  "Thêm form liên hệ có checkbox đồng ý Chính sách bảo mật theo Luật 91/2025",
  "Giải thích từng bước cách tối ưu Core Web Vitals trên trang hiện tại",
];

export function createStudioApp(options: StudioMountOptions): { destroy(): void } {
  const { root, edition, desktopBridge } = options;
  const accountOrigin = options.accountOrigin ?? "https://account.t4vn.com";
  const apiBaseUrl = options.apiBaseUrl ?? "";
  const clientId = options.clientId ?? (edition === "desktop" ? "vibecode-app" : "vibecode-web");

  const sso = new T4vnSsoClient({
    edition,
    accountOrigin,
    apiBaseUrl,
    clientId,
    desktopBridge,
  });
  const keyStore = new ByokKeyStore(desktopBridge);
  const fsAdapter = new WorkspaceFsAdapter(desktopBridge);

  let files: VirtualFile[] = STARTER_TEMPLATES[0].files.map((f) => ({ ...f }));
  let baselineFiles = new Map<string, string>(files.map((f) => [f.path, f.content]));
  let openTabs: string[] = [files[0]?.path ?? "index.html"];
  let activeTab = openTabs[0];
  let activityView: ActivityView = "explorer";
  let sidebarOpen = true;
  let bottomPanelOpen = false;
  let bottomTab: BottomTab = "problems";
  let aiPaneOpen = true;
  let layoutMode: LayoutMode = "preview";
  let experienceMode: ExperienceMode = "pro";
  let showTemplateDrawer = false;
  let visualEditEnabled = false;
  let brandAccent = "#2f81f7";
  let splitPercent = 50;
  let viewportMode: ViewportMode = "desktop";
  let previewMaximized = false;
  let activeRoute = "/";
  let siteCategory: SiteCategory = "showcase";
  let activeTemplateId = STARTER_TEMPLATES[0].id;
  let aiTab: "vibe" | "spec" = "vibe";
  let persona: IdePersona = "dev";
  let attachActiveCtx = true;
  let attachProblemsCtx = false;
  let attachCategoryCtx = true;
  let strixOptIn = false;
  let strixSastReport: StrixSastReport | null = null;
  let customWorkspaceLabel: string | null = null;

  // Theme & Editor settings
  let theme: "dark" | "light" = "dark";
  let fontSize = 13;
  let wordWrap = false;
  let minimap = false;
  let cursorLine = 1;
  let cursorCol = 1;

  // AI BYOK settings
  let selectedProvider: AiProviderId = "gemini";
  let modelId = DEFAULT_AI_MODELS.gemini;
  let customBaseUrl = "http://localhost:11434/v1/chat/completions";
  let keyStorageMode: AiKeyStorageMode = "memory";
  let hasActiveKey = false;

  // UI overlays & transient state
  let showSignInModal = false;
  let openMenu: string | null = null;
  let paletteMode: null | "files" | "commands" = null;
  let paletteQuery = "";
  let paletteIndex = 0;
  let searchQuery = "";
  let replaceQuery = "";
  let collapsedFolders = new Set<string>();
  let inlineCreateKind: null | "file" | "folder" = null;
  let renameTargetPath: string | null = null;
  let deployStatus = "";
  let publishedUrl = "";
  let publishedSites: PublishedSiteSummary[] = [];
  let siteTtlHours = 48;
  let outputLog = "[Vibecode Pro] Ready.\n";
  let consoleLogs: Array<{ level: string; text: string }> = [];
  let checkpoints: ProjectCheckpoint[] = [];
  let testAiResult = "";
  let isStreaming = false;
  let activeAbortController: AbortController | null = null;
  let monacoDiagnostics: WebEditorDiagnostic[] = [];
  let chatEntries: ChatEntry[] = [];

  // Persistent DOM hosts for Monaco
  const monacoCodeHost = document.createElement("div");
  monacoCodeHost.className = "vsc-monaco-host";
  monacoCodeHost.setAttribute("data-monaco-code-host", "true");

  const monacoDiffHost = document.createElement("div");
  monacoDiffHost.className = "vsc-monaco-host";
  monacoDiffHost.setAttribute("data-monaco-diff-host", "true");

  const previewHostEl = document.createElement("div");
  previewHostEl.style.cssText = "flex:1 1 auto;width:100%;height:100%;min-height:0;display:flex;";

  let editorFactory: WebEditorFactory | null = options.editorFactory ?? null;
  let codeEditor: WebCodeEditorHandle | null = null;
  let diffEditor: WebDiffEditorHandle | null = null;
  let disposeDiagnosticsListener: (() => void) | null = null;
  let preview: MountedPreview | null = null;
  let previewTimer: ReturnType<typeof setTimeout> | null = null;
  let streamRafId: number | null = null;
  let lastPreviewSignature = 0;
  let visualEditCheckpointRecorded = false;
  let dirtyVisualSrcdoc = false;
  const diffModels = new Map<
    string,
    { originalPath: string; originalContent: string; modifiedPath: string; modifiedContent: string }
  >();

  const styleEl = document.createElement("style");
  styleEl.textContent = STUDIO_CSS;
  document.head.appendChild(styleEl);

  const cancelStreamRaf = () => {
    if (streamRafId !== null) {
      cancelAnimationFrame(streamRafId);
      streamRafId = null;
    }
  };

  const fnv1aUpdate = (hash: number, str: string): number => {
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash;
  };

  const computePreviewSignature = (
    currentFiles: ReadonlyArray<{ path: string; content: string }>,
    route: string,
  ): number => {
    let hash = 0x811c9dc5;
    hash = fnv1aUpdate(hash, route);
    hash = fnv1aUpdate(hash, "\0");
    for (const f of currentFiles) {
      hash = fnv1aUpdate(hash, f.path);
      hash = fnv1aUpdate(hash, "\0");
      hash = fnv1aUpdate(hash, f.content);
      hash = fnv1aUpdate(hash, "\0");
    }
    return hash >>> 0;
  };

  const schedulePreviewUpdate = () => {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      lastPreviewSignature = computePreviewSignature(files, activeRoute);
      dirtyVisualSrcdoc = false;
      preview?.update(files, activeRoute);
    }, 180);
  };

  const createCheckpoint = (label: string) => {
    const cp: ProjectCheckpoint = {
      id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      createdAt: new Date().toLocaleTimeString(),
      files: files.map((f) => ({ ...f })),
    };
    checkpoints = [cp, ...checkpoints].slice(0, 15);
    root.querySelector("#vsc-undo-checkpoint-btn")?.removeAttribute("disabled");
  };

  const syncBrandAccentFromFiles = () => {
    brandAccent = extractBrandAccentFromFiles(files);
  };

  const restoreCheckpoint = (id: string) => {
    const cp = checkpoints.find((c) => c.id === id);
    if (!cp) return;
    checkpoints = checkpoints.filter((c) => c.id !== id);
    files = cp.files.map((f) => ({ ...f }));
    syncBrandAccentFromFiles();
    if (!files.some((f) => f.path === activeTab)) {
      activeTab = files[0]?.path ?? SETTINGS_TAB_ID;
      openTabs = [activeTab];
    }
    saveWorkspaceDraft(files);
    void fsAdapter.saveAllFiles(files);
    outputLog += `[Checkpoint] Restored "${cp.label}".\n`;
    lastPreviewSignature = 0;
    dirtyVisualSrcdoc = true;
    render();
  };

  const applyBrandColor = (hex: string) => {
    brandAccent = hex;
    createCheckpoint(`Brand accent ${hex}`);
    let updated = false;
    files = files.map((f) => {
      if (f.path.endsWith(".css") && /--accent\s*:/.test(f.content)) {
        updated = true;
        return { ...f, content: f.content.replace(/(--accent\s*:\s*)[^;]+(;)/i, `$1${hex}$2`) };
      }
      return f;
    });
    if (!updated) {
      const idx = files.find((f) => f.path === "index.html" || f.path.endsWith("/index.html"));
      if (idx) {
        files = upsertWorkspaceFile(
          files,
          idx.path,
          idx.content.replace(/<\/head>/i, `<style>:root{--accent:${hex};}</style></head>`),
        );
      }
    }
    saveWorkspaceDraft(files);
    void fsAdapter.saveAllFiles(files);
    schedulePreviewUpdate();
  };

  const resolveActiveHtmlPath = (): string | undefined => {
    const clean = activeRoute.replace(/^\/+|\/+$/g, "");
    const candidates = clean
      ? [`${clean}.html`, `${clean}/index.html`, "index.html"]
      : ["index.html"];
    for (const candidate of candidates) {
      const found = files.find((f) => f.path === candidate || f.path.endsWith(`/${candidate}`));
      if (found) return found.path;
    }
    return files.find((f) => f.path.endsWith(".html"))?.path;
  };

  const applyVisualTextEdit = (payload: { tag: string; index: number; text: string }) => {
    const htmlPath = resolveActiveHtmlPath();
    if (!htmlPath) return;
    const targetFile = files.find((f) => f.path === htmlPath);
    if (!targetFile) return;
    const doc = new DOMParser().parseFromString(targetFile.content, "text/html");
    const matches = doc.querySelectorAll(payload.tag);
    const el = matches.item(payload.index);
    if (!el) return;
    if (!visualEditCheckpointRecorded) {
      createCheckpoint(`Visual edit <${payload.tag}>`);
      visualEditCheckpointRecorded = true;
    }
    el.textContent = payload.text;
    const serialized = `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
    files = upsertWorkspaceFile(files, htmlPath, serialized);
    lastPreviewSignature = computePreviewSignature(files, activeRoute);
    dirtyVisualSrcdoc = true;
    syncEditorState();
    saveWorkspaceDraft(files);
    void fsAdapter.saveAllFiles(files);
  };

  const getChangedFiles = (): VirtualFile[] => {
    const changed: VirtualFile[] = [];
    for (const f of files) {
      const base = baselineFiles.get(f.path);
      if (base === undefined || base !== f.content) {
        changed.push(f);
      }
    }
    return changed;
  };

  const refreshKeyStatus = async () => {
    const found = await keyStore.getKey(selectedProvider);
    hasActiveKey = Boolean(found.key);
  };

  const loadAuthConfigTtl = async () => {
    if (edition !== "web") return;
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/config`);
      if (!res.ok) return;
      const data = (await res.json()) as { siteTtlHours?: number };
      if (typeof data.siteTtlHours === "number" && Number.isFinite(data.siteTtlHours)) {
        siteTtlHours = data.siteTtlHours;
      }
    } catch {
      // Ignore offline/mocked errors.
    }
  };

  const loadUserSites = async () => {
    if (edition !== "web" || !sso.getAccessToken()) return;
    try {
      const res = await fetch(`${apiBaseUrl}/api/sites`, {
        headers: { Authorization: `Bearer ${sso.getAccessToken()}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { sites?: PublishedSiteSummary[]; ttlHours?: number };
      if (typeof data.ttlHours === "number" && Number.isFinite(data.ttlHours)) {
        siteTtlHours = data.ttlHours;
      }
      if (Array.isArray(data.sites)) {
        publishedSites = data.sites;
      }
    } catch {
      // Ignore offline/mocked errors.
    }
  };

  const openTab = (tabId: string) => {
    if (!openTabs.includes(tabId)) {
      openTabs = [...openTabs, tabId];
    }
    activeTab = tabId;
    if (tabId === SETTINGS_TAB_ID || tabId.startsWith(DIFF_TAB_PREFIX)) {
      if (layoutMode === "preview") {
        layoutMode = "code";
      }
    } else if (tabId.endsWith(".html") || tabId.endsWith(".htm")) {
      const base = tabId.replace(/\.html?$/i, "");
      activeRoute = base === "index" || base.endsWith("/index") ? "/" : `/${base.replace(/^\/+/, "")}`;
    } else if (layoutMode === "preview") {
      layoutMode = "split";
    }
    render();
  };

  const openDiffTab = (
    targetPath: string,
    originalContent: string,
    modifiedContent: string,
  ) => {
    const diffId = `${DIFF_TAB_PREFIX}${targetPath}`;
    diffModels.set(diffId, {
      originalPath: `${targetPath}.orig`,
      originalContent,
      modifiedPath: targetPath,
      modifiedContent,
    });
    openTab(diffId);
  };

  const syncEditorState = () => {
    const isSettings = activeTab === SETTINGS_TAB_ID;
    const isDiff = activeTab.startsWith(DIFF_TAB_PREFIX);
    const activeFile = !isSettings && !isDiff ? files.find((f) => f.path === activeTab) ?? null : null;

    if (editorFactory?.syncWorkspaceFiles) {
      editorFactory.syncWorkspaceFiles(files);
    }

    if (isDiff) {
      const diffSpec = diffModels.get(activeTab);
      if (diffSpec && editorFactory) {
        const lang = detectLanguageFromPath(diffSpec.modifiedPath);
        if (!diffEditor) {
          monacoDiffHost.innerHTML = "";
          diffEditor = editorFactory.createDiffEditor(monacoDiffHost, {
            originalPath: diffSpec.originalPath,
            originalContent: diffSpec.originalContent,
            modifiedPath: diffSpec.modifiedPath,
            modifiedContent: diffSpec.modifiedContent,
            languageId: lang,
            theme,
            fontSize,
          });
        } else {
          diffEditor.setModel(
            diffSpec.originalPath,
            diffSpec.originalContent,
            diffSpec.modifiedPath,
            diffSpec.modifiedContent,
            lang,
          );
          diffEditor.updateOptions?.({ theme, fontSize });
        }
        diffEditor.layout?.();
      } else if (diffSpec) {
        monacoDiffHost.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;width:100%;height:100%;gap:1px;background:var(--vsc-border);">
          <textarea class="vsc-fallback-editor" readonly>${escapeHtml(diffSpec.originalContent)}</textarea>
          <textarea class="vsc-fallback-editor" readonly>${escapeHtml(diffSpec.modifiedContent)}</textarea>
        </div>`;
      }
      return;
    }

    if (!isSettings && activeFile) {
      const lang = detectLanguageFromPath(activeFile.path);
      if (editorFactory) {
        if (!codeEditor) {
          monacoCodeHost.innerHTML = "";
          codeEditor = editorFactory.createCodeEditor(monacoCodeHost, {
            path: activeFile.path,
            content: activeFile.content,
            languageId: lang,
            theme,
            fontSize,
            wordWrap,
            minimap,
            onChange: (newVal) => {
              if (!activeTab || activeTab === SETTINGS_TAB_ID || activeTab.startsWith(DIFF_TAB_PREFIX)) return;
              files = upsertWorkspaceFile(files, activeTab, newVal);
              void fsAdapter.saveAllFiles(files);
              schedulePreviewUpdate();
            },
            onCursorChange: (line, col) => {
              cursorLine = line;
              cursorCol = col;
              const statusCursor = root.querySelector("#vsc-status-cursor");
              if (statusCursor) statusCursor.textContent = `Ln ${line}, Col ${col}`;
            },
            onSave: () => {
              void fsAdapter.saveAllFiles(files);
              outputLog += `[Save] Saved ${activeTab}\n`;
            },
          });
        } else {
          codeEditor.setFile(activeFile.path, activeFile.content, lang);
          codeEditor.updateOptions?.({ theme, fontSize, wordWrap, minimap });
        }
        codeEditor.layout?.();
      } else {
        let ta = monacoCodeHost.querySelector("#vs-code-editor") as HTMLTextAreaElement | null;
        if (!ta) {
          monacoCodeHost.innerHTML = `<textarea class="vsc-fallback-editor" id="vs-code-editor" spellcheck="false"></textarea>`;
          ta = monacoCodeHost.querySelector("#vs-code-editor") as HTMLTextAreaElement;
          ta.addEventListener("input", () => {
            if (!activeTab || activeTab === SETTINGS_TAB_ID || activeTab.startsWith(DIFF_TAB_PREFIX)) return;
            files = upsertWorkspaceFile(files, activeTab, ta!.value);
            void fsAdapter.saveAllFiles(files);
            schedulePreviewUpdate();
          });
        }
        if (ta.value !== activeFile.content) {
          ta.value = activeFile.content;
        }
      }
    }
  };

  const renderTreeNodes = (nodes: readonly TreeNode[], depth = 0): string => {
    return nodes
      .map((node) => {
        const pad = 8 + depth * 13;
        if (node.kind === "folder") {
          const isCollapsed = collapsedFolders.has(node.path);
          return `<div>
            <div class="vsc-tree-node" data-folder="${escapeHtml(node.path)}" style="padding-left:${pad}px;">
              <span class="vsc-tree-label">
                <span class="vsc-tree-chevron">${renderIcon(isCollapsed ? "chevronRight" : "chevronDown", 13)}</span>
                <span>${escapeHtml(node.name)}</span>
              </span>
            </div>
            ${isCollapsed ? "" : renderTreeNodes(node.children, depth + 1)}
          </div>`;
        }
        if (renameTargetPath === node.path) {
          return `<form class="vsc-rename-form" data-old-path="${escapeHtml(node.path)}" style="padding:2px 4px 2px ${pad}px;display:flex;gap:4px;">
            <input class="vsc-input" id="vsc-rename-input" value="${escapeHtml(node.path)}" style="flex:1;padding:2px 4px;font-size:.75rem;" />
          </form>`;
        }
        return `<div class="vsc-tree-node ${node.path === activeTab ? "active" : ""}" data-file="${escapeHtml(node.path)}" style="padding-left:${pad}px;">
          <span class="vsc-tree-label">
            <span>${escapeHtml(node.name)}</span>
          </span>
          <span class="vsc-tree-tools">
            <button type="button" class="vsc-btn-icon" data-rename-path="${escapeHtml(node.path)}" title="Rename">${renderIcon("edit", 12)}</button>
            <button type="button" class="vsc-btn-icon" data-delete-path="${escapeHtml(node.path)}" title="Delete">${renderIcon("trash", 12)}</button>
          </span>
        </div>`;
      })
      .join("");
  };

  const renderSidebarBody = (
    audit: ReturnType<typeof auditWorkspaceCompliance>,
    changedFiles: readonly VirtualFile[],
  ): string => {
    if (activityView === "explorer") {
      const tree = buildNestedFileTree(files);
      return `<div class="vsc-vault-toolbar" role="toolbar" aria-label="Vault Actions">
          <button type="button" class="vsc-btn-icon" id="vs-add-file-btn" title="Tệp mới">${renderIcon("edit", 14)}</button>
          <button type="button" class="vsc-btn-icon" id="vsc-new-folder-btn" title="Thư mục mới">${renderIcon("folder", 14)}</button>
          <button type="button" class="vsc-btn-icon" id="vsc-import-zip-btn" title="Nhập .ZIP / Tệp">${renderIcon("upload", 14)}</button>
          <button type="button" class="vsc-btn-icon" id="vs-export-zip-btn" data-export-zip="true" title="Tải xuống .ZIP">${renderIcon("download", 14)}</button>
          <button type="button" class="vsc-btn-icon ${showTemplateDrawer ? "active" : ""}" id="vsc-toggle-templates-btn" title="Chọn mẫu giao diện">${renderIcon("layers", 14)}</button>
          <button type="button" class="vsc-btn-icon" id="vsc-reset-template-btn" title="Khôi phục mẫu gốc">${renderIcon("rotateCcw", 14)}</button>
        </div>
        <div class="vsc-side-body">
          ${
            showTemplateDrawer
              ? `<div class="vsc-card" style="padding:.55rem .65rem;margin-bottom:.5rem;">
                  <div class="vsc-field" style="margin-bottom:.4rem;">
                    <label for="vs-category-select">Mô hình website</label>
                    <select class="vsc-select" id="vs-category-select" aria-label="Mô hình website">
                      <option value="showcase" ${siteCategory === "showcase" ? "selected" : ""}>Web giới thiệu / Blog</option>
                      <option value="ecommerce" ${siteCategory === "ecommerce" ? "selected" : ""}>Bán hàng online (122/2025)</option>
                      <option value="ai-tool" ${siteCategory === "ai-tool" ? "selected" : ""}>Ứng dụng AI (134/2025)</option>
                      <option value="game" ${siteCategory === "game" ? "selected" : ""}>Web Game (NĐ 147/2024)</option>
                    </select>
                  </div>
                  <div class="vsc-field" style="margin-bottom:0;">
                    <label for="vs-template-select">Mẫu khởi tạo (SEO 100)</label>
                    <select class="vsc-select" id="vs-template-select" aria-label="Mẫu khởi tạo">
                      ${STARTER_TEMPLATES.map(
                        (tpl) => `<option value="${escapeHtml(tpl.id)}" ${tpl.id === activeTemplateId ? "selected" : ""}>${escapeHtml(tpl.name)}</option>`,
                      ).join("")}
                    </select>
                  </div>
                </div>`
              : ""
          }
          ${
            inlineCreateKind
              ? `<form id="vsc-create-form" style="padding:.25rem 0 .4rem;display:flex;gap:.25rem;">
                  <input class="vsc-input" id="vsc-new-file-input" placeholder="${inlineCreateKind === "folder" ? "assets" : "about.html"}" style="flex:1;min-width:0;" />
                  <button type="submit" class="vsc-btn vsc-btn-sm vsc-btn-primary">OK</button>
                </form>`
              : ""
          }
          ${renderTreeNodes(tree)}
        </div>`;
    }

    if (activityView === "search") {
      const q = searchQuery.trim().toLowerCase();
      const hits: Array<{ path: string; line: number; text: string }> = [];
      if (q) {
        for (const f of files) {
          const lines = f.content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(q)) {
              hits.push({ path: f.path, line: i + 1, text: lines[i].trim().slice(0, 50) });
              if (hits.length >= 60) break;
            }
          }
        }
      }
      return `<div class="vsc-side-header"><span>Search &amp; Replace</span></div>
        <div class="vsc-side-body">
          <div class="vsc-field">
            <input class="vsc-input" id="vsc-search-input" value="${escapeHtml(searchQuery)}" placeholder="Search in workspace..." />
            <div style="display:flex;gap:.25rem;">
              <input class="vsc-input" id="vsc-replace-input" value="${escapeHtml(replaceQuery)}" placeholder="Replace with..." style="flex:1;min-width:0;" />
              <button type="button" class="vsc-btn vsc-btn-sm" id="vsc-replace-all-btn">Replace</button>
            </div>
          </div>
          ${
            q
              ? hits.length > 0
                ? hits
                    .map(
                      (h) => `<div class="vsc-tree-node" data-reveal-file="${escapeHtml(h.path)}" data-reveal-line="${h.line}">
                        <span class="vsc-tree-label">${escapeHtml(h.path)}:${h.line} - ${escapeHtml(h.text)}</span>
                      </div>`,
                    )
                    .join("")
                : `<div style="color:var(--vsc-muted);">No matches found.</div>`
              : `<div style="color:var(--vsc-muted);">Type to search across all files.</div>`
          }
        </div>`;
    }

    if (activityView === "git") {
      return `<div class="vsc-side-header">
          <span>Source Control (${changedFiles.length})</span>
          <button type="button" class="vsc-btn vsc-btn-sm vsc-btn-primary" id="vsc-commit-baseline-btn">${renderIcon("check", 12)}<span>Commit</span></button>
        </div>
        <div class="vsc-side-body">
          ${
            changedFiles.length === 0
              ? `<div style="color:var(--vsc-muted);">No uncommitted changes against baseline.</div>`
              : changedFiles
                  .map(
                    (cf) => `<div class="vsc-tree-node" data-diff-baseline="${escapeHtml(cf.path)}">
                      <span class="vsc-tree-label">${renderFileTypeBadge(cf.path)}<span>${escapeHtml(cf.path)}</span></span>
                      <button type="button" class="vsc-btn-icon" data-discard-file="${escapeHtml(cf.path)}" title="Discard">${renderIcon("refresh", 12)}</button>
                    </div>`,
                  )
                  .join("")
          }
        </div>`;
    }

    if (activityView === "audit") {
      const issues = [...audit.errors, ...audit.warnings];
      return `<div class="vsc-side-header">
          <span>SEO, Pháp lý &amp; Strix</span>
          <span style="color:${audit.score >= 90 ? "var(--vsc-ok)" : "var(--vsc-warn)"};">${audit.score}/100</span>
        </div>
        <div class="vsc-side-body">
          <div class="vsc-card" style="padding:.6rem .7rem;margin-bottom:.65rem;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.35rem;">
              <strong style="font-size:.75rem;color:var(--vsc-text-bright);">Strix Security (Opt-in)</strong>
              ${
                strixSastReport
                  ? `<span style="font-size:.72rem;font-weight:600;color:${strixSastReport.score >= 90 ? "var(--vsc-ok)" : "var(--vsc-err)"};">${strixSastReport.score}/100</span>`
                  : `<span style="font-size:.68rem;color:var(--vsc-muted);">0 token</span>`
              }
            </div>
            <button type="button" class="vsc-btn" id="vsc-strix-sast-btn" style="width:100%;margin-bottom:.45rem;">
              ${renderIcon("shieldCheck", 13)}<span>Quét tĩnh Strix SAST (0 Token)</span>
            </button>
            <label style="display:flex;align-items:center;gap:.4rem;font-size:.72rem;color:var(--vsc-muted);cursor:pointer;margin-bottom:.4rem;">
              <input type="checkbox" id="vsc-strix-audit-optin" ${strixOptIn ? "checked" : ""} style="margin:0;accent-color:var(--vsc-accent);" />
              <span>Bật quét sâu AI Strix (dùng token BYOK)</span>
            </label>
            <button type="button" class="vsc-btn vsc-btn-primary" id="vsc-strix-ai-fix-btn" style="width:100%;" ${strixOptIn ? "" : "disabled"}>
              ${renderIcon("sparkle", 13)}<span>AI Strix Rà soát &amp; Vá lỗ hổng</span>
            </button>
            ${
              strixSastReport
                ? `<div style="margin-top:.5rem;display:flex;flex-direction:column;gap:.3rem;font-size:.72rem;">
                    ${
                      strixSastReport.findings.length === 0
                        ? `<div style="color:var(--vsc-ok);">✓ Không phát hiện lỗ hổng SAST cục bộ (${strixSastReport.passedChecks.length} nhóm an toàn).</div>`
                        : strixSastReport.findings
                            .map(
                              (f) => `<div style="padding:.35rem .45rem;border-radius:6px;background:var(--vsc-input-bg);border-left:3px solid ${f.severity === "critical" ? "var(--vsc-err)" : "var(--vsc-warn)"};">
                                <strong>[${escapeHtml(f.severity.toUpperCase())} ${escapeHtml(f.cwe)}] ${escapeHtml(f.file)}:${f.line}</strong>
                                <div style="color:var(--vsc-muted);margin-top:2px;">${escapeHtml(f.message)}</div>
                              </div>`,
                            )
                            .join("")
                    }
                  </div>`
                : ""
            }
          </div>
          <button type="button" class="vsc-btn vsc-btn-primary" id="vsc-ai-autofix-btn" style="width:100%;margin-bottom:.65rem;">
            ${renderIcon("sparkle", 14)}<span>AI Tự động sửa SEO 100/100</span>
          </button>
          ${issues
            .map(
              (item) => `<div class="vsc-card" style="padding:.5rem .65rem;border-left:3px solid var(--vsc-warn);font-size:.75rem;">
                ${escapeHtml(item)}
              </div>`,
            )
            .join("")}
          ${audit.passed
            .map(
              (item) => `<div class="vsc-card" style="padding:.45rem .65rem;border-left:3px solid var(--vsc-ok);font-size:.74rem;display:flex;gap:.4rem;align-items:flex-start;">
                <span style="color:var(--vsc-ok);">${renderIcon("check", 13)}</span><span>${escapeHtml(item)}</span>
              </div>`,
            )
            .join("")}
        </div>`;
    }

    if (activityView === "deploy") {
      return `<div class="vsc-side-header"><span>Deploy &amp; Cloud</span></div>
        <div class="vsc-side-body">
          ${
            edition === "web"
              ? `<div class="vsc-card">
                  <div class="vsc-field">
                    <label for="vs-deploy-sub">Subdomain miễn phí (*.sdk.io.vn)</label>
                    <input class="vsc-input" id="vs-deploy-sub" placeholder="ten-web-cua-ban" />
                  </div>
                  <button type="button" class="vsc-btn vsc-btn-primary" id="vs-deploy-sdk-btn" style="width:100%;">
                    ${renderIcon("cloudUpload", 14)}<span>Publish *.sdk.io.vn</span>
                  </button>
                  <p style="margin:.45rem 0 0;font-size:.71rem;color:var(--vsc-muted);line-height:1.4;">
                    ${
                      siteTtlHours > 0
                        ? `Tự động hết hạn sau ${siteTtlHours} giờ để bảo vệ tài nguyên chung. Tải .ZIP hoặc deploy lên Cloudflare riêng để lưu trữ vĩnh viễn.`
                        : "Lưu trữ không giới hạn thời gian."
                    }
                  </p>
                  ${
                    publishedUrl
                      ? `<p style="margin:.5rem 0 0;font-size:.74rem;display:flex;flex-direction:column;gap:.25rem;">
                          <a href="${escapeHtml(publishedUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--vsc-accent-text);">${escapeHtml(publishedUrl)}</a>
                          ${
                            sso.isLocalDevAllowed() && publishedSites[0]?.subdomain
                              ? `<a href="/?__site=${encodeURIComponent(publishedSites[0].subdomain)}" target="_blank" rel="noopener noreferrer" style="color:var(--vsc-ok);">Xem bản Local (/?__site=${escapeHtml(publishedSites[0].subdomain)})</a>`
                              : ""
                          }
                        </p>`
                      : ""
                  }
                </div>`
              : ""
          }
          <div class="vsc-card" style="display:flex;flex-direction:column;gap:.4rem;">
            <button type="button" class="vsc-btn" id="vs-deploy-cf-btn">${renderIcon("layers", 14)}<span>Export CF-ViCode Bundle</span></button>
            <button type="button" class="vsc-btn" data-export-zip="true">${renderIcon("download", 14)}<span>Download .ZIP</span></button>
            <input class="vsc-input" id="vs-vercel-token" type="password" placeholder="Vercel Token (optional)..." />
            <button type="button" class="vsc-btn" id="vs-deploy-vercel-btn">${renderIcon("externalLink", 14)}<span>Deploy Vercel</span></button>
            <button type="button" class="vsc-btn" id="vs-deploy-vps-btn">${renderIcon("terminal", 14)}<span>Export Docker + Caddy VPS</span></button>
          </div>
          ${deployStatus ? `<div class="vsc-card" style="font-size:.75rem;color:var(--vsc-accent-text);">${escapeHtml(deployStatus)}</div>` : ""}
          ${
            publishedSites.length > 0
              ? `<div class="vsc-side-section-title">Published Sites</div>
                 ${publishedSites
                   .map((s) => {
                     const badge = formatRemainingTtlBadge(s.expires_at);
                     return `<div class="vsc-site-row">
                       <div class="vsc-site-row-head">
                         <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--vsc-accent-text);text-decoration:none;overflow:hidden;text-overflow:ellipsis;font-weight:600;">${escapeHtml(s.subdomain)}</a>
                         ${badge ? `<span class="vb-file-badge" style="--vb-badge-color:#38bdf8;">${escapeHtml(badge)}</span>` : ""}
                       </div>
                       <div class="vsc-site-row-actions">
                         <button type="button" class="vsc-btn vsc-btn-sm" data-copy-site="${escapeHtml(s.url)}">${renderIcon("copy", 12)}<span>Copy</span></button>
                         <button type="button" class="vsc-btn vsc-btn-sm" data-renew-site="${escapeHtml(s.subdomain)}">${renderIcon("refresh", 12)}<span>Gia hạn</span></button>
                         <button type="button" class="vsc-btn vsc-btn-sm" data-delete-site="${escapeHtml(s.subdomain)}">${renderIcon("trash", 12)}<span>Xóa</span></button>
                       </div>
                     </div>`;
                   })
                   .join("")}`
              : ""
          }
        </div>`;
    }

    return `<div class="vsc-side-header"><span>Extensions</span></div>
      <div class="vsc-side-body">
        <div class="vsc-card">
          <strong>Vibecode Web IDE</strong>
          <p style="margin:.35rem 0 0;color:var(--vsc-muted);font-size:.74rem;">Monaco Editor, Live Sandbox Preview, SEO &amp; VN Legal 2025-2026 Audit, Zero-Backend BYOK AI.</p>
        </div>
        <div class="vsc-card">
          <strong>t4vn.vibecode-ai (Desktop)</strong>
          <p style="margin:.35rem 0 0;color:var(--vsc-muted);font-size:.74rem;">Desktop VS Code extension &amp; Vibecode Studio IDE for local Terminal, Git, CodeLLDB, Python, and <code>cf deploy</code>.</p>
        </div>
      </div>`;
  };

  const renderSettingsView = (): string => {
    return `<div class="vsc-settings-view">
      <h2 style="margin:0 0 1rem;font-size:1.1rem;color:var(--vsc-text-bright);">Settings - AI &amp; Workbench</h2>
      <form id="vs-key-form">
        <div class="vsc-card">
          <div class="vsc-field">
            <label for="vs-modal-provider">AI Provider (BYOK)</label>
            <select class="vsc-select" id="vs-modal-provider">
              <option value="gemini" ${selectedProvider === "gemini" ? "selected" : ""}>Google Gemini</option>
              <option value="openai" ${selectedProvider === "openai" ? "selected" : ""}>OpenAI</option>
              <option value="claude" ${selectedProvider === "claude" ? "selected" : ""}>Anthropic Claude</option>
              <option value="custom" ${selectedProvider === "custom" ? "selected" : ""}>Custom / Local Ollama</option>
            </select>
          </div>
          <div class="vsc-field">
            <label for="vs-set-model">Model ID</label>
            <input class="vsc-input" id="vs-set-model" value="${escapeHtml(modelId)}" />
          </div>
          <div class="vsc-field">
            <label for="vs-set-baseurl">Custom Base URL</label>
            <input class="vsc-input" id="vs-set-baseurl" value="${escapeHtml(customBaseUrl)}" />
          </div>
          <div class="vsc-field">
            <label for="vs-modal-mode">Key Storage</label>
            <select class="vsc-select" id="vs-modal-mode">
              <option value="memory" ${keyStorageMode === "memory" ? "selected" : ""}>RAM only (Memory)</option>
              <option value="local" ${keyStorageMode === "local" ? "selected" : ""}>Browser localStorage</option>
            </select>
          </div>
          <div class="vsc-field">
            <label for="vs-modal-apikey">API Key (${hasActiveKey ? "configured" : "not set"})</label>
            <input class="vsc-input" id="vs-modal-apikey" type="password" placeholder="Paste API Key..." />
            <span style="font-size:.71rem;color:var(--vsc-muted);">Miễn phí từ Google AI Studio (Gemini), OpenAI Platform, Anthropic Console hoặc chạy Local Ollama (không cần key).</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:.5rem;">
            <button type="submit" class="vsc-btn vsc-btn-primary">Save Settings</button>
            <button type="button" class="vsc-btn" id="vsc-test-ai-btn">${renderIcon("play", 13)}<span>Test Kết nối AI</span></button>
            <button type="button" class="vsc-btn" id="vs-wipe-keys-btn">Wipe All Keys</button>
          </div>
          ${testAiResult ? `<p id="vsc-test-ai-result" style="margin:.55rem 0 0;font-size:.75rem;color:var(--vsc-accent-text);">${escapeHtml(testAiResult)}</p>` : ""}
        </div>
        <div class="vsc-card">
          <div class="vsc-field">
            <label for="vs-set-theme">Workbench Theme</label>
            <select class="vsc-select" id="vs-set-theme">
              <option value="dark" ${theme === "dark" ? "selected" : ""}>Dark Modern</option>
              <option value="light" ${theme === "light" ? "selected" : ""}>Light Modern</option>
            </select>
          </div>
          <div class="vsc-field">
            <label for="vs-set-fontsize">Editor Font Size (12-20px)</label>
            <input class="vsc-input" id="vs-set-fontsize" type="number" min="12" max="20" value="${fontSize}" />
          </div>
          <label style="display:flex;align-items:center;gap:.45rem;margin-bottom:.4rem;font-size:.78rem;">
            <input type="checkbox" id="vs-set-wrap" ${wordWrap ? "checked" : ""} /> Word Wrap
          </label>
          <label style="display:flex;align-items:center;gap:.45rem;font-size:.78rem;">
            <input type="checkbox" id="vs-set-minimap" ${minimap ? "checked" : ""} /> Minimap
          </label>
        </div>
      </form>
    </div>`;
  };

  const render = () => {
    const session = sso.getSession();
    const audit = auditWorkspaceCompliance(files, siteCategory);
    const changedFiles = getChangedFiles();
    const isSettings = activeTab === SETTINGS_TAB_ID;
    const isDiff = activeTab.startsWith(DIFF_TAB_PREFIX);
    const activeFile = !isSettings && !isDiff ? files.find((f) => f.path === activeTab) ?? null : null;
    const activeLang = activeFile ? detectLanguageFromPath(activeFile.path) : "plaintext";

    const errCount = monacoDiagnostics.filter((d) => d.severity === "error").length;
    const warnCount = monacoDiagnostics.filter((d) => d.severity === "warning").length + audit.errors.length;
    const totalProblems = monacoDiagnostics.length + audit.errors.length + audit.warnings.length;
    const activeTpl = STARTER_TEMPLATES.find((t) => t.id === activeTemplateId) ?? STARTER_TEMPLATES[0];
    const firstUserTurn = chatEntries.find((c) => c.role === "user")?.text ?? "";
    const aiTaskTitle = firstUserTurn
      ? firstUserTurn.length > 34
        ? `${firstUserTurn.slice(0, 34)}…`
        : firstUserTurn
      : aiTab === "spec"
        ? "Kiro Spec Planner"
        : "Vibecode Agent";
    const activeContent = activeFile?.content ?? "";
    const charCount = activeContent.length;
    const wordCount = activeContent.trim() ? activeContent.trim().split(/\s+/).length : 0;
    const showCodePane = isSettings || isDiff || layoutMode === "code" || layoutMode === "split";
    const showPreviewPane = !isSettings && !isDiff && (layoutMode === "preview" || layoutMode === "split");

    monacoCodeHost.remove();
    monacoDiffHost.remove();

    root.innerHTML = `<div class="vsc-web-shell ${theme === "light" ? "light" : ""}">
      <input type="file" id="vsc-import-zip-input" multiple accept=".zip,.html,.css,.js,.ts,.json,.md,.svg,.xml,.txt" hidden />
      <header class="vsc-titlebar">
        <div class="vsc-title-left">
          <button type="button" class="vsc-btn-icon ${sidebarOpen ? "active" : ""}" id="vsc-toggle-side-btn" title="Toggle Sidebar (Ctrl+B)" aria-label="Toggle Sidebar">${renderIcon("sidebarLeft", 15)}</button>
          <button type="button" class="vsc-btn-icon" id="vsc-cmd-center-btn" title="Quick Open &amp; Commands (Ctrl+P)" aria-label="Quick Open &amp; Commands">${renderIcon("search", 15)}</button>
          <button type="button" class="vsc-btn-icon ${showTemplateDrawer ? "active" : ""}" id="vsc-top-templates-btn" title="Chọn mẫu giao diện chuẩn SEO 100" aria-label="Templates">${renderIcon("bookOpen", 15)}</button>
          ${renderMenuDropdown("file", "File", openMenu, [
            { label: "New File", kbd: "Ctrl+N", action: "new-file" },
            { label: "Open Local Folder...", kbd: "", action: "open-folder" },
            { label: "Download .ZIP", kbd: "", action: "export-zip" },
            { label: "Settings", kbd: "Ctrl+,", action: "open-settings" },
          ])}
          ${renderMenuDropdown("view", "View", openMenu, [
            { label: "Toggle Sidebar", kbd: "Ctrl+B", action: "toggle-sidebar" },
            { label: "Toggle Bottom Panel", kbd: "Ctrl+J", action: "toggle-bottom" },
            { label: "Toggle AI Assistant", kbd: "Ctrl+Alt+I", action: "toggle-ai" },
            { label: "Search & Replace", kbd: "Ctrl+Shift+F", action: "focus-search" },
            { label: "Command Palette...", kbd: "Ctrl+Shift+P", action: "palette-commands" },
            { label: theme === "dark" ? "Switch to Light Modern" : "Switch to Dark Modern", kbd: "", action: "toggle-theme" },
          ])}
          ${renderMenuDropdown("deploy", "Deploy", openMenu, [
            { label: "Publish *.sdk.io.vn...", kbd: "", action: "open-deploy" },
            { label: "SEO & Pháp lý VN Audit", kbd: "", action: "open-audit" },
          ])}
        </div>

        <div class="vsc-top-tabs-zone">
          <div class="vsc-tabs" role="tablist">
            ${openTabs
              .map((tabId) => {
                const isModified = !tabId.startsWith(DIFF_TAB_PREFIX) && tabId !== SETTINGS_TAB_ID && changedFiles.some((c) => c.path === tabId);
                const label =
                  tabId === SETTINGS_TAB_ID
                    ? "Settings"
                    : tabId.startsWith(DIFF_TAB_PREFIX)
                      ? `Diff: ${tabId.slice(DIFF_TAB_PREFIX.length)}`
                      : tabId.split("/").pop() ?? tabId;
                return `<div class="vsc-tab ${tabId === activeTab ? "active" : ""}" data-tab="${escapeHtml(tabId)}" role="tab" aria-selected="${tabId === activeTab}">
                  <span>${escapeHtml(label)}${isModified ? " •" : ""}</span>
                  <button type="button" class="vsc-tab-close" data-close-tab="${escapeHtml(tabId)}" aria-label="Close tab" title="Close">&times;</button>
                </div>`;
              })
              .join("")}
            <button type="button" class="vsc-btn-icon vsc-tab-add" id="vsc-tab-new-btn" title="New File" aria-label="New File">${renderIcon("plus", 14)}</button>
          </div>
          <div class="vsc-top-center-tools">
            <button type="button" class="vsc-btn-icon ${bottomPanelOpen ? "active" : ""}" id="vsc-toggle-panel-btn" title="Toggle Panel (Ctrl+J)" aria-label="Toggle Panel">${renderIcon("panelBottom", 15)}</button>
            <button type="button" class="vsc-btn-icon ${aiPaneOpen ? "active" : ""}" id="vsc-toggle-ai-btn" title="Toggle AI Agent (Ctrl+Alt+I)" aria-label="Toggle AI Agent">${renderIcon("sidebarRight", 15)}</button>
          </div>
        </div>

        <div class="vsc-title-right">
          <button type="button" class="vsc-btn-icon" id="vs-keys-btn" title="Cấu hình API Key (BYOK)" aria-label="API Keys (BYOK)">${renderIcon("key", 14)}</button>
          <button type="button" class="vsc-btn vsc-btn-sm vsc-btn-primary" id="vs-deploy-btn">
            ${renderIcon("cloudUpload", 13)}<span>Xuất bản</span>
          </button>
          ${
            session
              ? `<button type="button" class="vsc-btn vsc-btn-sm" id="vs-logout-btn" title="Tài khoản T4VN">${renderIcon("user", 13)}<span>${escapeHtml(session.email ?? session.sub)}</span></button>`
              : `<button type="button" class="vsc-btn vsc-btn-sm" id="vsc-open-signin-btn">${renderIcon("user", 13)}<span>Sign In</span></button>`
          }
        </div>
      </header>

      <div class="vsc-workbench">
        <nav class="vsc-activity" aria-label="Activity Bar">
          <div class="vsc-activity-group">
            <button type="button" class="vsc-act-btn ${activityView === "explorer" && sidebarOpen ? "active" : ""}" data-act="explorer" title="Explorer" aria-label="Explorer" aria-pressed="${activityView === "explorer" && sidebarOpen}">${renderIcon("fileText", 17)}</button>
            <button type="button" class="vsc-act-btn ${activityView === "search" && sidebarOpen ? "active" : ""}" data-act="search" title="Search" aria-label="Search" aria-pressed="${activityView === "search" && sidebarOpen}">${renderIcon("search", 17)}</button>
            <button type="button" class="vsc-act-btn ${activityView === "git" && sidebarOpen ? "active" : ""}" data-act="git" title="Source Control" aria-label="Source Control" aria-pressed="${activityView === "git" && sidebarOpen}">
              ${renderIcon("gitBranch", 17)}
              ${changedFiles.length > 0 ? `<span class="vsc-act-dot"></span>` : ""}
            </button>
            <button type="button" class="vsc-act-btn ${activityView === "audit" && sidebarOpen ? "active" : ""}" data-act="audit" title="SEO &amp; Pháp lý VN (${audit.score}/100)" aria-label="SEO & Pháp lý VN" aria-pressed="${activityView === "audit" && sidebarOpen}">
              ${renderIcon("shieldCheck", 17)}
              <span class="vsc-act-dot ${audit.score >= 95 ? "ok" : ""}"></span>
            </button>
            <button type="button" class="vsc-act-btn ${activityView === "deploy" && sidebarOpen ? "active" : ""}" data-act="deploy" title="Deploy &amp; Cloud" aria-label="Deploy & Cloud" aria-pressed="${activityView === "deploy" && sidebarOpen}">${renderIcon("cloudUpload", 17)}</button>
            <button type="button" class="vsc-act-btn ${activityView === "extensions" && sidebarOpen ? "active" : ""}" data-act="extensions" title="Extensions" aria-label="Extensions" aria-pressed="${activityView === "extensions" && sidebarOpen}">${renderIcon("puzzle", 17)}</button>
          </div>
          <div class="vsc-activity-group">
            <button type="button" class="vsc-act-btn" id="vsc-account-btn" title="Account" aria-label="Account">${renderIcon("user", 17)}</button>
            <button type="button" class="vsc-act-btn ${isSettings ? "active" : ""}" id="vsc-ribbon-settings-btn" title="Settings (Ctrl+,)" aria-label="Settings (Ctrl+,)" aria-pressed="${isSettings}">${renderStudioLogo(17)}</button>
          </div>
        </nav>

        <aside class="vsc-sidebar ${sidebarOpen ? "" : "collapsed"}">
          ${renderSidebarBody(audit, changedFiles)}
          <div class="vsc-vault-footer">
            <button type="button" class="vsc-vault-Switch" id="vs-open-folder-btn" title="Mở hoặc kéo-thả thư mục từ máy tính vào Studio">
              ${renderIcon("chevronsUpDown", 13)}
              <span>${escapeHtml(customWorkspaceLabel ?? activeTpl.id)}</span>
            </button>
            <div style="display:flex;align-items:center;gap:2px;">
              <button type="button" class="vsc-btn-icon" id="vsc-help-audit-btn" title="Chuẩn SEO &amp; Pháp lý VN (${audit.score}/100)" aria-label="Help &amp; Compliance">${renderIcon("helpCircle", 15)}</button>
              <button type="button" class="vsc-btn-icon ${isSettings ? "active" : ""}" id="vsc-settings-btn" title="Settings (Ctrl+,)" aria-label="Settings">${renderIcon("settings", 15)}</button>
            </div>
          </div>
        </aside>

        <main class="vsc-center">
          <div class="vsc-subbar">
            <div class="vsc-subbar-left">
              <button type="button" class="vsc-btn-icon" id="vsc-nav-prev-btn" title="Previous Tab" aria-label="Previous Tab">${renderIcon("arrowLeft", 14)}</button>
              <button type="button" class="vsc-btn-icon" id="vsc-nav-next-btn" title="Next Tab" aria-label="Next Tab">${renderIcon("arrowRight", 14)}</button>
              <span class="vsc-crumb-title">${escapeHtml(isSettings ? "Settings" : activeTab.replace(DIFF_TAB_PREFIX, "Diff / "))}</span>
              ${
                showPreviewPane
                  ? `<div class="vsc-route-pills" role="navigation" aria-label="Preview Routes">
                      <button type="button" class="vsc-route-pill ${activeRoute === "/" ? "active" : ""}" data-quick-route="/">/</button>
                      <button type="button" class="vsc-route-pill ${activeRoute === "/privacy" ? "active" : ""}" data-quick-route="/privacy">/privacy</button>
                      <button type="button" class="vsc-route-pill ${activeRoute === "/terms" ? "active" : ""}" data-quick-route="/terms">/terms</button>
                    </div>
                    <input type="hidden" id="vs-route-input" value="${escapeHtml(activeRoute)}" />
                    <button type="button" class="vsc-btn-icon" id="vsc-preview-reload-btn" title="Reload Preview" aria-label="Reload Preview">${renderIcon("refresh", 13)}</button>`
                  : ""
              }
            </div>
            <div class="vsc-subbar-right">
              ${
                showPreviewPane
                  ? `<button type="button" class="vsc-btn vsc-btn-sm ${visualEditEnabled ? "vsc-btn-primary" : ""}" id="vsc-visual-edit-btn" title="Nhấp trực tiếp vào chữ trên trang để sửa">${renderIcon("edit", 12)}<span>Sửa chữ trực tiếp</span></button>
                     <input type="color" id="vsc-brand-color" class="vsc-color-swatch" value="${escapeHtml(brandAccent)}" title="Màu thương hiệu (Brand Accent)" aria-label="Brand Accent Color" />
                     <div class="vsc-segmented" aria-label="Viewport">
                       <button type="button" class="vsc-seg-btn ${viewportMode === "desktop" ? "active" : ""}" data-viewport="desktop" title="Desktop Preview" aria-label="Desktop Preview">${renderIcon("monitor", 13)}</button>
                       <button type="button" class="vsc-seg-btn ${viewportMode === "mobile" ? "active" : ""}" data-viewport="mobile" title="Mobile Preview" aria-label="Mobile Preview">${renderIcon("smartphone", 13)}</button>
                     </div>`
                  : ""
              }
              <div class="vsc-segmented" aria-label="View Mode">
                <button type="button" class="vsc-seg-btn ${showPreviewPane && !showCodePane ? "active" : ""}" data-layout="preview" title="Xem &amp; sửa trực quan">${renderIcon("eye", 13)}<span>Rendered</span></button>
                <button type="button" class="vsc-seg-btn ${showPreviewPane && showCodePane ? "active" : ""}" data-layout="split" title="Chia đôi Code &amp; Preview">${renderIcon("splitHorizontal", 13)}<span>Split</span></button>
                <button type="button" class="vsc-seg-btn ${showCodePane && !showPreviewPane ? "active" : ""}" data-layout="code" title="Mã nguồn Monaco">${renderIcon("code", 13)}<span>Raw</span></button>
              </div>
            </div>
          </div>

          <div class="vsc-main-split" id="vsc-main-split">
            <div class="vsc-editor-col ${showCodePane && !previewMaximized ? "" : "hidden"}" id="vsc-editor-slot" style="flex:0 0 ${showPreviewPane && showCodePane && !previewMaximized ? splitPercent : 100}%;">
              ${isSettings ? renderSettingsView() : ""}
            </div>
            <div class="vsc-split-sash ${showPreviewPane && showCodePane && !previewMaximized ? "" : "hidden"}" data-split-resizer="true" title="Drag to resize"></div>
            <div class="vsc-preview-col ${showPreviewPane ? "" : "hidden"}" style="flex:1 1 auto;">
              <div class="vsc-preview-stage ${viewportMode === "mobile" ? "mobile-stage" : ""}">
                <div id="vs-preview-host" class="vsc-preview-box ${viewportMode === "mobile" ? "mobile" : ""}"></div>
              </div>
            </div>
          </div>

          <div class="vsc-bottom-panel ${bottomPanelOpen ? "" : "collapsed"}">
            <div class="vsc-panel-tabs">
              <div>
                <button type="button" class="vsc-panel-tab ${bottomTab === "problems" ? "active" : ""}" data-bottom-tab="problems">Problems (${totalProblems})</button>
                <button type="button" class="vsc-panel-tab ${bottomTab === "console" ? "active" : ""}" data-bottom-tab="console">Console (${consoleLogs.length})</button>
                <button type="button" class="vsc-panel-tab ${bottomTab === "output" ? "active" : ""}" data-bottom-tab="output">Output</button>
                <button type="button" class="vsc-panel-tab ${bottomTab === "checkpoints" ? "active" : ""}" data-bottom-tab="checkpoints">Checkpoints (${checkpoints.length})</button>
                <button type="button" class="vsc-panel-tab ${bottomTab === "specs" ? "active" : ""}" data-bottom-tab="specs">Kiro Specs</button>
              </div>
              <button type="button" class="vsc-btn-icon" id="vsc-close-panel-btn" aria-label="Close panel" title="Close">&times;</button>
            </div>
            <div class="vsc-panel-body">
              ${
                bottomTab === "problems"
                  ? totalProblems === 0
                    ? `<div style="color:var(--vsc-muted);">No problems detected.</div>`
                    : `${monacoDiagnostics
                        .map(
                          (d) => `<div class="vsc-tree-node" data-reveal-file="${escapeHtml(d.path)}" data-reveal-line="${d.line}">
                            <span>[${escapeHtml(d.severity)}] ${escapeHtml(d.path)}:${d.line} - ${escapeHtml(d.message)}</span>
                          </div>`,
                        )
                        .join("")}
                       ${[...audit.errors, ...audit.warnings]
                         .map((m) => `<div style="padding:2px 4px;color:var(--vsc-warn);">[SEO/VN] ${escapeHtml(m)}</div>`)
                         .join("")}`
                  : bottomTab === "console"
                    ? `<div style="display:flex;flex-direction:column;gap:.35rem;">
                        <div style="display:flex;gap:.4rem;">
                          <button type="button" class="vsc-btn vsc-btn-sm vsc-btn-primary" id="vsc-ai-fix-console-btn">${renderIcon("sparkle", 12)}<span>Nhờ AI sửa lỗi</span></button>
                          <button type="button" class="vsc-btn vsc-btn-sm" id="vsc-clear-console-btn">Clear</button>
                        </div>
                        ${
                          consoleLogs.length === 0
                            ? `<div style="color:var(--vsc-muted);">No console logs from preview yet.</div>`
                            : consoleLogs
                                .map(
                                  (c) => `<div style="font-family:var(--vsc-mono);color:${c.level === "error" ? "var(--vsc-err)" : c.level === "warn" ? "var(--vsc-warn)" : "var(--vsc-text)"};">[${escapeHtml(c.level)}] ${escapeHtml(c.text)}</div>`,
                                )
                                .join("")
                        }
                      </div>`
                  : bottomTab === "output"
                    ? `<pre style="margin:0;font-family:var(--vsc-mono);white-space:pre-wrap;">${escapeHtml(outputLog)}</pre>`
                  : bottomTab === "checkpoints"
                    ? checkpoints.length === 0
                      ? `<div style="color:var(--vsc-muted);">Chưa có checkpoint nào. Checkpoint tự động tạo trước khi AI cập nhật hoặc sửa trực tiếp.</div>`
                      : checkpoints
                          .map(
                            (cp) => `<div class="vsc-tree-node">
                              <span>${escapeHtml(cp.createdAt)} - ${escapeHtml(cp.label)} (${cp.files.length} files)</span>
                              <button type="button" class="vsc-btn vsc-btn-sm" data-restore-cp="${escapeHtml(cp.id)}">${renderIcon("history", 12)}<span>Khôi phục</span></button>
                            </div>`,
                          )
                          .join("")
                    : `<div style="display:flex;flex-direction:column;gap:.4rem;">
                        <button type="button" class="vsc-btn vsc-btn-sm vsc-btn-primary" id="vsc-init-specs-btn" style="align-self:flex-start;">
                          ${renderIcon("layers", 13)}<span>Khởi tạo bộ Kiro Specs</span>
                        </button>
                        ${files
                          .filter((f) => f.path.startsWith(".vibecode/specs/"))
                          .map(
                            (f) => `<div class="vsc-tree-node" data-file="${escapeHtml(f.path)}">
                              <span>${escapeHtml(f.path)}</span>
                            </div>`,
                          )
                          .join("")}
                      </div>`
              }
            </div>
          </div>
        </main>

        <aside class="vsc-ai-pane ${aiPaneOpen ? "" : "collapsed"}">
          <div class="vsc-ai-header">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;">
              <span style="color:var(--vsc-accent-text);display:inline-flex;">${renderIcon("sparkle", 14)}</span>
              <span class="vsc-ai-task-title">${escapeHtml(aiTaskTitle)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:3px;">
              <button type="button" class="vsc-btn-icon ${aiTab === "spec" ? "active" : ""}" data-ai-tab="${aiTab === "spec" ? "vibe" : "spec"}" title="${aiTab === "spec" ? "Chuyển về Vibe Agent" : "Chuyển sang Spec Mode"}" aria-label="Toggle Spec Mode">${renderIcon("layers", 14)}</button>
              <button type="button" class="vsc-btn-icon" id="vsc-undo-checkpoint-btn" title="Hoàn tác thay đổi gần nhất" aria-label="Hoàn tác" ${checkpoints.length === 0 ? "disabled" : ""}>${renderIcon("history", 14)}</button>
              <button type="button" class="vsc-btn-icon" id="vsc-new-chat-btn" title="Phiên trò chuyện mới" aria-label="New Chat">${renderIcon("plus", 15)}</button>
            </div>
          </div>

          <div class="vsc-ai-log" id="vs-chat-log">
            ${
              chatEntries.length === 0
                ? `<div class="vsc-agent-steps">
                    <div class="vsc-agent-step done"><span class="step-icon">${renderIcon("checkCircle", 13)}</span><span>Đọc cấu trúc dự án (${files.length} tệp)</span></div>
                    <div class="vsc-agent-step done"><span class="step-icon">${renderIcon("checkCircle", 13)}</span><span>Kiểm tra chuẩn SEO &amp; Pháp lý VN (${audit.score}/100)</span></div>
                    <div class="vsc-agent-step"><span class="step-icon">${renderIcon("circle", 13)}</span><span>Sẵn sàng tạo &amp; tự động cập nhật giao diện</span></div>
                  </div>
                  <div class="vsc-hero-card">
                    <div style="display:flex;align-items:center;gap:.45rem;font-weight:600;margin-bottom:.3rem;color:var(--vsc-text-bright);font-size:.82rem;">
                      <span>Bắt đầu nhanh với AI Agent</span>
                    </div>
                    <p style="margin:0 0 .7rem;font-size:.75rem;color:var(--vsc-muted);line-height:1.48;">Zero-Backend BYOK - AI tự động ghi thay đổi vào dự án và tạo điểm lưu để bạn bấm <strong>Hoàn tác</strong> bất kỳ lúc nào.</p>
                    <div style="display:flex;flex-direction:column;gap:.4rem;">
                      ${QUICK_PROMPTS.map(
                        (p) => `<button type="button" class="vsc-starter-btn" data-quick-prompt="${escapeHtml(p)}">${renderIcon("sparkle", 13)}<span>${escapeHtml(p)}</span></button>`,
                      ).join("")}
                    </div>
                  </div>`
                : chatEntries
                    .map((entry, idx) => {
                      if (entry.role === "user") {
                        return `<div class="vsc-ai-msg user">${escapeHtml(entry.text)}</div>`;
                      }
                      const applied = entry.appliedFiles ?? [];
                      const appliedCardHtml =
                        applied.length > 0
                          ? `<div class="vsc-agent-edit-card">
                              <div class="vsc-agent-edit-head">
                                <span style="display:inline-flex;align-items:center;gap:5px;color:var(--vsc-text-bright);font-weight:600;">
                                  ${renderIcon("sparkle", 13)}
                                  <span>Updated ${escapeHtml(applied[0].path)}${applied.length > 1 ? ` +${applied.length - 1}` : ""}</span>
                                </span>
                                <span class="vsc-agent-badge">Auto-applied</span>
                              </div>
                              <div class="vsc-agent-edit-body">
                                ${applied
                                  .map(
                                    (af, fIdx) => `<div class="vsc-agent-diff-row">
                                      <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                        <span>${escapeHtml(af.path)}</span>
                                        <span class="vsc-diff-stat-add">+${af.added}</span>
                                        ${af.removed > 0 ? `<span class="vsc-diff-stat-del">-${af.removed}</span>` : ""}
                                      </span>
                                      <div style="display:flex;gap:4px;flex-shrink:0;">
                                        <button type="button" class="vsc-btn vsc-btn-sm" data-view-rendered="${escapeHtml(af.path)}">${renderIcon("eye", 11)}<span>Rendered</span></button>
                                        <button type="button" class="vsc-btn vsc-btn-sm" data-diff-applied-msg="${idx}" data-diff-applied-file="${fIdx}">${renderIcon("code", 11)}<span>Raw</span></button>
                                      </div>
                                    </div>`,
                                  )
                                  .join("")}
                              </div>
                            </div>
                            <div class="vsc-agent-steps">
                              <div class="vsc-agent-step done"><span class="step-icon">${renderIcon("checkCircle", 13)}</span><span>Phân tích ngữ cảnh &amp; chuẩn SEO ${audit.score}/100</span></div>
                              <div class="vsc-agent-step done"><span class="step-icon">${renderIcon("checkCircle", 13)}</span><span>Đã tự động cập nhật ${applied.length} tệp vào dự án</span></div>
                            </div>`
                          : "";
                      return `<div class="vsc-ai-msg ai">
                        ${appliedCardHtml}
                        <div class="vsc-ai-narrative">${renderRichChatMarkdown(entry.text)}</div>
                      </div>`;
                    })
                    .join("")
            }
          </div>

          ${
            checkpoints.length > 0 || changedFiles.length > 0
              ? `<div class="vsc-changes-dock">
                  <div class="vsc-changes-dock-top">
                    <span style="display:inline-flex;align-items:center;gap:5px;font-weight:500;color:var(--vsc-text-bright);">
                      ${renderIcon("fileText", 13)}
                      <span>${changedFiles.length > 0 ? `${changedFiles.length} tệp đã thay đổi` : escapeHtml(checkpoints[0].label)}</span>
                    </span>
                    <div style="display:flex;align-items:center;gap:4px;">
                      ${
                        changedFiles.length > 0
                          ? `<button type="button" class="vsc-btn vsc-btn-sm" id="vsc-dock-diff-btn">${renderIcon("code", 11)}<span>Xem Raw Diff</span></button>`
                          : ""
                      }
                      <button type="button" class="vsc-btn vsc-btn-sm vsc-btn-primary" data-undo-latest="true" ${checkpoints.length === 0 ? "disabled" : ""}>${renderIcon("rotateCcw", 11)}<span>Hoàn tác</span></button>
                    </div>
                  </div>
                  ${
                    changedFiles.length > 0
                      ? `<div class="vsc-changes-chips">
                          ${changedFiles
                            .slice(0, 4)
                            .map(
                              (cf) => `<button type="button" class="vsc-change-chip" data-file="${escapeHtml(cf.path)}"><span>${escapeHtml(cf.path)}</span></button>`,
                            )
                            .join("")}
                        </div>`
                      : ""
                  }
                </div>`
              : ""
          }

          <form class="vsc-composer-wrap" id="vs-chat-form">
            <div class="vsc-composer-card">
              <div class="vsc-ctx-pills">
                <button type="button" class="vsc-ctx-pill ${attachActiveCtx ? "active" : ""}" id="vsc-ctx-active" title="Đính kèm tệp đang mở">
                  ${renderIcon("fileText", 11)}
                  <span>${escapeHtml(activeFile?.path ?? "index.html")}</span>
                </button>
                ${
                  totalProblems > 0
                    ? `<button type="button" class="vsc-ctx-pill ${attachProblemsCtx ? "active" : ""}" id="vsc-ctx-problems">@problems (${totalProblems})</button>`
                    : ""
                }
                <button type="button" class="vsc-ctx-pill ${attachCategoryCtx ? "active" : ""}" id="vsc-ctx-category">@${escapeHtml(siteCategory)}</button>
                <label class="vsc-ctx-pill ${strixOptIn ? "active" : ""}" title="Chỉ quét bảo mật Strix bằng AI khi bạn tick chọn (Tắt mặc định = 0 tốn token)">
                  <input type="checkbox" id="vsc-strix-optin" ${strixOptIn ? "checked" : ""} style="margin:0;width:11px;height:11px;accent-color:var(--vsc-accent);cursor:pointer;" />
                  <span>Strix Scan</span>
                </label>
              </div>
              <textarea class="vsc-composer-textarea" id="vs-chat-input" rows="2" placeholder="Ask anything, @ to mention, / for actions..."></textarea>
              <div class="vsc-composer-foot">
                <div class="vsc-composer-foot-left">
                  <button type="button" class="vsc-btn-icon" id="vsc-simple-import-zip-btn" title="Tải tệp / .ZIP lên (+)" aria-label="Tải .ZIP">${renderIcon("plus", 14)}</button>
                  <select class="vsc-ghost-select" id="vs-provider-select" aria-label="AI Provider">
                    <option value="gemini" ${selectedProvider === "gemini" ? "selected" : ""}>Gemini 2.5 ▾</option>
                    <option value="openai" ${selectedProvider === "openai" ? "selected" : ""}>OpenAI GPT ▾</option>
                    <option value="claude" ${selectedProvider === "claude" ? "selected" : ""}>Claude Sonnet ▾</option>
                    <option value="custom" ${selectedProvider === "custom" ? "selected" : ""}>Custom / Ollama ▾</option>
                  </select>
                </div>
                <div class="vsc-composer-foot-right">
                  <button type="button" class="vsc-mode-pill" id="vsc-persona-btn" title="Chuyển chế độ Vibe (Dev) / Ask (Teach)">
                    ${renderIcon(persona === "dev" ? "sparkle" : "lock", 12)}
                    <span>${persona === "dev" ? "Vibe ▾" : "Teach ▾"}</span>
                  </button>
                  ${
                    isStreaming
                      ? `<button type="button" class="vsc-send-circle stop" id="vsc-stop-ai-btn" title="Dừng tạo">${renderIcon("stop", 13)}</button>`
                      : `<button type="submit" class="vsc-send-circle" title="Send (Enter)">${renderIcon("arrowRightSmall", 14)}</button>`
                  }
                </div>
              </div>
            </div>
          </form>
        </aside>
      </div>

      <footer class="vsc-statusbar">
        <div class="vsc-status-group">
          <button type="button" class="vsc-status-btn" id="vsc-status-git">${renderIcon("gitBranch", 11)}<span>main (${changedFiles.length})</span></button>
          <button type="button" class="vsc-status-btn" id="vsc-status-problems">
            ${renderIcon("xCircle", 11)}<span>${errCount}</span>
            ${renderIcon("alertTriangle", 11)}<span>${warnCount}</span>
          </button>
          <button type="button" class="vsc-status-btn" id="vsc-status-audit">${renderIcon("shieldCheck", 11)}<span>Chuẩn Web: ${audit.score}/100</span></button>
        </div>
        <div class="vsc-status-group">
          <span id="vsc-status-cursor">Ln ${cursorLine}, Col ${cursorCol}</span>
          <span>${wordCount} words</span>
          <span>${charCount} characters</span>
          <button type="button" class="vsc-status-btn" id="vsc-status-byok">${renderIcon("key", 11)}<span>${escapeHtml(PROVIDER_LABELS[selectedProvider])} (BYOK)</span></button>
        </div>
      </footer>

      ${paletteMode ? renderCommandPaletteOverlay(paletteMode, paletteQuery, files, paletteIndex) : ""}
      ${showSignInModal ? renderSignInModalOverlay(accountOrigin, sso.isLocalDevAllowed()) : ""}
    </div>`;

    const editorSlot = root.querySelector("#vsc-editor-slot");
    if (editorSlot && !isSettings && showCodePane) {
      if (isDiff) {
        editorSlot.appendChild(monacoDiffHost);
      } else {
        editorSlot.appendChild(monacoCodeHost);
      }
      syncEditorState();
    }

    const previewHost = root.querySelector("#vs-preview-host") as HTMLElement | null;
    if (previewHost && showPreviewPane) {
      const reparented = previewHostEl.parentElement !== previewHost;
      if (reparented) {
        previewHost.appendChild(previewHostEl);
        // Chromium resets an iframe's srcdoc document whenever its host node is re-parented
        lastPreviewSignature = 0;
        dirtyVisualSrcdoc = true;
      }
      if (!preview) {
        preview = mountPreviewIframe(previewHostEl, {
          onNavigate: (route) => {
            activeRoute = route;
            const routeInput = root.querySelector("#vs-route-input") as HTMLInputElement | null;
            if (routeInput) routeInput.value = route;
            lastPreviewSignature = computePreviewSignature(files, activeRoute);
            preview?.update(files, activeRoute);
          },
          onConsole: (entry) => {
            consoleLogs = [...consoleLogs.slice(-99), entry];
            const tabBtn = root.querySelector('[data-bottom-tab="console"]');
            if (tabBtn) tabBtn.textContent = `Console (${consoleLogs.length})`;
          },
          onVisualTextEdit: (payload) => {
            applyVisualTextEdit(payload);
          },
        });
      }
      const nextSignature = computePreviewSignature(files, activeRoute);
      if (nextSignature !== lastPreviewSignature || dirtyVisualSrcdoc) {
        lastPreviewSignature = nextSignature;
        dirtyVisualSrcdoc = false;
        preview.update(files, activeRoute, reparented);
      }
      preview.setVisualEdit?.(visualEditEnabled);
    }

    wireEvents();
  };

  const handleAction = async (action: string) => {
    openMenu = null;
    switch (action) {
      case "new-file":
        activityView = "explorer";
        sidebarOpen = true;
        inlineCreateKind = "file";
        break;
      case "open-folder": {
        const opened = await fsAdapter.openLocalDirectory();
        if (opened && opened.length > 0) {
          files = opened;
          baselineFiles = new Map(files.map((f) => [f.path, f.content]));
          openTabs = [files[0].path];
          activeTab = files[0].path;
        }
        break;
      }
      case "export-zip": {
        const zipBytes = createZipArchive(files);
        const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: "application/zip" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "vibecode-site.zip";
        a.click();
        URL.revokeObjectURL(url);
        deployStatus = "Đã tải xuống vibecode-site.zip.";
        break;
      }
      case "open-settings":
        openTab(SETTINGS_TAB_ID);
        return;
      case "focus-search":
        activityView = "search";
        sidebarOpen = true;
        break;
      case "format-doc":
        codeEditor?.formatDocument?.();
        return;
      case "toggle-sidebar":
        sidebarOpen = !sidebarOpen;
        break;
      case "toggle-bottom":
        bottomPanelOpen = !bottomPanelOpen;
        break;
      case "toggle-ai":
        aiPaneOpen = !aiPaneOpen;
        break;
      case "toggle-theme":
        theme = theme === "dark" ? "light" : "dark";
        break;
      case "palette-files":
        paletteMode = "files";
        paletteQuery = "";
        break;
      case "palette-commands":
        paletteMode = "commands";
        paletteQuery = "";
        break;
      case "open-deploy":
        activityView = "deploy";
        sidebarOpen = true;
        await loadAuthConfigTtl();
    await loadUserSites();
        break;
      case "open-audit":
        activityView = "audit";
        sidebarOpen = true;
        break;
    }
    render();
  };

  const wireEvents = () => {
    root.querySelectorAll("[data-menu]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = (btn as HTMLElement).dataset.menu ?? null;
        openMenu = openMenu === id ? null : id;
        render();
      });
    });

    root.querySelectorAll("[data-menu-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = (btn as HTMLElement).dataset.menuAction ?? "";
        void handleAction(act);
      });
    });

    root.querySelector("#vsc-cmd-center-btn")?.addEventListener("click", () => {
      paletteMode = "files";
      paletteQuery = "";
      render();
      (root.querySelector("#vsc-palette-input") as HTMLInputElement | null)?.focus();
    });

    root.querySelectorAll("[data-experience]").forEach((btn) => {
      btn.addEventListener("click", () => {
        experienceMode = ((btn as HTMLElement).dataset.experience as ExperienceMode) ?? "pro";
        render();
      });
    });

    root.querySelector("#vsc-undo-checkpoint-btn")?.addEventListener("click", () => {
      if (checkpoints.length > 0) restoreCheckpoint(checkpoints[0].id);
    });
    root.querySelectorAll("[data-undo-latest]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (checkpoints.length > 0) restoreCheckpoint(checkpoints[0].id);
      });
    });
    root.querySelector("#vsc-dock-diff-btn")?.addEventListener("click", () => {
      const firstChanged = getChangedFiles()[0];
      if (!firstChanged) return;
      const base = baselineFiles.get(firstChanged.path) ?? "";
      layoutMode = "code";
      openDiffTab(firstChanged.path, base, firstChanged.content);
    });
    root.querySelectorAll("[data-view-rendered]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fp = (btn as HTMLElement).dataset.viewRendered ?? "";
        layoutMode = "preview";
        if (fp) openTab(fp);
        else render();
      });
    });
    root.querySelectorAll("[data-diff-applied-msg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mIdx = Number((btn as HTMLElement).dataset.diffAppliedMsg);
        const fIdx = Number((btn as HTMLElement).dataset.diffAppliedFile);
        const af = chatEntries[mIdx]?.appliedFiles?.[fIdx];
        if (!af) return;
        layoutMode = "code";
        openDiffTab(af.path, af.before, af.after);
      });
    });
    root.querySelector("#vsc-toggle-templates-btn")?.addEventListener("click", () => {
      showTemplateDrawer = !showTemplateDrawer;
      sidebarOpen = true;
      activityView = "explorer";
      render();
    });
    root.querySelector("#vsc-top-templates-btn")?.addEventListener("click", () => {
      showTemplateDrawer = !showTemplateDrawer;
      sidebarOpen = true;
      activityView = "explorer";
      render();
    });
    root.querySelector("#vsc-tab-new-btn")?.addEventListener("click", () => {
      sidebarOpen = true;
      activityView = "explorer";
      inlineCreateKind = "file";
      render();
      (root.querySelector("#vsc-new-file-input") as HTMLInputElement | null)?.focus();
    });
    root.querySelector("#vsc-help-audit-btn")?.addEventListener("click", () => void handleAction("open-audit"));
    root.querySelector("#vsc-ribbon-settings-btn")?.addEventListener("click", () => openTab(SETTINGS_TAB_ID));
    root.querySelector("#vsc-nav-prev-btn")?.addEventListener("click", () => {
      if (openTabs.length <= 1) return;
      const curIdx = Math.max(0, openTabs.indexOf(activeTab));
      activeTab = openTabs[(curIdx - 1 + openTabs.length) % openTabs.length];
      render();
    });
    root.querySelector("#vsc-nav-next-btn")?.addEventListener("click", () => {
      if (openTabs.length <= 1) return;
      const curIdx = Math.max(0, openTabs.indexOf(activeTab));
      activeTab = openTabs[(curIdx + 1) % openTabs.length];
      render();
    });

    root.querySelector("#vsc-simple-publish-btn")?.addEventListener("click", () => void handleAction("open-deploy"));

    root.querySelector("#vsc-visual-edit-btn")?.addEventListener("click", (e) => {
      visualEditEnabled = !visualEditEnabled;
      const btn = e.currentTarget as HTMLElement | null;
      btn?.classList.toggle("vsc-btn-primary", visualEditEnabled);
      btn?.classList.toggle("active", visualEditEnabled);
      if (visualEditEnabled) {
        visualEditCheckpointRecorded = false;
      } else if (dirtyVisualSrcdoc) {
        lastPreviewSignature = computePreviewSignature(files, activeRoute);
        dirtyVisualSrcdoc = false;
        preview?.update(files, activeRoute);
      }
      preview?.setVisualEdit?.(visualEditEnabled);
    });

    root.querySelector("#vsc-brand-color")?.addEventListener("input", (e) => {
      applyBrandColor((e.target as HTMLInputElement).value);
    });

    root.querySelectorAll("[data-layout]").forEach((btn) => {
      btn.addEventListener("click", () => {
        layoutMode = ((btn as HTMLElement).dataset.layout as LayoutMode) ?? "preview";
        previewMaximized = false;
        if (activeTab === SETTINGS_TAB_ID && layoutMode !== "code") {
          activeTab = openTabs.find((t) => t !== SETTINGS_TAB_ID) ?? files[0]?.path ?? "index.html";
        }
        render();
      });
    });

    // Draggable Split Sash
    const sash = root.querySelector("[data-split-resizer]") as HTMLElement | null;
    const splitContainer = root.querySelector("#vsc-main-split") as HTMLElement | null;
    sash?.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (!splitContainer) return;
      sash.classList.add("dragging");
      const onMove = (moveEvent: MouseEvent) => {
        const rect = splitContainer.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = ((moveEvent.clientX - rect.left) / rect.width) * 100;
        splitPercent = Math.max(25, Math.min(75, Math.round(pct)));
        const slot = root.querySelector("#vsc-editor-slot") as HTMLElement | null;
        if (slot) slot.style.flex = `0 0 ${splitPercent}%`;
        codeEditor?.layout?.();
        diffEditor?.layout?.();
      };
      const onUp = () => {
        sash.classList.remove("dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });

    root.querySelector("#vsc-toggle-side-btn")?.addEventListener("click", () => void handleAction("toggle-sidebar"));
    root.querySelector("#vsc-toggle-panel-btn")?.addEventListener("click", () => void handleAction("toggle-bottom"));
    root.querySelector("#vsc-toggle-ai-btn")?.addEventListener("click", () => void handleAction("toggle-ai"));
    root.querySelector("#vsc-persona-btn")?.addEventListener("click", () => {
      persona = persona === "dev" ? "teach" : "dev";
      render();
    });
    root.querySelector("#vsc-status-persona")?.addEventListener("click", () => {
      persona = persona === "dev" ? "teach" : "dev";
      render();
    });
    root.querySelector("#vs-keys-btn")?.addEventListener("click", () => openTab(SETTINGS_TAB_ID));
    root.querySelector("#vsc-settings-btn")?.addEventListener("click", () => openTab(SETTINGS_TAB_ID));
    root.querySelector("#vsc-status-byok")?.addEventListener("click", () => openTab(SETTINGS_TAB_ID));
    root.querySelector("#vs-deploy-btn")?.addEventListener("click", () => void handleAction("open-deploy"));
    root.querySelector("#vsc-status-audit")?.addEventListener("click", () => void handleAction("open-audit"));
    root.querySelector("#vsc-status-git")?.addEventListener("click", () => {
      activityView = "git";
      sidebarOpen = true;
      render();
    });
    root.querySelector("#vsc-status-problems")?.addEventListener("click", () => {
      bottomPanelOpen = true;
      bottomTab = "problems";
      render();
    });
    root.querySelector("#vsc-open-signin-btn")?.addEventListener("click", () => {
      showSignInModal = true;
      render();
    });
    root.querySelector("#vsc-account-btn")?.addEventListener("click", () => {
      showSignInModal = true;
      render();
    });
    root.querySelector("#vsc-close-signin-btn")?.addEventListener("click", () => {
      showSignInModal = false;
      render();
    });

    root.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = ((btn as HTMLElement).dataset.act as ActivityView) ?? "explorer";
        if (activityView === next) {
          sidebarOpen = !sidebarOpen;
        } else {
          activityView = next;
          sidebarOpen = true;
        }
        render();
      });
    });

    root.querySelector("#vs-add-file-btn")?.addEventListener("click", () => {
      inlineCreateKind = "file";
      render();
      (root.querySelector("#vsc-new-file-input") as HTMLInputElement | null)?.focus();
    });
    root.querySelector("#vsc-new-folder-btn")?.addEventListener("click", () => {
      inlineCreateKind = "folder";
      render();
      (root.querySelector("#vsc-new-file-input") as HTMLInputElement | null)?.focus();
    });
    root.querySelector("#vs-open-folder-btn")?.addEventListener("click", () => void handleAction("open-folder"));
    root.querySelectorAll("[data-export-zip]").forEach((btn) => {
      btn.addEventListener("click", () => void handleAction("export-zip"));
    });

    root.querySelector("#vsc-import-zip-btn")?.addEventListener("click", () => {
      (root.querySelector("#vsc-import-zip-input") as HTMLInputElement | null)?.click();
    });

    root.querySelector("#vsc-simple-import-zip-btn")?.addEventListener("click", () => {
      (root.querySelector("#vsc-import-zip-input") as HTMLInputElement | null)?.click();
    });

    root.querySelector("#vsc-import-zip-input")?.addEventListener("change", async (e) => {
      const input = e.target as HTMLInputElement;
      const picked = Array.from(input.files ?? []);
      if (picked.length === 0) return;
      createCheckpoint("Import files/.zip");
      for (const file of picked) {
        if (file.name.toLowerCase().endsWith(".zip")) {
          const extracted = await extractZipArchive(new Uint8Array(await file.arrayBuffer()));
          files = mergeGeneratedFiles(files, extracted);
        } else {
          files = upsertWorkspaceFile(files, file.name, await file.text());
        }
      }
      saveWorkspaceDraft(files);
      void fsAdapter.saveAllFiles(files);
      render();
    });

    root.querySelector("#vsc-reset-template-btn")?.addEventListener("click", () => {
      const tpl = STARTER_TEMPLATES.find((t) => t.id === activeTemplateId) ?? STARTER_TEMPLATES[0];
      clearWorkspaceDraft();
      files = tpl.files.map((f) => ({ ...f }));
      syncBrandAccentFromFiles();
      baselineFiles = new Map(files.map((f) => [f.path, f.content]));
      openTabs = [files[0]?.path ?? "index.html"];
      activeTab = openTabs[0];
      activeRoute = "/";
      void fsAdapter.saveAllFiles(files);
      render();
    });

    root.querySelector("#vsc-create-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = ((root.querySelector("#vsc-new-file-input") as HTMLInputElement | null)?.value ?? "").trim();
      if (!val || val.includes("..")) return;
      const clean = val.replace(/^\/+/, "");
      if (inlineCreateKind === "folder") {
        files = upsertWorkspaceFile(files, `${clean}/.gitkeep`, "");
      } else {
        files = upsertWorkspaceFile(files, clean, "");
        openTab(clean);
      }
      inlineCreateKind = null;
      void fsAdapter.saveAllFiles(files);
      render();
    });

    root.querySelectorAll("[data-folder]").forEach((el) => {
      el.addEventListener("click", () => {
        const folder = (el as HTMLElement).dataset.folder ?? "";
        if (collapsedFolders.has(folder)) collapsedFolders.delete(folder);
        else collapsedFolders.add(folder);
        render();
      });
    });

    root.querySelectorAll("[data-file], [data-tab-jump]").forEach((el) => {
      el.addEventListener("click", () => {
        const target = (el as HTMLElement).dataset.file ?? (el as HTMLElement).dataset.tabJump ?? "";
        if (target) openTab(target);
      });
    });

    root.querySelectorAll("[data-reveal-file]").forEach((el) => {
      el.addEventListener("click", () => {
        const target = (el as HTMLElement).dataset.revealFile ?? "";
        const line = Number((el as HTMLElement).dataset.revealLine ?? "1");
        if (target) {
          openTab(target);
          codeEditor?.revealLine?.(line, 1);
        }
      });
    });

    root.querySelectorAll("[data-rename-path]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        renameTargetPath = (el as HTMLElement).dataset.renamePath ?? null;
        render();
        (root.querySelector("#vsc-rename-input") as HTMLInputElement | null)?.focus();
      });
    });

    root.querySelectorAll(".vsc-rename-form").forEach((form) => {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const oldPath = (form as HTMLElement).dataset.oldPath ?? "";
        const newPath = ((root.querySelector("#vsc-rename-input") as HTMLInputElement | null)?.value ?? "").trim();
        if (!oldPath || !newPath || newPath.includes("..")) return;
        const target = files.find((f) => f.path === oldPath);
        if (target) {
          files = removeWorkspaceFile(files, oldPath);
          files = upsertWorkspaceFile(files, newPath, target.content);
          openTabs = openTabs.map((t) => (t === oldPath ? newPath : t));
          if (activeTab === oldPath) activeTab = newPath;
          void fsAdapter.saveAllFiles(files);
        }
        renameTargetPath = null;
        render();
      });
    });

    root.querySelectorAll("[data-delete-path]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const target = (el as HTMLElement).dataset.deletePath ?? "";
        if (!target || files.length <= 1) return;
        files = removeWorkspaceFile(files, target);
        openTabs = openTabs.filter((t) => t !== target);
        if (activeTab === target) activeTab = openTabs[0] ?? files[0].path;
        void fsAdapter.deleteFile(target);
        void fsAdapter.saveAllFiles(files);
        render();
      });
    });

    root.querySelector("#vs-category-select")?.addEventListener("change", (e) => {
      siteCategory = (e.target as HTMLSelectElement).value as SiteCategory;
      render();
    });

    root.querySelector("#vs-template-select")?.addEventListener("change", (e) => {
      const id = (e.target as HTMLSelectElement).value;
      const tpl = STARTER_TEMPLATES.find((t) => t.id === id);
      if (tpl) {
        activeTemplateId = tpl.id;
        files = tpl.files.map((f) => ({ ...f }));
        syncBrandAccentFromFiles();
        baselineFiles = new Map(files.map((f) => [f.path, f.content]));
        siteCategory = tpl.category;
        openTabs = [files[0]?.path ?? "index.html"];
        activeTab = openTabs[0];
        activeRoute = "/";
        void fsAdapter.saveAllFiles(files);
        render();
      }
    });

    root.querySelector("#vsc-search-input")?.addEventListener("input", (e) => {
      searchQuery = (e.target as HTMLInputElement).value;
      render();
      const inp = root.querySelector("#vsc-search-input") as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(searchQuery.length, searchQuery.length);
      }
    });

    root.querySelector("#vsc-replace-input")?.addEventListener("input", (e) => {
      replaceQuery = (e.target as HTMLInputElement).value;
    });

    root.querySelector("#vsc-replace-all-btn")?.addEventListener("click", () => {
      if (!searchQuery) return;
      files = files.map((f) => ({ ...f, content: f.content.split(searchQuery).join(replaceQuery) }));
      void fsAdapter.saveAllFiles(files);
      render();
    });

    root.querySelector("#vsc-commit-baseline-btn")?.addEventListener("click", () => {
      baselineFiles = new Map(files.map((f) => [f.path, f.content]));
      outputLog += `[Git] Committed baseline snapshot (${files.length} files).\n`;
      render();
    });

    root.querySelectorAll("[data-diff-baseline]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).dataset.discardFile) return;
        const target = (el as HTMLElement).dataset.diffBaseline ?? "";
        const current = files.find((f) => f.path === target)?.content ?? "";
        const base = baselineFiles.get(target) ?? "";
        openDiffTab(target, base, current);
      });
    });

    root.querySelectorAll("[data-discard-file]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const target = (el as HTMLElement).dataset.discardFile ?? "";
        const base = baselineFiles.get(target);
        if (base !== undefined) {
          files = upsertWorkspaceFile(files, target, base);
          void fsAdapter.saveAllFiles(files);
          render();
        }
      });
    });

    root.querySelectorAll("[data-tab]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).dataset.closeTab) return;
        activeTab = (el as HTMLElement).dataset.tab ?? activeTab;
        render();
      });
    });

    root.querySelectorAll("[data-close-tab]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const target = (el as HTMLElement).dataset.closeTab ?? "";
        openTabs = openTabs.filter((t) => t !== target);
        if (activeTab === target) {
          activeTab = openTabs[0] ?? files[0]?.path ?? SETTINGS_TAB_ID;
        }
        render();
      });
    });

    root.querySelector("#vsc-preview-reload-btn")?.addEventListener("click", () => preview?.update(files, activeRoute, true));
    root.querySelectorAll("[data-quick-route]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeRoute = (btn as HTMLElement).dataset.quickRoute ?? "/";
        render();
      });
    });
    root.querySelector("#vs-route-input")?.addEventListener("change", (e) => {
      activeRoute = (e.target as HTMLInputElement).value || "/";
      preview?.update(files, activeRoute);
    });
    root.querySelectorAll("[data-viewport]").forEach((btn) => {
      btn.addEventListener("click", () => {
        viewportMode = ((btn as HTMLElement).dataset.viewport as ViewportMode) ?? "desktop";
        render();
      });
    });
    root.querySelector("#vsc-preview-max-btn")?.addEventListener("click", () => {
      previewMaximized = !previewMaximized;
      render();
    });

    root.querySelectorAll("[data-bottom-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        bottomTab = ((btn as HTMLElement).dataset.bottomTab as BottomTab) ?? "problems";
        render();
      });
    });
    root.querySelector("#vsc-close-panel-btn")?.addEventListener("click", () => {
      bottomPanelOpen = false;
      render();
    });
    root.querySelector("#vsc-init-specs-btn")?.addEventListener("click", () => {
      files = upsertWorkspaceFile(files, ".vibecode/specs/requirements.md", "# Requirements\n\n- User goals & compliance\n");
      files = upsertWorkspaceFile(files, ".vibecode/specs/design.md", "# Architecture & Design\n\n- Pages, API, Security\n");
      files = upsertWorkspaceFile(files, ".vibecode/specs/tasks.md", "# Implementation Tasks\n\n- [ ] Build UI\n");
      void fsAdapter.saveAllFiles(files);
      openTab(".vibecode/specs/requirements.md");
    });

    root.querySelector("#vs-key-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      selectedProvider = ((root.querySelector("#vs-modal-provider") as HTMLSelectElement | null)?.value ?? "gemini") as AiProviderId;
      modelId = ((root.querySelector("#vs-set-model") as HTMLInputElement | null)?.value ?? "").trim() || modelId;
      customBaseUrl = ((root.querySelector("#vs-set-baseurl") as HTMLInputElement | null)?.value ?? "").trim();
      keyStorageMode = ((root.querySelector("#vs-modal-mode") as HTMLSelectElement | null)?.value ?? "memory") as AiKeyStorageMode;
      const rawKey = ((root.querySelector("#vs-modal-apikey") as HTMLInputElement | null)?.value ?? "").trim();
      if (rawKey) {
        await keyStore.setKey(selectedProvider, rawKey, keyStorageMode);
      }
      theme = ((root.querySelector("#vs-set-theme") as HTMLSelectElement | null)?.value ?? "dark") as "dark" | "light";
      fontSize = Number((root.querySelector("#vs-set-fontsize") as HTMLInputElement | null)?.value ?? "13");
      wordWrap = Boolean((root.querySelector("#vs-set-wrap") as HTMLInputElement | null)?.checked);
      minimap = Boolean((root.querySelector("#vs-set-minimap") as HTMLInputElement | null)?.checked);
      await refreshKeyStatus();
      outputLog += `[Settings] Saved (${selectedProvider} / ${theme}).\n`;
      render();
    });

    root.querySelector("#vsc-test-ai-btn")?.addEventListener("click", async () => {
      testAiResult = "Đang kiểm tra kết nối AI...";
      render();
      const { key } = await keyStore.getKey(selectedProvider);
      const res = await testAiProviderConnection({
        provider: selectedProvider,
        apiKey: key ?? undefined,
        model: modelId,
        customBaseUrl,
      });
      testAiResult = `${res.ok ? "OK" : "Lỗi"} (${res.latencyMs}ms): ${res.message}`;
      render();
    });

    root.querySelector("#vs-wipe-keys-btn")?.addEventListener("click", async () => {
      await keyStore.wipeAllKeys();
      hasActiveKey = false;
      outputLog += "[Security] All BYOK keys wiped.\n";
      render();
    });

    root.querySelector("#vs-deploy-sdk-btn")?.addEventListener("click", async () => {
      if (edition !== "web") return;
      if (!sso.getAccessToken()) {
        showSignInModal = true;
        render();
        return;
      }
      const subdomain = (root.querySelector("#vs-deploy-sub") as HTMLInputElement | null)?.value.trim() ?? "";
      const res = await deployToSdkCloud({
        edition,
        files,
        projectName: subdomain || "my-site",
        subdomain,
        apiBaseUrl,
        accessToken: sso.getAccessToken(),
      });
      deployStatus = res.message;
      publishedUrl = res.url ?? "";
      await loadAuthConfigTtl();
    await loadUserSites();
      render();
    });

    root.querySelectorAll("[data-copy-site]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const url = (btn as HTMLElement).dataset.copySite ?? "";
        void navigator.clipboard?.writeText(url);
        deployStatus = `Đã sao chép ${url}`;
        render();
      });
    });

    root.querySelectorAll("[data-renew-site]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sub = (btn as HTMLElement).dataset.renewSite ?? "";
        if (!sub || !sso.getAccessToken()) return;
        const res = await deployToSdkCloud({
          edition,
          files,
          projectName: sub,
          subdomain: sub,
          apiBaseUrl,
          accessToken: sso.getAccessToken(),
        });
        deployStatus = res.message;
        publishedUrl = res.url ?? "";
        await loadUserSites();
        render();
      });
    });

    root.querySelectorAll("[data-delete-site]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sub = (btn as HTMLElement).dataset.deleteSite ?? "";
        if (!sub || !sso.getAccessToken()) return;
        const res = await fetch(`${apiBaseUrl}/api/sites/${encodeURIComponent(sub)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${sso.getAccessToken()}` },
        });
        deployStatus = res.ok ? `Đã xóa ${sub}.sdk.io.vn` : `Xóa thất bại (${res.status})`;
        await loadUserSites();
        render();
      });
    });

    root.querySelector("#vs-deploy-cf-btn")?.addEventListener("click", async () => {
      const res = await deployToCloudflare({
        edition,
        files: buildCfVicodeProjectBundle("cf-vicode-app", files),
        projectName: "cf-vicode-app",
      });
      deployStatus = res.message;
      render();
    });

    root.querySelector("#vs-deploy-vercel-btn")?.addEventListener("click", async () => {
      const token = (root.querySelector("#vs-vercel-token") as HTMLInputElement | null)?.value.trim() ?? "";
      if (!token) {
        deployStatus = "Vui lòng nhập Vercel Token.";
        render();
        return;
      }
      const res = await deployToVercel({ edition, files, projectName: "vibecode-site", providerToken: token });
      deployStatus = res.message;
      publishedUrl = res.url ?? "";
      render();
    });

    root.querySelector("#vs-deploy-vps-btn")?.addEventListener("click", async () => {
      const res = await generateVpsDeployBundle({ edition, files, projectName: "vibecode-site" });
      if (res.artifacts?.length) {
        files = mergeGeneratedFiles(files, res.artifacts);
        void fsAdapter.saveAllFiles(files);
      }
      deployStatus = res.message;
      render();
    });

    root.querySelectorAll("[data-ai-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        aiTab = ((btn as HTMLElement).dataset.aiTab as "vibe" | "spec") ?? "vibe";
        render();
      });
    });

    root.querySelector("#vsc-ctx-active")?.addEventListener("click", () => {
      attachActiveCtx = !attachActiveCtx;
      render();
    });
    root.querySelector("#vsc-ctx-problems")?.addEventListener("click", () => {
      attachProblemsCtx = !attachProblemsCtx;
      render();
    });
    root.querySelector("#vsc-ctx-category")?.addEventListener("click", () => {
      attachCategoryCtx = !attachCategoryCtx;
      render();
    });
    root.querySelector("#vsc-strix-optin")?.addEventListener("change", (e) => {
      strixOptIn = (e.target as HTMLInputElement).checked;
      render();
    });
    root.querySelector("#vsc-strix-audit-optin")?.addEventListener("change", (e) => {
      strixOptIn = (e.target as HTMLInputElement).checked;
      render();
    });
    root.querySelector("#vsc-strix-sast-btn")?.addEventListener("click", () => {
      strixSastReport = runLocalStrixSastScan(files);
      render();
    });
    root.querySelector("#vsc-strix-ai-fix-btn")?.addEventListener("click", () => {
      if (!strixOptIn) return;
      strixSastReport = runLocalStrixSastScan(files);
      const inp = root.querySelector("#vs-chat-input") as HTMLTextAreaElement | null;
      if (inp) {
        inp.value = "Thực hiện rà soát bảo mật White-Box theo Strix (OWASP Top 10, XSS, Auth, CSRF, Secret, D1/Edge) và tự động vá triệt để các rủi ro phát hiện được.";
        inp.focus();
      }
    });

    const syncModelForProvider = (nextProvider: AiProviderId) => {
      const isDefaultModel =
        !modelId.trim() || Object.values(DEFAULT_AI_MODELS).includes(modelId.trim());
      if (isDefaultModel) {
        modelId = DEFAULT_AI_MODELS[nextProvider];
        const modalModelInput = root.querySelector("#vs-set-model") as HTMLInputElement | null;
        if (modalModelInput) modalModelInput.value = modelId;
      }
    };

    root.querySelector("#vs-modal-provider")?.addEventListener("change", (e) => {
      const next = (e.target as HTMLSelectElement).value as AiProviderId;
      selectedProvider = next;
      syncModelForProvider(next);
    });

    root.querySelector("#vs-provider-select")?.addEventListener("change", async (e) => {
      selectedProvider = (e.target as HTMLSelectElement).value as AiProviderId;
      syncModelForProvider(selectedProvider);
      await refreshKeyStatus();
      render();
    });

    root.querySelectorAll("[data-quick-prompt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const promptText = (btn as HTMLElement).dataset.quickPrompt ?? "";
        const inp = root.querySelector("#vs-chat-input") as HTMLTextAreaElement | null;
        if (inp) {
          inp.value = promptText;
          inp.focus();
        }
      });
    });

    root.querySelector("#vsc-ai-autofix-btn")?.addEventListener("click", () => {
      const inp = root.querySelector("#vs-chat-input") as HTMLTextAreaElement | null;
      if (inp) {
        inp.value = "Kiểm tra và tự động bổ sung các thẻ SEO, PageSpeed 95-100 và trang pháp lý Việt Nam còn thiếu để đạt 100/100.";
        inp.focus();
      }
    });

    root.querySelectorAll("[data-copy-code]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = (btn as HTMLElement).dataset.copyCode ?? "";
        void navigator.clipboard?.writeText(text);
        btn.textContent = "Copied";
        setTimeout(() => {
          btn.textContent = "Copy";
        }, 1200);
      });
    });

    root.querySelectorAll("[data-diff-msg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const msgIdx = Number((btn as HTMLElement).dataset.diffMsg);
        const fileIdx = Number((btn as HTMLElement).dataset.diffFile);
        const proposed = chatEntries[msgIdx]?.proposedFiles?.[fileIdx];
        if (!proposed) return;
        const orig = files.find((f) => f.path === proposed.path)?.content ?? "";
        openDiffTab(proposed.path, orig, proposed.content);
      });
    });

    root.querySelector("#vsc-clear-console-btn")?.addEventListener("click", () => {
      consoleLogs = [];
      render();
    });

    root.querySelector("#vsc-ai-fix-console-btn")?.addEventListener("click", () => {
      const errs = consoleLogs.filter((c) => c.level === "error").slice(-5);
      const summary = errs.map((e) => e.text).join("\n") || consoleLogs.slice(-3).map((e) => e.text).join("\n");
      const inp = root.querySelector("#vs-chat-input") as HTMLTextAreaElement | null;
      if (inp) {
        inp.value = `Hãy sửa lỗi Console sau trong preview:\n${summary}`;
        inp.focus();
      }
    });

    root.querySelectorAll("[data-restore-cp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cpId = (btn as HTMLElement).dataset.restoreCp ?? "";
        if (cpId) restoreCheckpoint(cpId);
      });
    });

    root.querySelector("#vsc-new-chat-btn")?.addEventListener("click", () => {
      chatEntries = [];
      render();
    });

    root.querySelector("#vsc-stop-ai-btn")?.addEventListener("click", () => {
      activeAbortController?.abort();
      activeAbortController = null;
      isStreaming = false;
      render();
    });

    root.querySelectorAll("[data-apply-msg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const msgIdx = Number((btn as HTMLElement).dataset.applyMsg);
        const fileIdx = Number((btn as HTMLElement).dataset.applyFile);
        const proposed = chatEntries[msgIdx]?.proposedFiles?.[fileIdx];
        if (proposed) {
          createCheckpoint(`Apply ${proposed.path}`);
          files = upsertWorkspaceFile(files, proposed.path, proposed.content);
          saveWorkspaceDraft(files);
          void fsAdapter.saveAllFiles(files);
          openTab(proposed.path);
        }
      });
    });

    root.querySelectorAll("[data-apply-all]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const msgIdx = Number((btn as HTMLElement).dataset.applyAll);
        const list = chatEntries[msgIdx]?.proposedFiles ?? [];
        if (list.length > 0) createCheckpoint(`Apply All (${list.length} files)`);
        for (const pf of list) {
          files = upsertWorkspaceFile(files, pf.path, pf.content);
        }
        saveWorkspaceDraft(files);
        void fsAdapter.saveAllFiles(files);
        render();
      });
    });

    const chatInput = root.querySelector("#vs-chat-input") as HTMLTextAreaElement | null;
    chatInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        (root.querySelector("#vs-chat-form") as HTMLFormElement | null)?.requestSubmit();
      }
    });

    root.querySelector("#vs-chat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = root.querySelector("#vs-chat-input") as HTMLTextAreaElement | null;
      const prompt = input?.value.trim() ?? "";
      if (!prompt) return;

      const runStrixForTurn = strixOptIn || isSecurityScanIntent(prompt);
      const { key } = await keyStore.getKey(selectedProvider);

      // Standalone 0-token Security Scan fallback when no BYOK API key is configured!
      if (!key && selectedProvider !== "custom") {
        if (runStrixForTurn) {
          if (input) input.value = "";
          strixSastReport = runLocalStrixSastScan(files);
          const mdReport = formatStrixSastMarkdownReport(
            strixSastReport,
            files.length,
            customWorkspaceLabel ?? activeTemplateId,
          );
          chatEntries = [
            ...chatEntries,
            { role: "user", text: prompt },
            {
              role: "ai",
              text: `${mdReport}\n\n> *Gợi ý:* Gắn thêm khóa AI (BYOK) trong **Settings** nếu bạn muốn AI phân tích luồng dữ liệu White-Box sâu hơn và tự động viết bản vá.`,
            },
          ];
          activityView = "audit";
          sidebarOpen = true;
          render();
          return;
        }
        openTab(SETTINGS_TAB_ID);
        return;
      }

      if (input) input.value = "";
      isStreaming = true;
      activeAbortController = new AbortController();
      chatEntries = [...chatEntries, { role: "user", text: prompt }, { role: "ai", text: "" }];
      render();

      try {
        const activeFile = files.find((f) => f.path === activeTab) ?? null;
        const diags: IdeDiagnosticItem[] = monacoDiagnostics.map((d) => ({
          file: d.path,
          line: d.line,
          severity: d.severity,
          message: d.message,
        }));
        const baseSystemPrompt =
          aiTab === "spec" || runStrixForTurn
            ? buildIdeSystemPrompt({
                mode: aiTab === "spec" ? "spec" : "vibe",
                persona,
                workspaceName: customWorkspaceLabel ?? "Vibecode Workspace",
                fileList: files.map((f) => f.path),
                activeFile: attachActiveCtx ? activeFile : null,
                diagnostics: attachProblemsCtx ? diags : undefined,
              })
            : buildVibeSystemPrompt({
                siteCategory: attachCategoryCtx ? siteCategory : "showcase",
                targetMode: "static-sdk",
                locale: "vi",
                persona,
              });
        if (runStrixForTurn) {
          strixSastReport = runLocalStrixSastScan(files);
        }
        const workspaceSecCtx = runStrixForTurn
          ? `\n\nSNAPSHOT MÃ NGUỒN DỰ ÁN ĐỂ RÀ SOÁT BẢO MẬT:\n${buildWorkspaceSecurityContext(files, strixSastReport)}`
          : "";
        const systemPrompt = runStrixForTurn
          ? `${baseSystemPrompt}\n\n${buildStrixSecurityPromptAddon(strixSastReport)}${workspaceSecCtx}`
          : baseSystemPrompt;

        let cutOff = false;
        const response = await streamAiGeneration({
          onFinish: (reason) => {
            cutOff = reason === "length";
          },
          provider: selectedProvider,
          apiKey: key ?? undefined,
          model: modelId,
          customBaseUrl,
          systemPrompt,
          userPrompt: prompt,
          signal: activeAbortController.signal,
          onToken: (chunk) => {
            const last = chatEntries[chatEntries.length - 1];
            if (last && last.role === "ai") last.text += chunk;
            if (streamRafId === null) {
              streamRafId = requestAnimationFrame(() => {
                streamRafId = null;
                const currentLast = chatEntries[chatEntries.length - 1];
                const log = root.querySelector("#vs-chat-log") as HTMLElement | null;
                const bubble = log?.querySelector(".vsc-ai-msg.ai:last-of-type .vsc-ai-narrative") as HTMLElement | null;
                if (bubble && log) {
                  bubble.textContent = currentLast?.text ?? "";
                  log.scrollTop = log.scrollHeight;
                }
              });
            }
          },
        });
        cancelStreamRaf();
        const parsed = parseVibeFilesFromResponse(response);
        const last = chatEntries[chatEntries.length - 1];
        if (last && last.role === "ai" && cutOff) {
          last.text += "\n\n[Câu trả lời bị cắt vì quá dài. Tệp chưa viết xong sẽ không được áp dụng.]";
        }
        if (last && last.role === "ai" && parsed.length > 0) {
          createCheckpoint(`AI cập nhật (${parsed.length} tệp)`);
          const appliedStats: AppliedFileStat[] = [];
          for (const pf of parsed) {
            const before = files.find((f) => f.path === pf.path)?.content ?? "";
            const { added, removed } = computeLineDelta(before, pf.content);
            files = upsertWorkspaceFile(files, pf.path, pf.content);
            appliedStats.push({
              path: pf.path,
              added,
              removed,
              before,
              after: pf.content,
            });
          }
          last.appliedFiles = appliedStats;
          lastPreviewSignature = 0;
          dirtyVisualSrcdoc = true;
          saveWorkspaceDraft(files);
          void fsAdapter.saveAllFiles(files);
        }
        isStreaming = false;
        activeAbortController = null;
        render();
      } catch (err) {
        cancelStreamRaf();
        isStreaming = false;
        activeAbortController = null;
        const last = chatEntries[chatEntries.length - 1];
        if (last && last.role === "ai") {
          last.text =
            err instanceof DOMException && err.name === "AbortError"
              ? `${last.text}\n[Đã dừng tạo]`
              : `[Lỗi AI]: ${err instanceof Error ? err.message : String(err)}`;
        }
        render();
      }
    });

    root.querySelector(".vsc-overlay")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) {
        paletteMode = null;
        render();
      }
    });

    const paletteInput = root.querySelector("#vsc-palette-input") as HTMLInputElement | null;
    paletteInput?.addEventListener("input", (e) => {
      const rawVal = (e.target as HTMLInputElement).value;
      if (paletteMode === "files" && rawVal.startsWith(">")) {
        paletteMode = "commands";
        paletteQuery = rawVal.slice(1);
      } else {
        paletteQuery = rawVal;
      }
      paletteIndex = 0;
      render();
      const inp = root.querySelector("#vsc-palette-input") as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(paletteQuery.length, paletteQuery.length);
      }
    });
    paletteInput?.addEventListener("keydown", (e) => {
      const items = Array.from(root.querySelectorAll(".vsc-palette-item")) as HTMLElement[];
      if (items.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        paletteIndex = (paletteIndex + 1) % items.length;
        items.forEach((el, idx) => el.classList.toggle("active", idx === paletteIndex));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        paletteIndex = (paletteIndex - 1 + items.length) % items.length;
        items.forEach((el, idx) => el.classList.toggle("active", idx === paletteIndex));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const target = items[paletteIndex] ?? items[0];
        target?.click();
      }
    });
    root.querySelectorAll("[data-palette-file]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fp = (btn as HTMLElement).dataset.paletteFile ?? "";
        paletteMode = null;
        if (fp) openTab(fp);
      });
    });
    root.querySelectorAll("[data-palette-cmd]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = (btn as HTMLElement).dataset.paletteCmd ?? "";
        paletteMode = null;
        void handleAction(act);
      });
    });

    const shellEl = root.querySelector(".vsc-web-shell") as HTMLElement | null;
    shellEl?.addEventListener("dragover", (e) => {
      e.preventDefault();
      shellEl.style.outline = "2px dashed var(--vsc-accent)";
      shellEl.style.outlineOffset = "-4px";
    });
    shellEl?.addEventListener("dragleave", (e) => {
      if (e.relatedTarget && shellEl.contains(e.relatedTarget as Node)) return;
      shellEl.style.outline = "";
      shellEl.style.outlineOffset = "";
    });
    shellEl?.addEventListener("drop", async (e) => {
      e.preventDefault();
      shellEl.style.outline = "";
      shellEl.style.outlineOffset = "";
      if (!e.dataTransfer) return;
      const dropped = await readDroppedDataTransfer(e.dataTransfer);
      if (dropped.files.length === 0) return;
      createCheckpoint(`Trước khi nạp ${dropped.folderName ?? "thư mục kéo-thả"}`);
      customWorkspaceLabel = dropped.folderName ?? "local-folder";
      files = dropped.files;
      baselineFiles = new Map(files.map((f) => [f.path, f.content]));
      openTabs = [files[0].path];
      activeTab = files[0].path;
      const hasRootHtml = files.some((f) => f.path === "index.html" || f.path.endsWith("/index.html"));
      if (!hasRootHtml) {
        layoutMode = "code";
      }
      strixSastReport = runLocalStrixSastScan(files);
      activityView = "audit";
      sidebarOpen = true;
      saveWorkspaceDraft(files);
      render();
    });

    root.querySelector("#vs-sso-login-btn")?.addEventListener("click", async () => {
      await sso.startLogin();
      showSignInModal = false;
      await loadAuthConfigTtl();
    await loadUserSites();
      render();
    });
    root.querySelector("#vs-dev-mock-btn")?.addEventListener("click", async () => {
      await sso.devMockLogin();
      showSignInModal = false;
      await loadAuthConfigTtl();
    await loadUserSites();
      render();
    });
    root.querySelector("#vs-logout-btn")?.addEventListener("click", () => {
      sso.logout();
      publishedSites = [];
      render();
    });
  };

  const onDocumentClick = (e: MouseEvent) => {
    if (!openMenu) return;
    const target = e.target as HTMLElement | null;
    if (!target?.closest(".vsc-menu-wrap")) {
      openMenu = null;
      render();
    }
  };
  document.addEventListener("click", onDocumentClick);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "F1" || ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "p")) {
      e.preventDefault();
      paletteMode = "commands";
      paletteQuery = "";
      paletteIndex = 0;
      render();
      (root.querySelector("#vsc-palette-input") as HTMLInputElement | null)?.focus();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
      e.preventDefault();
      paletteMode = "files";
      paletteQuery = "";
      paletteIndex = 0;
      render();
      (root.querySelector("#vsc-palette-input") as HTMLInputElement | null)?.focus();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      sidebarOpen = !sidebarOpen;
      render();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
      e.preventDefault();
      bottomPanelOpen = !bottomPanelOpen;
      render();
    } else if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === "i") {
      e.preventDefault();
      aiPaneOpen = !aiPaneOpen;
      render();
    } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
      e.preventDefault();
      openTab(SETTINGS_TAB_ID);
    } else if (e.key === "Escape" && (paletteMode || openMenu || showSignInModal)) {
      paletteMode = null;
      openMenu = null;
      showSignInModal = false;
      render();
    }
  };
  window.addEventListener("keydown", onKeyDown);

  void (async () => {
    files = await fsAdapter.loadInitialFiles(STARTER_TEMPLATES[0].files);
    baselineFiles = new Map(files.map((f) => [f.path, f.content]));
    openTabs = [files[0]?.path ?? "index.html"];
    activeTab = openTabs[0];
    await refreshKeyStatus();
    const restored = await sso.restoreSession();
    // Non-blocking startup on localhost/127.0.0.1: auto-initialize local dev session silently
    if (!restored && sso.isLocalDevAllowed()) {
      try {
        await sso.devMockLogin();
      } catch {
        // Stay non-blocking even if dev-mock endpoint is unavailable.
      }
    }
    await loadAuthConfigTtl();
    await loadUserSites();

    if (!editorFactory && options.editorFactoryLoader) {
      try {
        editorFactory = await options.editorFactoryLoader();
      } catch (err) {
        outputLog += `[Monaco] Fallback to plain editor (${err instanceof Error ? err.message : String(err)}).\n`;
      }
    }
    if (editorFactory?.onDiagnosticsChange) {
      disposeDiagnosticsListener = editorFactory.onDiagnosticsChange((diags) => {
        monacoDiagnostics = diags;
        const probBtn = root.querySelector("#vsc-status-problems");
        if (probBtn) {
          const auditErrors = auditWorkspaceCompliance(files, siteCategory).errors.length;
          const eCnt = diags.filter((d) => d.severity === "error").length;
          const wCnt = diags.filter((d) => d.severity === "warning").length + auditErrors;
          probBtn.innerHTML = `${renderIcon("xCircle", 12)}<span>${eCnt}</span>${renderIcon("alertTriangle", 12)}<span>${wCnt}</span>`;
        }
      });
    }
    render();
  })();

  return {
    destroy() {
      document.removeEventListener("click", onDocumentClick);
      window.removeEventListener("keydown", onKeyDown);
      if (previewTimer) clearTimeout(previewTimer);
      cancelStreamRaf();
      disposeDiagnosticsListener?.();
      codeEditor?.dispose();
      diffEditor?.dispose();
      preview?.destroy();
      styleEl.remove();
      root.innerHTML = "";
    },
  };
}

export { removeWorkspaceFile };
