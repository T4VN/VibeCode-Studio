/** What a run asks the user on its way. */
import { tr } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { resolveCfCommand } from "../cf-cli.ts";
import { askInTurn } from "../chat-session.ts";
import { notifyNeeded } from "./agent-pool.ts";
import type { AutopilotOptions, TeamRunRequest } from "./agent-runs.ts";
import { configuredBrowserPath } from "./agent-settings.ts";
import { type PlanDecision, type TeamOutcome, type TeamPlan, scriptsOf } from "./orchestrator.ts";
import { pickChecks, readScripts } from "./project-checks.ts";
import { parseAutopilotDurationInput, parseAutopilotMaxRoundsInput } from "./schedule.ts";
import { type SiteSource, findSite } from "./site-server.ts";
import { type UiCheckReport, runUiCheck, uiNotRun } from "./ui-check.ts";
import { WorkspaceCopy } from "./workspace-copy.ts";

/** Lets the user choose the time and commands for a run that will not ask anything later. */
export async function askAutopilotOptions(root: string): Promise<AutopilotOptions | null> {
  type BudgetChoice = {
    readonly label: string;
    readonly description?: string;
    readonly mode: "preset" | "custom" | "unlimited";
    readonly minutes: number;
  };
  const choices: BudgetChoice[] = [
    ...[15, 30, 60, 120, 240, 480].map(
      (minutes): BudgetChoice => ({
        label: minutes < 60 ? tr`${minutes} phút` : tr`${minutes / 60} giờ`,
        mode: "preset",
        minutes,
      }),
    ),
    {
      label: tr("Tùy chỉnh thời gian..."),
      description: tr("Nhập số phút hoặc giờ (ví dụ: 45, 90m, 6h)"),
      mode: "custom",
      minutes: 0,
    },
    {
      label: tr("Không giới hạn thời gian"),
      description: tr("Chạy tới khi hoàn thành mục tiêu (cẩn thận tốn hạn mức / tiền API)"),
      mode: "unlimited",
      minutes: 0,
    },
  ];
  const budget = await askInTurn(() =>
    vscode.window.showQuickPick(choices, {
      ignoreFocusOut: true,
      title: tr("Autopilot được làm việc trong bao lâu?"),
      placeHolder: tr(
        "Autopilot tự duyệt kế hoạch và có thể tốn nhiều hạn mức hoặc tiền API. Bạn tự áp dụng kết quả.",
      ),
    }),
  );
  if (!budget) return null;

  let budgetMinutes = budget.minutes;
  let maxRounds: number | undefined;
  if (budget.mode === "custom") {
    const rawDuration = await askInTurn(() =>
      vscode.window.showInputBox({
        ignoreFocusOut: true,
        title: tr("Autopilot: thời gian tùy chỉnh"),
        prompt: tr("Nhập số phút hoặc giờ (ví dụ: 45, 90m, 1.5h, 6h — tối đa 168h)"),
        placeHolder: "90m",
        validateInput: (value) =>
          parseAutopilotDurationInput(value) !== null
            ? undefined
            : tr("Nhập thời gian hợp lệ từ 1 phút đến 168 giờ (ví dụ: 45, 90m, 6h)."),
      }),
    );
    if (rawDuration === undefined) return null;
    const parsed = parseAutopilotDurationInput(rawDuration);
    if (parsed === null) return null;
    budgetMinutes = parsed;
  } else if (budget.mode === "unlimited") {
    budgetMinutes = 0;
    const rawMaxRounds = await askInTurn(() =>
      vscode.window.showInputBox({
        ignoreFocusOut: true,
        title: tr("Autopilot: giới hạn số vòng (tùy chọn)"),
        prompt: tr("Nhập số vòng tối đa (1–500), hoặc để trống để không giới hạn số vòng."),
        placeHolder: tr("Để trống = không giới hạn số vòng"),
        validateInput: (value) =>
          parseAutopilotMaxRoundsInput(value) !== null
            ? undefined
            : tr("Nhập số nguyên từ 1 đến 500, hoặc để trống."),
      }),
    );
    if (rawMaxRounds === undefined) return null;
    const parsedRounds = parseAutopilotMaxRoundsInput(rawMaxRounds);
    if (parsedRounds === null) return null;
    maxRounds = parsedRounds;
  }

  // Read before the question: a script that changes while it is open was not approved.
  const approvedScripts = readScripts(root);
  const picked = await pickChecks(root);
  return (
    picked && {
      budgetMinutes,
      ...(maxRounds !== undefined ? { maxRounds } : {}),
      setupCommands: picked.setupCommands,
      checks: picked.checks,
      uiCheck: picked.site,
      approvedScripts,
      unattended: false,
    }
  );
}

