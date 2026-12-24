import * as vscode from "vscode";
import { buildCfVicodeProjectBundle } from "@vibecode/deployers";
import {
  generateVscodeDebugAndTasks,
  type VirtualFile,
} from "@vibecode/studio-ui";
import { applyGeneratedFilesToWorkspace } from "./diff-apply.ts";

const terminals = new Map<string, vscode.Terminal>();

export function runInVibecodeTerminal(name: string, command: string): void {
  let term = terminals.get(name);
  if (!term || term.exitStatus !== undefined) {
    term = vscode.window.createTerminal({ name });
    terminals.set(name, term);
  }
  term.show(true);
  term.sendText(command, true);
}

export async function collectWorkspaceFileInventory(
  maxFiles = 80,
): Promise<VirtualFile[]> {
  const uris = await vscode.workspace.findFiles(
    "**/*",
    "**/{node_modules,.git,dist,build,.cloudflare,.wrangler,target,bin,obj,.venv}/**",
    maxFiles,
  );

  const files: VirtualFile[] = [];
  for (const uri of uris) {
    const rel = vscode.workspace.asRelativePath(uri, false);
    let content = "";
    if (
      rel === "package.json" ||
      rel === "cloudflare.config.ts" ||
      rel === "Cargo.toml" ||
      rel === "pyproject.toml" ||
      rel.endsWith(".csproj") ||
      rel.endsWith(".sln")
    ) {
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        content = Buffer.from(bytes).toString("utf8");
      } catch {
        content = "";
      }
    }
    files.push({ path: rel, content });
  }
  return files;
}

export async function autoConfigureVscodeDebug(
  startImmediately = false,
): Promise<{ detectedStack: string; requiredExtensionId: string }> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error("Open a workspace folder before configuring debug.");
  }

  const files = await collectWorkspaceFileInventory();
  const blueprint = generateVscodeDebugAndTasks(files);

  await applyGeneratedFilesToWorkspace([
    {
      path: ".vscode/launch.json",
      content: `${JSON.stringify(blueprint.launchJson, null, 2)}\n`,
    },
    {
      path: ".vscode/tasks.json",
      content: `${JSON.stringify(blueprint.tasksJson, null, 2)}\n`,
    },
  ]);

  if (
    blueprint.requiredExtensionId &&
    !vscode.extensions.getExtension(blueprint.requiredExtensionId)
  ) {
    const choice = await vscode.window.showInformationMessage(
      `Vibecode configured ${blueprint.detectedStack}. Install recommended debugger "${blueprint.requiredExtensionId}"?`,
      "Install Extension",
      "Later",
    );
    if (choice === "Install Extension") {
      await vscode.commands.executeCommand(
        "workbench.extensions.installExtension",
        blueprint.requiredExtensionId,
      );
    }
  }

  if (startImmediately) {
    const configs = Array.isArray(blueprint.launchJson.configurations)
      ? (blueprint.launchJson.configurations as vscode.DebugConfiguration[])
      : [];
    if (configs.length > 0) {
      await vscode.debug.startDebugging(folder, configs[0]);
    }
  }

  return {
    detectedStack: blueprint.detectedStack,
    requiredExtensionId: blueprint.requiredExtensionId,
  };
}

export async function scaffoldCfVicodeStarter(): Promise<number> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error("Open a workspace folder first.");
  }

  const starterFiles = buildCfVicodeProjectBundle(folder.name, [
    {
      path: "index.html",
      content: `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${folder.name} - CF-ViCode Cloudflare Starter</title>
  <meta name="description" content="Website chuẩn SEO PageSpeed 95-100 điểm và tuân thủ pháp lý Việt Nam trên Cloudflare Free Tier." />
</head>
<body style="font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;">
  <main>
    <h1>${folder.name}</h1>
    <p>Khởi tạo với CF-ViCode &amp; Vibecode AI (t4vn.vibecode-ai).</p>
  </main>
</body>
</html>
`,
    },
  ]);

  return applyGeneratedFilesToWorkspace(starterFiles);
}
