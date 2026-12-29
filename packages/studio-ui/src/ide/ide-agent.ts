import type { VirtualFile } from "../types.ts";

export interface ProjectTask {
  readonly id: string;
  readonly label: string;
  readonly command: string;
  readonly source: string;
}

export type IdePersona = "dev" | "teach" | "fde";
export type SpecKind = "feature" | "bugfix" | "quick";

export interface IdeDiagnosticItem {
  readonly file: string;
  readonly line: number;
  readonly severity: string;
  readonly message: string;
}

export interface VscodeDebugBlueprint {
  readonly detectedStack: string;
  readonly requiredExtensionId: string;
  readonly launchJson: Record<string, unknown>;
  readonly tasksJson: Record<string, unknown>;
}

export interface CuratedExtensionItem {
  readonly id: string;
  readonly label: string;
  readonly pack: "debug-git" | "deploy-cloud" | "teach-lang";
  readonly role: string;
  readonly delegateCommand?: string;
}

export const CURATED_VSCODE_EXTENSIONS: readonly CuratedExtensionItem[] = [
  // Pack 1: debug-git
  {
    id: "eamodio.gitlens",
    label: "GitLens",
    pack: "debug-git",
    role: "Inline git blame, commit history, and quick repo status.",
    delegateCommand: "gitlens.showQuickRepoStatus",
  },
  {
    id: "usernamehw.errorlens",
    label: "Error Lens",
    pack: "debug-git",
    role: "Inline diagnostics highlighting errors and warnings directly in the editor.",
  },
  {
    id: "dbaeumer.vscode-eslint",
    label: "ESLint",
    pack: "debug-git",
    role: "JavaScript/TypeScript static analysis and quick fixes.",
  },
  {
    id: "esbenp.prettier-vscode",
    label: "Prettier",
    pack: "debug-git",
    role: "Consistent code formatting on save.",
  },
  // Pack 2: deploy-cloud
  {
    id: "ritwickdey.LiveServer",
    label: "Live Server",
    pack: "deploy-cloud",
    role: "Local static web preview server with live reload.",
    delegateCommand: "extension.liveServer.goOnline",
  },
  {
    id: "humao.rest-client",
    label: "REST Client",
    pack: "deploy-cloud",
    role: "Send HTTP requests and inspect API responses directly from .http files.",
  },
  {
    id: "redhat.vscode-yaml",
    label: "YAML",
    pack: "deploy-cloud",
    role: "Schema validation and autocomplete for CI/CD workflows and config YAML.",
  },
  // Pack 3: teach-lang
  {
    id: "ms-python.python",
    label: "Python",
    pack: "teach-lang",
    role: "Python interpreter, debugpy debugging, and pytest integration.",
  },
  {
    id: "detachhead.basedpyright",
    label: "BasedPyright",
    pack: "teach-lang",
    role: "Fast static type checking and IntelliSense for Python.",
  },
  {
    id: "charliermarsh.ruff",
    label: "Ruff",
    pack: "teach-lang",
    role: "Ultra-fast Python linter and formatter.",
  },
  {
    id: "rust-lang.rust-analyzer",
    label: "rust-analyzer",
    pack: "teach-lang",
    role: "Rust language server, inlay hints, and cargo diagnostics.",
  },
  {
    id: "vadimcn.vscode-lldb",
    label: "CodeLLDB",
    pack: "teach-lang",
    role: "Native debugger for Rust and C/C++ binaries.",
  },
  {
    id: "llvm-vs-code-extensions.vscode-clangd",
    label: "clangd",
    pack: "teach-lang",
    role: "C/C++ language server, diagnostics, and code navigation.",
  },
  {
    id: "muhammad-sammy.csharp",
    label: "C#",
    pack: "teach-lang",
    role: "C# / .NET language support and coreclr debugging.",
  },
];

