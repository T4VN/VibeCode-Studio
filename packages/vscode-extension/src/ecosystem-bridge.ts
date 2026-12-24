import * as vscode from "vscode";
import {
  CURATED_VSCODE_EXTENSIONS,
  type CuratedExtensionItem,
} from "@vibecode/studio-ui";

export interface EcosystemExtensionStatus {
  readonly id: string;
  readonly label: string;
  readonly pack: CuratedExtensionItem["pack"] | "core";
  readonly role: string;
  readonly installed: boolean;
  readonly isActive: boolean;
  readonly delegateCommand?: string;
}

export interface VscodeGitContext {
  readonly isRepo: boolean;
  readonly branch: string;
  readonly changedPaths: string[];
  readonly summary: string;
}

export function inspectInstalledEcosystem(): EcosystemExtensionStatus[] {
  const gitExt = vscode.extensions.getExtension("vscode.git");
  const statuses: EcosystemExtensionStatus[] = [
    {
      id: "vscode.git",
      label: "VS Code Built-in Git",
      pack: "core",
      role: "Branch, working tree changes & diff context",
      installed: Boolean(gitExt),
      isActive: Boolean(gitExt?.isActive),
    },
  ];

  for (const ext of CURATED_VSCODE_EXTENSIONS) {
    const found = vscode.extensions.getExtension(ext.id);
    statuses.push({
      id: ext.id,
      label: ext.label,
      pack: ext.pack,
      role: ext.role,
      installed: Boolean(found),
      isActive: Boolean(found?.isActive),
      delegateCommand: ext.delegateCommand,
    });
  }

  return statuses;
}

interface GitApiRepo {
  state?: {
    HEAD?: { name?: string };
    workingTreeChanges?: Array<{ uri?: vscode.Uri }>;
    indexChanges?: Array<{ uri?: vscode.Uri }>;
  };
}

export function readVscodeGitContext(): VscodeGitContext {
  try {
    const gitExt = vscode.extensions.getExtension("vscode.git");
    const api = gitExt?.exports?.getAPI?.(1) as { repositories?: GitApiRepo[] } | undefined;
    const repo = api?.repositories?.[0];
    if (!repo) {
      return {
        isRepo: false,
        branch: "",
        changedPaths: [],
        summary: "No active Git repository detected.",
      };
    }

    const branch = repo.state?.HEAD?.name || "HEAD";
    const uris = [
      ...(repo.state?.workingTreeChanges ?? []),
      ...(repo.state?.indexChanges ?? []),
    ]
      .map((c) => (c.uri ? vscode.workspace.asRelativePath(c.uri, false) : ""))
      .filter(Boolean);
    const changedPaths = Array.from(new Set(uris));

    const summary =
      changedPaths.length > 0
        ? `Branch ${branch}, ${changedPaths.length} uncommitted file(s): ${changedPaths.slice(0, 12).join(", ")}`
        : `Branch ${branch}, working tree clean.`;

    return { isRepo: true, branch, changedPaths, summary };
  } catch {
    return {
      isRepo: false,
      branch: "",
      changedPaths: [],
      summary: "Git API unavailable.",
    };
  }
}

export async function triggerLivePreviewOrFallback(
  runInTerminal: (name: string, command: string) => void,
): Promise<{ mode: "live-server" | "cf-dev"; message: string }> {
  const liveServer = vscode.extensions.getExtension("ritwickdey.LiveServer");
  if (liveServer) {
    await vscode.commands.executeCommand("extension.liveServer.goOnline");
    return {
      mode: "live-server",
      message: "Started Live Preview via installed ritwickdey.LiveServer.",
    };
  }

  runInTerminal("Vibecode Preview (cf dev)", "cf dev");
  return {
    mode: "cf-dev",
    message: "Live Server not installed - started `cf dev` in Integrated Terminal.",
  };
}

export async function installExtensionOrPack(
  packOrExtId: CuratedExtensionItem["pack"] | "all" | string,
): Promise<string[]> {
  const targets =
    packOrExtId === "all"
      ? CURATED_VSCODE_EXTENSIONS.map((e) => e.id)
      : packOrExtId === "debug-git" ||
          packOrExtId === "deploy-cloud" ||
          packOrExtId === "teach-lang"
        ? CURATED_VSCODE_EXTENSIONS.filter((e) => e.pack === packOrExtId).map((e) => e.id)
        : [packOrExtId];

  const missing = targets.filter((id) => !vscode.extensions.getExtension(id));
  for (const id of missing) {
    await vscode.commands.executeCommand("workbench.extensions.installExtension", id);
  }
  return missing;
}
