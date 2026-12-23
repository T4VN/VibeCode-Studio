/// <reference types="vite/client" />
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/language/json/json.worker?worker";
import cssWorker from "monaco-editor/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/language/html/html.worker?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker?worker";
import {
  detectLanguageFromPath,
  type VirtualFile,
  type WebCodeEditorHandle,
  type WebDiffEditorHandle,
  type WebEditorDiagnostic,
  type WebEditorFactory,
} from "@vibecode/studio-ui";

let monacoReady = false;

function ensureMonacoSetup(): void {
  if (monacoReady) return;
  monacoReady = true;

  (
    self as unknown as {
      MonacoEnvironment?: { getWorker(moduleId: string, label: string): Worker };
    }
  ).MonacoEnvironment = {
    getWorker(_moduleId: string, label: string): Worker {
      if (label === "json") return new jsonWorker();
      if (label === "css" || label === "scss" || label === "less") return new cssWorker();
      if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
      if (label === "typescript" || label === "javascript") return new tsWorker();
      return new editorWorker();
    },
  };

  monaco.editor.defineTheme("vibecode-dark-modern", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#1b1e26",
      "editor.lineHighlightBackground": "#222631",
      "editorGutter.background": "#1b1e26",
      "editor.selectionBackground": "#264f78",
      "editorWidget.background": "#161920",
      "editorLineNumber.foreground": "#6e7681",
      "editorLineNumber.activeForeground": "#e6edf3",
    },
  });

  monaco.editor.defineTheme("vibecode-light-modern", {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#ffffff",
      "editor.lineHighlightBackground": "#f1f5f9",
      "editorGutter.background": "#ffffff",
      "editorWidget.background": "#f8fafc",
    },
  });
}

function toThemeName(theme?: "dark" | "light"): string {
  return theme === "light" ? "vibecode-light-modern" : "vibecode-dark-modern";
}

function toModelUri(filePath: string): monaco.Uri {
  const clean = filePath.replace(/^\/+/, "");
  return monaco.Uri.parse(`file:///${clean}`);
}

function mapMarkerSeverity(sev: monaco.MarkerSeverity): WebEditorDiagnostic["severity"] {
  if (sev === monaco.MarkerSeverity.Error) return "error";
  if (sev === monaco.MarkerSeverity.Warning) return "warning";
  return "info";
}

