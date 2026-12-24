export type {
  AiKeyStorageMode,
  AiProviderId,
  DesktopBridge,
  SiteCategory,
  StudioEdition,
  StudioMountOptions,
  T4vnUserSession,
  VirtualFile,
  WebCodeEditorHandle,
  WebDiffEditorHandle,
  WebEditorDiagnostic,
  WebEditorFactory,
} from "./types.ts";

export { createStudioApp } from "./ui/app-shell.ts";
export { ICON_NAMES, renderFileTypeBadge, renderIcon } from "./ui/icons.ts";
export type { IconName } from "./ui/icons.ts";
export { escapeHtml, renderRichChatMarkdown, stripVibeFileBlocks } from "./ui/markdown.ts";

export {
  CURATED_VSCODE_EXTENSIONS,
  buildIdeSystemPrompt,
  buildNestedFileTree,
  detectLanguageFromPath,
  detectProjectTasks,
  generateVscodeDebugAndTasks,
} from "./ide/ide-agent.ts";
export type {
  CuratedExtensionItem,
  IdeDiagnosticItem,
  IdePersona,
  ProjectTask,
  TreeNode,
  VscodeDebugBlueprint,
} from "./ide/ide-agent.ts";

export * from "./rules/cf-vicode-rules.ts";
export * from "./rules/strix-security.ts";
export {
  AiRequestError,
  ByokKeyStore,
  DEFAULT_AI_MODELS,
  DEFAULT_CUSTOM_AI_URL,
  parseVibeFilesFromResponse,
  streamAiGeneration,
  testAiProviderConnection,
} from "./ai/relay.ts";
export type { AiFinishReason, StreamAiRequest } from "./ai/relay.ts";
export {
  WorkspaceFsAdapter,
  clearWorkspaceDraft,
  createZipArchive,
  extractZipArchive,
  loadWorkspaceDraft,
  readDroppedDataTransfer,
  saveWorkspaceDraft,
} from "./fs/adapter.ts";
export type { ProjectCheckpoint } from "./fs/adapter.ts";
export * from "./auth/t4vn-sso.ts";
export {
  PREVIEW_NAV_SCRIPT,
  PREVIEW_NAV_SCRIPT_CSP_HASH,
  buildSandboxedPreviewHtml,
  mountPreviewIframe,
} from "./preview/sandbox.ts";
export type { MountedPreview } from "./preview/sandbox.ts";
