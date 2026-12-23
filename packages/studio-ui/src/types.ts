export type StudioEdition = "web" | "desktop";

export interface DesktopBridge {
  readWorkspaceFiles(): Promise<Array<{ path: string; content: string }>>;
  writeWorkspaceFile(path: string, content: string): Promise<void>;
  deleteWorkspaceFile(path: string): Promise<void>;
  pickWorkspaceFolder?(): Promise<string | null>;
  setWorkspaceFolder?(path: string): Promise<string | null>;
  getWorkspaceRootName?(): Promise<string>;
  createDirectory?(path: string): Promise<void>;
  renamePath?(from: string, to: string): Promise<void>;
  vaultGet(provider: string): Promise<string | null>;
  vaultSet(provider: string, apiKey: string): Promise<void>;
  vaultDelete(provider: string): Promise<void>;
  startOidcLogin(authorizeUrl: string): Promise<{ code: string; state: string }>;
  runCfCommand(args: string[]): Promise<{ code: number; stdout: string; stderr: string }>;
  runTerminalCommand?(
    command: string,
    cwd?: string,
  ): Promise<{ code: number; stdout: string; stderr: string; cwd?: string }>;
  gitStatus?(): Promise<{
    isRepo: boolean;
    branch: string;
    changes: Array<{ status: string; path: string }>;
  }>;
  gitHeadFile?(path: string): Promise<string | null>;
}

export interface VirtualFile {
  path: string;
  content: string;
  contentType?: string;
}

export interface WebEditorDiagnostic {
  path: string;
  line: number;
  column: number;
  severity: "error" | "warning" | "info";
  message: string;
  source?: string;
}

export interface WebCodeEditorHandle {
  getValue(): string;
  setValue(content: string): void;
  setFile(path: string, content: string, languageId: string): void;
  revealLine?(line: number, column?: number): void;
  formatDocument?(): void;
  updateOptions?(opts: {
    theme?: "dark" | "light";
    fontSize?: number;
    wordWrap?: boolean;
    minimap?: boolean;
  }): void;
  layout?(): void;
  dispose(): void;
}

export interface WebDiffEditorHandle {
  setModel(
    originalPath: string,
    originalContent: string,
    modifiedPath: string,
    modifiedContent: string,
    languageId: string,
  ): void;
  updateOptions?(opts: { theme?: "dark" | "light"; fontSize?: number }): void;
  layout?(): void;
  dispose(): void;
}

export interface WebEditorFactory {
  syncWorkspaceFiles?(files: readonly VirtualFile[]): void;
  createCodeEditor(
    container: HTMLElement,
    opts: {
      path: string;
      content: string;
      languageId: string;
      theme?: "dark" | "light";
      fontSize?: number;
      wordWrap?: boolean;
      minimap?: boolean;
      onChange?: (newValue: string) => void;
      onCursorChange?: (line: number, column: number) => void;
      onSave?: () => void;
    },
  ): WebCodeEditorHandle;
  createDiffEditor(
    container: HTMLElement,
    opts: {
      originalPath: string;
      originalContent: string;
      modifiedPath: string;
      modifiedContent: string;
      languageId: string;
      theme?: "dark" | "light";
      fontSize?: number;
    },
  ): WebDiffEditorHandle;
  onDiagnosticsChange?(
    listener: (diagnostics: WebEditorDiagnostic[]) => void,
  ): () => void;
}

export interface StudioMountOptions {
  root: HTMLElement;
  edition: StudioEdition;
  apiBaseUrl?: string;
  accountOrigin?: string;
  clientId?: string;
  desktopBridge?: DesktopBridge;
  editorFactory?: WebEditorFactory;
  editorFactoryLoader?: () => Promise<WebEditorFactory>;
}

export type AiProviderId = "openai" | "gemini" | "claude" | "custom";

export type AiKeyStorageMode = "memory" | "local" | "vault";

export type SiteCategory = "showcase" | "ecommerce" | "ai-tool" | "game";

export interface T4vnUserSession {
  sub: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
  plan?: string;
  authMode: "cookie" | "oidc" | "dev-mock";
  expiresAt?: number;
}