function detectLanguageFromPath(filePath: string): string {
  const normalized = filePath.trim().toLowerCase();
  const baseName = normalized.split("/").pop() ?? normalized;
  if (baseName === "dockerfile") return "dockerfile";
  const ext = baseName.includes(".") ? baseName.split(".").pop() ?? "" : "";

  switch (ext) {
    case "ts":
    case "tsx":
    case "mts":
    case "cts":
      return "typescript";
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "javascript";
    case "rs":
      return "rust";
    case "cs":
      return "csharp";
    case "py":
      return "python";
    case "go":
      return "go";
    case "cpp":
    case "cc":
    case "cxx":
    case "hpp":
    case "h":
    case "c":
      return "cpp";
    case "java":
      return "java";
    case "json":
    case "jsonc":
      return "json";
    case "md":
    case "markdown":
      return "markdown";
    case "html":
    case "htm":
      return "html";
    case "css":
    case "scss":
      return "css";
    case "sql":
      return "sql";
    case "yaml":
    case "yml":
      return "yaml";
    case "toml":
      return "toml";
    case "sh":
    case "bash":
      return "shell";
    case "ps1":
      return "powershell";
    default:
      return "plaintext";
  }
}

export function detectProjectTasks(files: readonly VirtualFile[]): ProjectTask[] {
  const tasks: ProjectTask[] = [];
  const byPath = new Map<string, VirtualFile>();
  for (const f of files) {
    byPath.set(f.path.replace(/^\/+/, "").toLowerCase(), f);
  }

  const pkgJson = byPath.get("package.json");
  if (pkgJson) {
    try {
      const parsed = JSON.parse(pkgJson.content) as { scripts?: Record<string, string> };
      if (parsed.scripts && typeof parsed.scripts === "object") {
        for (const [name, script] of Object.entries(parsed.scripts)) {
          tasks.push({
            id: `npm:${name}`,
            label: `npm run ${name}`,
            command: `npm run ${name}`,
            source: `package.json (${script})`,
          });
        }
      }
    } catch {
      // Ignore invalid JSON.
    }
  }

  if (byPath.has("cargo.toml")) {
    tasks.push(
      { id: "cargo:check", label: "cargo check", command: "cargo check", source: "Cargo.toml" },
      { id: "cargo:test", label: "cargo test", command: "cargo test", source: "Cargo.toml" },
      { id: "cargo:build", label: "cargo build", command: "cargo build", source: "Cargo.toml" },
    );
  }

  if (Array.from(byPath.keys()).some((p) => p.endsWith(".sln") || p.endsWith(".csproj"))) {
    tasks.push(
      { id: "dotnet:build", label: "dotnet build", command: "dotnet build", source: ".NET Project" },
      { id: "dotnet:test", label: "dotnet test", command: "dotnet test", source: ".NET Project" },
    );
  }

  if (byPath.has("pyproject.toml") || Array.from(byPath.keys()).some((p) => p.endsWith(".py"))) {
    tasks.push({ id: "python:pytest", label: "pytest", command: "pytest", source: "Python" });
  }

  if (byPath.has("go.mod")) {
    tasks.push(
      { id: "go:test", label: "go test ./...", command: "go test ./...", source: "go.mod" },
      { id: "go:build", label: "go build ./...", command: "go build ./...", source: "go.mod" },
    );
  }

  if (byPath.has("cloudflare.config.ts")) {
    tasks.push(
      { id: "cf:build", label: "cf build", command: "cf build", source: "cloudflare.config.ts" },
      { id: "cf:deploy", label: "cf deploy", command: "cf deploy", source: "cloudflare.config.ts" },
    );
  }

  tasks.push({ id: "git:status", label: "git status", command: "git status", source: "Git" });
  return tasks;
}