export function createMonacoWebEditorFactory(): WebEditorFactory {
  ensureMonacoSetup();

  const models = new Map<string, monaco.editor.ITextModel>();
  let suppressSync = false;

  function getOrCreateModel(
    filePath: string,
    content: string,
    languageId: string,
  ): monaco.editor.ITextModel {
    const clean = filePath.replace(/^\/+/, "");
    let model = models.get(clean);
    if (!model || model.isDisposed()) {
      model = monaco.editor.createModel(content, languageId, toModelUri(clean));
      models.set(clean, model);
    } else {
      if (model.getLanguageId() !== languageId) {
        monaco.editor.setModelLanguage(model, languageId);
      }
      if (model.getValue() !== content) {
        suppressSync = true;
        model.setValue(content);
        suppressSync = false;
      }
    }
    return model;
  }

  return {
    syncWorkspaceFiles(files: readonly VirtualFile[]) {
      const activePaths = new Set<string>();
      for (const file of files) {
        const clean = file.path.replace(/^\/+/, "");
        activePaths.add(clean);
        getOrCreateModel(clean, file.content, detectLanguageFromPath(clean));
      }
      for (const [path, model] of models.entries()) {
        if (!activePaths.has(path)) {
          if (!model.isDisposed()) {
            model.dispose();
          }
          models.delete(path);
        }
      }
    },

    createCodeEditor(container, opts): WebCodeEditorHandle {
      const model = getOrCreateModel(opts.path, opts.content, opts.languageId);
      const editor = monaco.editor.create(container, {
        model,
        theme: toThemeName(opts.theme),
        automaticLayout: true,
        bracketPairColorization: { enabled: true },
        minimap: { enabled: opts.minimap ?? true },
        wordWrap: opts.wordWrap ? "on" : "off",
        fontSize: opts.fontSize ?? 13,
        fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, ui-monospace, monospace",
        fontLigatures: true,
        tabSize: 2,
        insertSpaces: true,
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: "smooth",
        padding: { top: 12, bottom: 12 },
      });

      const changeSub = editor.onDidChangeModelContent(() => {
        if (suppressSync) return;
        opts.onChange?.(editor.getValue());
      });

      const cursorSub = editor.onDidChangeCursorPosition((e) => {
        opts.onCursorChange?.(e.position.lineNumber, e.position.column);
      });

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        opts.onSave?.();
      });

      return {
        getValue() {
          return editor.getValue();
        },
        setValue(content: string) {
          if (editor.getValue() !== content) {
            suppressSync = true;
            editor.setValue(content);
            suppressSync = false;
          }
        },
        setFile(path: string, content: string, languageId: string) {
          const nextModel = getOrCreateModel(path, content, languageId);
          if (editor.getModel() !== nextModel) {
            suppressSync = true;
            editor.setModel(nextModel);
            suppressSync = false;
          }
        },
        revealLine(line: number, column = 1) {
          editor.revealLineInCenter(line);
          editor.setPosition({ lineNumber: line, column });
          editor.focus();
        },
        formatDocument() {
          void editor.getAction("editor.action.formatDocument")?.run();
        },
        updateOptions(nextOpts) {
          if (nextOpts.theme) {
            monaco.editor.setTheme(toThemeName(nextOpts.theme));
          }
          editor.updateOptions({
            ...(nextOpts.fontSize !== undefined ? { fontSize: nextOpts.fontSize } : {}),
            ...(nextOpts.wordWrap !== undefined
              ? { wordWrap: nextOpts.wordWrap ? "on" : "off" }
              : {}),
            ...(nextOpts.minimap !== undefined ? { minimap: { enabled: nextOpts.minimap } } : {}),
          });
        },
        layout() {
          editor.layout();
        },
        dispose() {
          changeSub.dispose();
          cursorSub.dispose();
          editor.dispose();
        },
      };
    },

    createDiffEditor(container, opts): WebDiffEditorHandle {
      monaco.editor.setTheme(toThemeName(opts.theme));
      const diffEditor = monaco.editor.createDiffEditor(container, {
        automaticLayout: true,
        renderSideBySide: true,
        readOnly: true,
        originalEditable: false,
        fontSize: opts.fontSize ?? 13,
      });

      let origModel = monaco.editor.createModel(opts.originalContent, opts.languageId);
      let modModel = monaco.editor.createModel(opts.modifiedContent, opts.languageId);
      diffEditor.setModel({ original: origModel, modified: modModel });

      return {
        setModel(
          _originalPath: string,
          originalContent: string,
          _modifiedPath: string,
          modifiedContent: string,
          languageId: string,
        ) {
          if (
            !origModel.isDisposed() &&
            !modModel.isDisposed() &&
            origModel.getValue() === originalContent &&
            modModel.getValue() === modifiedContent &&
            origModel.getLanguageId() === languageId
          ) {
            return;
          }
          const prevOrig = origModel;
          const prevMod = modModel;
          origModel = monaco.editor.createModel(originalContent, languageId);
          modModel = monaco.editor.createModel(modifiedContent, languageId);
          diffEditor.setModel({ original: origModel, modified: modModel });
          prevOrig.dispose();
          prevMod.dispose();
        },
        updateOptions(nextOpts) {
          if (nextOpts.theme) {
            monaco.editor.setTheme(toThemeName(nextOpts.theme));
          }
          diffEditor.updateOptions({
            ...(nextOpts.fontSize !== undefined ? { fontSize: nextOpts.fontSize } : {}),
          });
        },
        layout() {
          diffEditor.layout();
        },
        dispose() {
          diffEditor.setModel(null);
          diffEditor.dispose();
          origModel.dispose();
          modModel.dispose();
        },
      };
    },

    onDiagnosticsChange(listener) {
      const sub = monaco.editor.onDidChangeMarkers(() => {
        const markers = monaco.editor.getModelMarkers({});
        const mapped: WebEditorDiagnostic[] = markers.map((m) => ({
          path: m.resource.path.replace(/^\/+/, ""),
          line: m.startLineNumber,
          column: m.startColumn,
          severity: mapMarkerSeverity(m.severity),
          message: m.message,
          source: m.source,
        }));
        listener(mapped);
      });
      return () => sub.dispose();
    },
  };
}