export async function approvePlan(
  plan: TeamPlan,
  copy: WorkspaceCopy,
  askPlan: TeamRunRequest["askPlan"],
): Promise<PlanDecision & { readonly site?: SiteSource | null }> {
  const action = await askPlan(plan);
  if (action === "cancel") return { action };
  if (action === "revise") {
    const feedback = await askInTurn(() => vscode.window.showInputBox({
      prompt: tr("Bạn muốn sửa gì trong kế hoạch?"),
      ignoreFocusOut: true,
    }));
    return feedback?.trim() ? { action, feedback } : approvePlan(plan, copy, askPlan);
  }
  const picked = await pickChecks(copy.dir);
  return picked ? { action, ...picked } : approvePlan(plan, copy, askPlan);
}

export async function askChangedScripts(copy: WorkspaceCopy, commands: readonly string[]): Promise<boolean> {
  notifyNeeded();
  const answer = await askInTurn(() => vscode.window.showWarningMessage(
    tr("AI đã sửa các lệnh trong package.json. Vẫn chạy lệnh kiểm tra?"),
    { modal: true, detail: `${commands.join("\n")}\n\n${describeScripts(copy)}` },
    tr("Chạy"),
  ));
  return answer === tr("Chạy");
}

/** Opens the finished site. Its result is only shown to the user, no agent gets it. */
export async function checkUi(
  copy: WorkspaceCopy,
  approved: SiteSource,
  approvedScripts: string,
  outcome: TeamOutcome,
  run: { readonly signal: AbortSignal; readonly onProgress: (line: string) => void },
  allowChanged: (command: string) => Promise<boolean>,
): Promise<UiCheckReport> {
  const site = findSite(copy.dir);
  if (!site) return uiNotRun(tr("Không còn trang nào để mở trong kết quả."));
  if (site.kind === "dev") {
    const same =
      approved.kind === "dev" &&
      approved.command === site.command &&
      scriptsOf(copy.readCopied("package.json")) === approvedScripts;
    if (!same && !(await allowChanged(site.command))) {
      return uiNotRun(tr("AI đã sửa các lệnh trong package.json và bạn chưa đồng ý chạy."));
    }
  }
  const cf = site.kind === "dev" && site.command.startsWith("cf ") ? resolveCfCommand({ dir: copy.dir, root: copy.dir }) : null;
  if (cf?.source === "missing") return uiNotRun(tr("Chưa có lệnh cf của Cloudflare để mở trang."));
  return runUiCheck({
    dir: copy.dir,
    site,
    env: cf?.env,
    pages: outcome.plan?.pages ?? [],
    browserPath: configuredBrowserPath(),
    signal: run.signal,
    onProgress: run.onProgress,
  });
}

function describeScripts(copy: WorkspaceCopy): string {
  try {
    const { scripts } = JSON.parse(copy.readCopied("package.json") ?? "{}") as {
      scripts?: Record<string, string>;
    };
    return Object.entries(scripts ?? {})
      .map(([name, script]) => `${name}: ${script}`)
      .join("\n");
  } catch {
    return tr("package.json hiện không phải JSON hợp lệ.");
  }
}