export function generateVscodeDebugAndTasks(files: readonly VirtualFile[]): VscodeDebugBlueprint {
  const paths = files.map((f) => f.path.replace(/^\/+/, "").toLowerCase());
  const hasFile = (name: string) => paths.some((p) => p === name || p.endsWith(`/${name}`));
  const hasExt = (ext: string) => paths.some((p) => p.endsWith(ext));

  if (hasFile("cloudflare.config.ts")) {
    return {
      detectedStack: "cloudflare-workers",
      requiredExtensionId: "dbaeumer.vscode-eslint",
      launchJson: {
        version: "0.2.0",
        configurations: [
          {
            name: "CF-ViCode: Debug in Chrome (cf dev)",
            type: "pwa-chrome",
            request: "launch",
            url: "http://localhost:5173",
            webRoot: "${workspaceFolder}/src/public",
            preLaunchTask: "cf dev (background)",
          },
        ],
      },
      tasksJson: {
        version: "2.0.0",
        tasks: [
          {
            label: "cf dev (background)",
            type: "shell",
            command: "cf dev",
            isBackground: true,
            problemMatcher: {
              pattern: { regexp: "^$" },
              background: {
                activeOnStart: true,
                beginsPattern: ".*",
                endsPattern: "Local:|http://localhost",
              },
            },
          },
          {
            label: "cf build",
            type: "shell",
            command: "cf build",
            group: { kind: "build", isDefault: true },
          },
        ],
      },
    };
  }

  if (hasFile("cargo.toml")) {
    return {
      detectedStack: "rust",
      requiredExtensionId: "vadimcn.vscode-lldb",
      launchJson: {
        version: "0.2.0",
        configurations: [
          {
            name: "Rust: Debug Binary (CodeLLDB)",
            type: "lldb",
            request: "launch",
            cargo: {
              args: ["build"],
              filter: { kind: "bin" },
            },
            cwd: "${workspaceFolder}",
          },
        ],
      },
      tasksJson: {
        version: "2.0.0",
        tasks: [
          {
            label: "cargo test",
            type: "shell",
            command: "cargo test",
            group: { kind: "test", isDefault: true },
          },
        ],
      },
    };
  }

  if (hasExt(".csproj") || hasExt(".sln")) {
    const csprojFile = files.find((f) =>
      f.path.replaceAll("\\", "/").toLowerCase().endsWith(".csproj"),
    );
    const normalizedCsproj = csprojFile
      ? csprojFile.path.replaceAll("\\", "/").replace(/^\/+/, "")
      : "";
    const csprojBase = normalizedCsproj
      ? (normalizedCsproj.split("/").pop() ?? "").replace(/\.csproj$/i, "").trim()
      : "";
    const xmlAssembly = csprojFile?.content
      .match(/<AssemblyName>\s*([^<\s]+)\s*<\/AssemblyName>/i)?.[1]
      ?.trim();
    const assemblyName =
      (xmlAssembly && !xmlAssembly.includes("$(") ? xmlAssembly : csprojBase) || "app";
    const xmlTfm = csprojFile?.content
      .match(/<TargetFramework>\s*([^<;\s]+)\s*<\/TargetFramework>/i)?.[1]
      ?.trim();
    const targetFramework = xmlTfm && !xmlTfm.includes("$(") ? xmlTfm : "net10.0";
    const csprojDir = normalizedCsproj
      ? normalizedCsproj.split("/").slice(0, -1).join("/")
      : "";
    const projectRoot = csprojDir ? `\${workspaceFolder}/${csprojDir}` : "${workspaceFolder}";

    return {
      detectedStack: "dotnet",
      requiredExtensionId: "muhammad-sammy.csharp",
      launchJson: {
        version: "0.2.0",
        configurations: [
          {
            name: ".NET: Launch & Debug (coreclr)",
            type: "coreclr",
            request: "launch",
            preLaunchTask: "dotnet build",
            program: `${projectRoot}/bin/Debug/${targetFramework}/${assemblyName}.dll`,
            cwd: projectRoot,
          },
        ],
      },
      tasksJson: {
        version: "2.0.0",
        tasks: [
          {
            label: "dotnet build",
            type: "shell",
            command: "dotnet build",
            group: { kind: "build", isDefault: true },
          },
          {
            label: "dotnet test",
            type: "shell",
            command: "dotnet test",
            group: { kind: "test", isDefault: true },
          },
        ],
      },
    };
  }

  if (hasFile("pyproject.toml") || hasExt(".py")) {
    return {
      detectedStack: "python",
      requiredExtensionId: "ms-python.python",
      launchJson: {
        version: "0.2.0",
        configurations: [
          {
            name: "Python: Debug Current File",
            type: "debugpy",
            request: "launch",
            program: "${file}",
            console: "integratedTerminal",
          },
        ],
      },
      tasksJson: {
        version: "2.0.0",
        tasks: [
          {
            label: "pytest",
            type: "shell",
            command: "pytest",
            group: { kind: "test", isDefault: true },
          },
        ],
      },
    };
  }

  if (hasFile("package.json")) {
    return {
      detectedStack: "node-typescript",
      requiredExtensionId: "dbaeumer.vscode-eslint",
      launchJson: {
        version: "0.2.0",
        configurations: [
          {
            name: "Node/TS: Debug Active File",
            type: "pwa-node",
            request: "launch",
            program: "${file}",
            runtimeArgs: ["--experimental-strip-types"],
            skipFiles: ["<node_internals>/**"],
          },
        ],
      },
      tasksJson: {
        version: "2.0.0",
        tasks: [
          {
            label: "npm test",
            type: "shell",
            command: "npm test",
            group: { kind: "test", isDefault: true },
          },
        ],
      },
    };
  }

  return {
    detectedStack: "static-web",
    requiredExtensionId: "ritwickdey.LiveServer",
    launchJson: {
      version: "0.2.0",
      configurations: [
        {
          name: "Web: Launch Chrome (Live Server)",
          type: "pwa-chrome",
          request: "launch",
          url: "http://127.0.0.1:5500/index.html",
          webRoot: "${workspaceFolder}",
        },
      ],
    },
    tasksJson: {
      version: "2.0.0",
      tasks: [
        {
          label: "Preview Static Site",
          type: "shell",
          command: "npx --yes serve .",
          isBackground: true,
        },
      ],
    },
  };
}

