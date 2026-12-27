import { tr, uiLanguage } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import {
  DEPLOY_PROVIDERS,
  buildCronExportFiles,
  isDeployProviderId,
  parseCronSchedule,
  type DeployProviderId,
} from "@vibecode/deployers";
import { confirmDeploy, runInVibecodeTerminal } from "../deploy-debug.ts";
import { createProjectFiles, describeCreatedFiles } from "../diff-apply.ts";
import { escapeHtml, pageColorsCss, svgIcon } from "../webview-ui-kit.ts";
import {
  CLOUDFLARE_CRON_TEMPLATES,
  buildCustomCronPrompt,
  extractCrons,
} from "./cron-templates.ts";

/** A Cloudflare project in the workspace that has at least one schedule. */
interface CronProject {
  /** What the user sees: the folder inside the workspace, with the workspace folder when there are several. */
  readonly label: string;
  readonly uri: vscode.Uri;
  readonly crons: readonly string[];
}

export class VibecodeCronViewProvider implements vscode.WebviewViewProvider {
  #view?: vscode.WebviewView;
  #statusMessage = "";
  readonly #runAgentPrompt: (prompt: string, shown: string) => Promise<void>;

  constructor(runAgentPrompt: (prompt: string, shown: string) => Promise<void>) {
    this.#runAgentPrompt = runAgentPrompt;
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.#view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.onDidReceiveMessage((msg) => {
      this.#handleMessage(msg as Record<string, unknown>).catch((err: unknown) => {
        this.#statusMessage = err instanceof Error ? err.message : String(err);
        void this.refresh();
      });
    });
    void this.refresh();
  }

  async #detectCronProjects(): Promise<CronProject[]> {
    if (!vscode.workspace.workspaceFolders?.length) return [];
    const uris = await vscode.workspace.findFiles(
      "**/{cloudflare.config.ts,wrangler.toml,wrangler.jsonc,wrangler.json}",
      "**/{node_modules,.cloudflare,.wrangler,dist,build}/**",
      30,
    );
    const projects = new Map<string, CronProject>();
    const decoder = new TextDecoder();
    for (const uri of uris) {
      try {
        const crons = extractCrons(decoder.decode(await vscode.workspace.fs.readFile(uri)));
        const rel = vscode.workspace.asRelativePath(uri, (vscode.workspace.workspaceFolders?.length ?? 0) > 1);
        const label = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : tr("Thư mục gốc");
        const folder = vscode.Uri.joinPath(uri, "..");
        if (crons.length > 0) projects.set(folder.toString(), { label, uri: folder, crons });
      } catch {
        // Ignore an unreadable config
      }
    }
    return [...projects.values()].sort((a, b) => (a.label < b.label ? -1 : 1));
  }

  /** Null when there is none, or the user closed the list. */
  async #chooseCronProject(title: string): Promise<CronProject | null> {
    const projects = await this.#detectCronProjects();
    if (projects.length < 2) return projects[0] ?? null;
    const picked = await vscode.window.showQuickPick(
      projects.map((project) => ({
        label: project.label,
        description: project.crons.join(", "),
        project,
      })),
      { title },
    );
    return picked?.project ?? null;
  }

  async #runCf(project: CronProject, title: string, command: string): Promise<void> {
    const installed = await vscode.workspace.fs
      .stat(vscode.Uri.joinPath(project.uri, "node_modules"))
      .then(() => true, () => false);
    runInVibecodeTerminal(`${title} (${project.label})`, installed ? command : ["npm install", command], { cwd: project.uri });
  }

  async refresh(): Promise<void> {
    if (!this.#view) return;
    const hasFolder = Boolean(vscode.workspace.workspaceFolders?.length);
    const projects = await this.#detectCronProjects();
    this.#view.webview.html = this.#buildHtml(hasFolder, [...new Set(projects.flatMap((p) => p.crons))]);
  }

  async #handleMessage(msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || "");
    switch (type) {
      case "openFolder": {
        const picked = await vscode.window.showOpenDialog({
          canSelectFiles: false,
          canSelectFolders: true,
          canSelectMany: false,
          openLabel: tr("Mở thư mục"),
        });
        if (picked?.[0]) {
          await vscode.commands.executeCommand("vscode.openFolder", picked[0], false);
        }
        return;
      }
      case "scaffoldTemplate": {
        const template = CLOUDFLARE_CRON_TEMPLATES.find((t) => t.id === msg.templateId);
        if (!template) return;
        const result = await createProjectFiles(template.files);
        if (!result) return;
        this.#statusMessage = tr`Mẫu "${tr(template.title)}": ${describeCreatedFiles(result)} Đọc README.md trong thư mục đó để đặt khóa và đưa lên mạng.`;
        void vscode.window.showInformationMessage(this.#statusMessage);
        await this.refresh();
        return;
      }
      case "customizeTemplate": {
        const template = CLOUDFLARE_CRON_TEMPLATES.find((t) => t.id === msg.templateId);
        if (!template) return;
        await this.#runAgentPrompt(template.aiPrompt, tr`Chỉnh mẫu lịch: ${tr(template.title)}`);
        return;
      }
      case "buildCustomCron": {
        const schedule = typeof msg.schedule === "string" ? msg.schedule : "0 */1 * * *";
        const goal = typeof msg.goal === "string" ? msg.goal.trim() : "";
        if (!goal) return;
        const parsed = parseCronSchedule(schedule);
        if (!parsed.ok) throw new Error(parsed.error);
        await this.#runAgentPrompt(buildCustomCronPrompt(parsed.schedule, goal), tr`Tạo lịch chạy (${parsed.schedule}): ${goal}`);
        return;
      }
      case "exportCronForPlatform": {
        const provider: DeployProviderId = isDeployProviderId(msg.provider)
          ? msg.provider
          : "cloudflare";
        const schedule =
          typeof msg.schedule === "string" && msg.schedule.trim()
            ? msg.schedule.trim()
            : "0 * * * *";
        const rawJob = typeof msg.jobName === "string" ? msg.jobName.trim() : "";
        const jobName = rawJob || "scheduled-job";
        const files = buildCronExportFiles(provider, schedule, jobName);
        const result = await createProjectFiles(files);
        if (!result) return;
        const label =
          provider === "github-pages" ? "GitHub Actions" : DEPLOY_PROVIDERS[provider].label;
        this.#statusMessage = tr`Lịch cho ${label}: ${describeCreatedFiles(result)}`;
        void vscode.window.showInformationMessage(this.#statusMessage);
        await this.refresh();
        return;
      }
      case "testCronLocal": {
        const project = await this.#chooseCronProject(tr("Chạy thử lịch nào?"));
        if (!project) return;
        await this.#runCf(project, tr("Vibecode chạy thử lịch"), "npx cf dev");
        this.#statusMessage =
          tr("Đang mở máy chủ chạy thử trong terminal. Khi terminal hiện địa chỉ localhost, mở địa chỉ đó thêm /cdn-cgi/local/scheduled để chạy lịch ngay một lần.");
        await this.refresh();
        return;
      }
      case "deployCron": {
        const project = await this.#chooseCronProject(tr("Đưa lịch nào lên mạng?"));
        if (!project || !(await confirmDeploy(DEPLOY_PROVIDERS.cloudflare.label))) return;
        await this.#runCf(project, tr("Vibecode đưa lịch lên mạng"), "npx cf deploy");
        return;
      }
    }
  }

  #buildHtml(hasFolder: boolean, detectedCrons: readonly string[]): string {
    const nonce = crypto.randomUUID().replaceAll("-", "");
    const statusBox = this.#statusMessage
      ? `<div class="vb-status">${escapeHtml(this.#statusMessage)}</div>`
      : "";

    const workspaceStatus = !hasFolder
      ? `<div class="vb-muted">${tr("Mở thư mục dự án để thêm lịch chạy.")}</div>
         <button type="button" class="vb-btn vb-btn-primary" data-action="openFolder">${svgIcon("folder", 13)}<span>${tr("Mở thư mục")}</span></button>`
      : detectedCrons.length === 0
        ? `<div class="vb-muted">${tr("Dự án chưa có lịch nào. Chọn một mẫu bên dưới để bắt đầu.")}</div>`
        : `<div class="vb-muted">${tr("Lịch trong dự án (giờ UTC):")} ${detectedCrons.map((c) => `<code>${escapeHtml(c)}</code>`).join(", ")}</div>
        <div class="vb-grid-2">
          <button type="button" class="vb-btn" data-action="testCronLocal">${svgIcon("play", 13)}<span>${tr("Chạy thử")}</span></button>
          <button type="button" class="vb-btn vb-btn-primary" data-action="deployCron">${svgIcon("cloud", 13)}<span>${tr("Đưa lên mạng")}</span></button>
        </div>`;

    return `<!DOCTYPE html>
<html lang="${uiLanguage()}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>${pageColorsCss()}
    * { box-sizing: border-box; }
    body { margin: 0; padding: 10px; font-family: var(--vscode-font-family, sans-serif); font-size: 13px; color: var(--vb-text); background: var(--vb-bg); display: flex; flex-direction: column; gap: 10px; }
    .vb-card { border-radius: 14px; border: 1px solid var(--vb-border); background: var(--vb-surface); padding: 10px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .vb-tpl { border-radius: 8px; border: 1px solid var(--vb-border); background: var(--vb-surface-soft); padding: 8px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .vb-title { font-size: 12px; font-weight: 600; color: var(--vb-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .vb-name { font-size: 13px; font-weight: 600; color: var(--vb-bright); overflow-wrap: anywhere; }
    .vb-muted { font-size: 12px; color: var(--vb-muted); line-height: 1.4; overflow-wrap: anywhere; }
    .vb-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .vb-grid-2 > * { min-width: 0; }
    .vb-btn { width: 100%; min-width: 0; min-height: 30px; border-radius: 7px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface-soft); color: var(--vb-bright); cursor: pointer; font-family: inherit; font-size: 13px; font-weight: 500; padding: 6px 9px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; text-align: center; }
    .vb-btn:hover { border-color: var(--vb-accent-border); }
    .vb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); }
    .vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); color: var(--vb-on-accent); }
    .vb-btn-sm { min-width: 26px; min-height: 26px; border-radius: 6px; border: 1px solid var(--vb-border-strong); background: var(--vb-surface); color: var(--vb-text); cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 500; padding: 4px 8px; display: inline-flex; align-items: center; justify-content: center; text-align: center; }
    .vb-btn-sm:hover { border-color: var(--vb-accent-border); }
    .vb-btn-sm.vb-btn-primary { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); }
    .vb-btn-sm.vb-btn-primary:hover { background: var(--vb-accent-hover); border-color: var(--vb-accent-hover); color: var(--vb-on-accent); }
    select, input, textarea { width: 100%; padding: 6px 8px; border-radius: 7px; border: 1px solid var(--vb-border-strong); background: var(--vb-field); color: var(--vb-bright); font-family: inherit; font-size: 13px; }
    textarea { resize: vertical; }
    label { font-size: 12px; color: var(--vb-muted); display: block; margin-bottom: 3px; }
    .vb-status { font-size: 12.5px; padding: 6px 8px; border-radius: 7px; border: 1px solid var(--vb-accent-border); background: var(--vb-accent-soft); color: var(--vb-bright); overflow-wrap: anywhere; }
    .vb-more { border-top: 1px solid var(--vb-border); padding-top: 8px; }
    .vb-more > summary { cursor: pointer; font-size: 13px; color: var(--vb-accent-text); }
    .vb-more[open] > * + * { margin-top: 8px; }
    code { color: var(--vb-accent-text); white-space: nowrap; }
    @media (max-width: 285px) {
      body { padding: 8px; }
      .vb-grid-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  ${statusBox}
  <div class="vb-card">
    <div class="vb-title">${tr("Chạy tự động theo lịch")}</div>
    <div class="vb-muted">${tr("Công việc chạy đúng giờ trên Cloudflare, cả khi bạn tắt máy. Gói miễn phí có giới hạn lượt chạy.")}</div>
    ${workspaceStatus}
  </div>

  <div class="vb-card">
    <div class="vb-title">${tr("Mẫu có sẵn")}</div>
    ${CLOUDFLARE_CRON_TEMPLATES.map(
      (t) => `<div class="vb-tpl">
        <div class="vb-name">${escapeHtml(tr(t.title))}</div>
        <div class="vb-muted">${escapeHtml(tr(t.description))} ${tr("Lịch:")} <code>${escapeHtml(t.schedule)}</code></div>
        <div class="vb-grid-2">
          <button type="button" class="vb-btn-sm vb-btn-primary" data-action="scaffoldTemplate" data-tpl="${escapeHtml(t.id)}">${tr("Thêm vào dự án")}</button>
          <button type="button" class="vb-btn-sm" data-action="customizeTemplate" data-tpl="${escapeHtml(t.id)}">${tr("Nhờ AI chỉnh")}</button>
        </div>
      </div>`,
    ).join("")}
  </div>

  <div class="vb-card">
    <div class="vb-title">${tr("Tự tạo lịch của bạn")}</div>
    <div>
      <label for="vb-cron-preset">${tr("Chạy khi nào")}</label>
      <select id="vb-cron-preset">
        <option value="*/15 * * * *">${tr("Mỗi 15 phút")}</option>
        <option value="0 * * * *" selected>${tr("Mỗi giờ")}</option>
        <option value="0 1 * * *">${tr("8:00 sáng mỗi ngày (giờ Việt Nam)")}</option>
        <option value="0 0 * * *">${tr("7:00 sáng mỗi ngày (giờ Việt Nam)")}</option>
      </select>
    </div>
    <div>
      <label for="vb-cron-expr">${tr("Biểu thức cron (giờ UTC, chậm hơn Việt Nam 7 tiếng; 0 là Chủ Nhật)")}</label>
      <input id="vb-cron-expr" value="0 * * * *" />
    </div>
    <div>
      <label for="vb-cron-goal">${tr("Việc cần làm")}</label>
      <textarea id="vb-cron-goal" rows="2" placeholder="${tr("Ví dụ: lấy tỷ giá, nhờ AI tóm tắt rồi lưu lại")}"></textarea>
    </div>
    <button type="button" class="vb-btn vb-btn-primary" id="vb-cron-build">${svgIcon("sparkle", 13)}<span>${tr("Nhờ AI tạo")}</span></button>
    <details class="vb-more">
      <summary>${tr("Chỉ xuất tệp lịch, không dùng AI")}</summary>
      <div class="vb-muted">${tr("Dùng lịch và mô tả ở trên cho nền tảng bạn chọn.")}</div>
      <div>
        <label for="vb-cron-platform">${tr("Nền tảng")}</label>
        <select id="vb-cron-platform">
          <option value="cloudflare">Cloudflare</option>
          <option value="vercel">${tr("Vercel (mỗi ngày một lần)")}</option>
          <option value="netlify">Netlify</option>
          <option value="github-pages">GitHub Actions</option>
        </select>
      </div>
      <button type="button" class="vb-btn" id="vb-cron-export" data-export-action="exportCronForPlatform">${svgIcon("code", 13)}<span>${tr("Xuất tệp lịch")}</span></button>
    </details>
  </div>

  <script nonce="${nonce}">
    (() => {
      const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
      const post = (m) => vscode && vscode.postMessage(m);
      const preset = document.getElementById("vb-cron-preset");
      const expr = document.getElementById("vb-cron-expr");
      // The page is rebuilt after every action, also when a schedule turns out to be wrong.
      const fields = ["vb-cron-expr", "vb-cron-goal", "vb-cron-platform"].map((id) => document.getElementById(id));
      const more = document.querySelector("details.vb-more");
      const saved = vscode?.getState() || {};
      fields.forEach((el) => {
        if (el && saved[el.id] !== undefined) el.value = saved[el.id];
      });
      if (more) more.open = Boolean(saved.more);
      const keep = () =>
        vscode?.setState({ ...Object.fromEntries(fields.map((el) => [el.id, el.value])), more: more?.open });
      fields.forEach((el) => el?.addEventListener("input", keep));
      more?.addEventListener("toggle", keep);
      // The list of times follows the expression, and shows nothing for a time of the user's own.
      const showPreset = () => {
        if (preset && expr) preset.value = expr.value.trim();
      };
      showPreset();
      expr?.addEventListener("input", showPreset);
      preset?.addEventListener("change", () => {
        if (expr) expr.value = preset.value;
        keep();
      });
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", () => {
          post({ type: el.dataset.action, templateId: el.dataset.tpl });
        });
      });
      document.getElementById("vb-cron-build")?.addEventListener("click", () => {
        const goal = document.getElementById("vb-cron-goal")?.value?.trim() || "";
        if (goal) {
          post({ type: "buildCustomCron", schedule: expr?.value || "0 * * * *", goal });
        }
      });
      document.getElementById("vb-cron-export")?.addEventListener("click", () => {
        const provider = document.getElementById("vb-cron-platform")?.value || "cloudflare";
        const schedule = expr?.value?.trim() || "0 * * * *";
        const jobName = document.getElementById("vb-cron-goal")?.value?.trim() || "scheduled-job";
        post({ type: "exportCronForPlatform", provider, schedule, jobName });
      });
    })();
  </script>
</body>
</html>`;
  }
}
