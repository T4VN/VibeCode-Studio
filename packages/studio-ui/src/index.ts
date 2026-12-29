export type { AiProviderId, T4vnUserSession, VirtualFile } from "./types.ts";

export { renderFileTypeBadge } from "./ui/icons.ts";
export { ENGLISH_TEXTS, setUiLanguageSource, tr, uiLanguage } from "@vibecode/deployers";
export { escapeHtml, renderRichChatMarkdown, stripVibeFileBlocks } from "./ui/markdown.ts";

export {
  CURATED_VSCODE_EXTENSIONS,
  buildIdeSystemPrompt,
  buildSpecRules,
  SPEC_RULES,
  fdeRule,
  teachRule,
  detectProjectTasks,
  generateVscodeDebugAndTasks,
} from "./ide/ide-agent.ts";
export type {
  CuratedExtensionItem,
  IdeDiagnosticItem,
  IdePersona,
  ProjectTask,
  SpecKind,
  VscodeDebugBlueprint,
} from "./ide/ide-agent.ts";

export * from "./rules/strix-security.ts";
export * from "./rules/site-rules.ts";
export {
  AiRequestError,
  DEFAULT_AI_MODELS,
  DEFAULT_CUSTOM_AI_URL,
  forgetRequestShapes,
  isLocalAiEndpoint,
  parseVibeFilesFromResponse,
  streamAiGeneration,
  testAiProviderConnection,
} from "./ai/relay.ts";
export type { AiEffort, AiFinishReason, AiImage, AiUsage, StreamAiRequest } from "./ai/relay.ts";
export { callAiWithTools, isToolCallingUnsupportedError } from "./ai/tool-relay.ts";
export type { AiToolCall, AiToolDefinition, AiToolMessage, ToolAiRequest, ToolAiResponse } from "./ai/tool-relay.ts";