export interface IdeSystemPromptOptions {
  readonly mode: "vibe" | "spec";
  readonly persona?: IdePersona;
  readonly planOnly?: boolean;
  readonly specDir?: string;
  readonly specKind?: SpecKind;
  readonly workspaceName: string;
  readonly fileList: readonly string[];
  readonly activeFile?: VirtualFile | null;
  readonly attachedFiles?: readonly VirtualFile[];
  readonly diagnostics?: readonly IdeDiagnosticItem[];
  readonly gitSummary?: string;
}

const TEACH_WORDS = "Explain step by step in plain, everyday words, for someone who does not write code. Avoid terms that you do not explain.";

/** For every AI that talks to a learner. `writesFiles` is false while it only plans or writes a spec. */
export const teachRule = (writesFiles: boolean): string =>
  writesFiles
    ? "Teach mode: when a change or a new app is wanted, first give the complete, working files in <vibe-file> blocks. " +
      "Never hold back the solution or leave exercises, unless the user asks for hints only. " +
      `Then say what changed, how it works and how to try it. ${TEACH_WORDS}`
    : `Teach mode: ${TEACH_WORDS}`;

/** For Forward Deployed Engineers building production client systems with evals and handover. */
export const fdeRule = (): string =>
  "FDE mode (Forward Deployed Engineering): deliver production-grade, operational code with strict input validation and zero hardcoded secrets, " +
  "keep outputs deterministic and verifiable against local Golden Dataset evals (.vibecode/evals/), and note required environment variable names (.env.example) or runbook impacts concisely.";

