import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import type { IdeDiagnosticItem } from "@vibecode/studio-ui";

function mapSeverity(sev: vscode.DiagnosticSeverity): string {
  switch (sev) {
    case vscode.DiagnosticSeverity.Error:
      return "Error";
    case vscode.DiagnosticSeverity.Warning:
      return "Warning";
    case vscode.DiagnosticSeverity.Information:
      return "Info";
    case vscode.DiagnosticSeverity.Hint:
      return "Hint";
    default:
      return "Diagnostic";
  }
}

export function collectWorkspaceDiagnostics(maxItems = 25): IdeDiagnosticItem[] {
  const items: IdeDiagnosticItem[] = [];
  for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
    const rel = vscode.workspace.asRelativePath(uri, false);
    for (const d of diagnostics) {
      if (d.severity > vscode.DiagnosticSeverity.Warning) {
        continue;
      }
      items.push({
        file: rel,
        line: d.range.start.line + 1,
        severity: mapSeverity(d.severity),
        message: d.message,
      });
      if (items.length >= maxItems) {
        return items;
      }
    }
  }
  return items;
}

export class VibecodeCodeActionProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    if (!context.diagnostics || context.diagnostics.length === 0) {
      return [];
    }

    const fixAction = new vscode.CodeAction(
      tr("Vibecode: Nhờ AI sửa lỗi này"),
      vscode.CodeActionKind.QuickFix,
    );
    fixAction.diagnostics = [...context.diagnostics];
    fixAction.isPreferred = false;
    fixAction.command = {
      command: "vibecode.fixDiagnostics",
      title: tr("Nhờ AI sửa lỗi"),
      arguments: [document.uri, context.diagnostics],
    };
    return [fixAction];
  }
}