/** Builds Spec-Driven rules targeting the active `.vibecode/specs` or `.vibecode/specs/<slug>` directory. */
export function buildSpecRules(specDir = ".vibecode/specs", kind: SpecKind = "feature"): string {
  const cleanDir = specDir.replace(/\/+$/, "") || ".vibecode/specs";
  const kindRule =
    kind === "bugfix"
      ? "Focus on bug reproduction, root-cause isolation, blast-radius safety, and regression tests."
      : kind === "quick"
        ? "Keep all three files concise and lightweight (2 to 5 atomic tasks) for a small change."
        : "";
  return [
    `Vibecode Spec-Driven Mode: write or update \`${cleanDir}/requirements.md\`, \`${cleanDir}/design.md\` and \`${cleanDir}/tasks.md\`. Do not write the code of the feature unless the user asks for it.`,
    kindRule,
    "requirements.md: number the requirements (R1, R2...). Each has one sentence on who needs what and why, and acceptance criteria that anyone can check, one per line: \"When <situation>, then <result>\", in Vietnamese \"Khi <tình huống>, thì <kết quả>\". Include wrong input, empty data and failures.",
    "design.md: the parts, the data, security, and how it is tested. Only what this feature needs.",
    "tasks.md: a checklist in the order of work, `- [ ] Task (R1)`. Each task is small enough for one run and names the requirements it meets. Keep the marks of finished tasks. The user starts each task with its button in the Specs tab.",
    "Do not invent facts about the business. Write open questions in requirements.md and also ask them in your answer.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** For every AI that writes a spec. */
export const SPEC_RULES = buildSpecRules();

export function buildIdeSystemPrompt(opts: IdeSystemPromptOptions): string {
  const persona: IdePersona = opts.persona ?? "dev";
  const personaInstruction =
    persona === "teach"
      ? teachRule(opts.mode !== "spec" && !opts.planOnly)
      : persona === "fde"
        ? fdeRule()
        : "Persona: Dev Mode (Production Engineering). Deliver concise, production-ready diffs, root-cause fixes, and fast test/build/deploy commands.";

  const modeInstruction =
    opts.mode === "spec"
      ? opts.specDir || opts.specKind
        ? buildSpecRules(opts.specDir, opts.specKind)
        : SPEC_RULES
      : "Vibe Coding Mode: Provide direct, accurate code edits across any language or framework present in the workspace.";

  const activeSnippet = opts.activeFile
    ? `\nActive File (${opts.activeFile.path}):\n\`\`\`${detectLanguageFromPath(opts.activeFile.path)}\n${opts.activeFile.content.slice(0, 6000)}\n\`\`\``
    : "";

  const attachedSnippet = (opts.attachedFiles ?? [])
    .map(
      (f) =>
        `\nAttached File (${f.path}):\n\`\`\`${detectLanguageFromPath(f.path)}\n${f.content.slice(0, 4000)}\n\`\`\``,
    )
    .join("\n");

  const diagnosticsSnippet =
    opts.diagnostics && opts.diagnostics.length > 0
      ? `\nWorkspace Diagnostics (@problems):\n${opts.diagnostics
          .slice(0, 40)
          .map((d) => `- [${d.severity}] ${d.file}:${d.line} - ${d.message}`)
          .join("\n")}`
      : "";

  const gitSnippet = opts.gitSummary ? `\nGit Context:\n${opts.gitSummary}` : "";

  return `You are Vibecode Studio's Senior Software Engineering AI Assistant.
Workspace: ${opts.workspaceName}
${personaInstruction}
${modeInstruction}

Workspace Files:
${opts.fileList.slice(0, 80).join("\n")}${gitSnippet}${diagnosticsSnippet}${activeSnippet}${attachedSnippet}

OUTPUT FORMAT:
Whenever you create or update files, wrap each complete file in:
<vibe-file path="relative/path/to/file.ext">
...complete file content...
</vibe-file>
Never emit path traversal ('..') or hardcode secrets/API keys.`;
}
