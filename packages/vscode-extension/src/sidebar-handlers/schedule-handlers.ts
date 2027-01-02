import { tr, uiLanguage } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { type AutopilotOptions, readAgentSettings } from "../agents/agent-controller.ts";
import {
  type Schedule,
  type ScheduleRepeat,
  advanceSchedule,
  nextRunAfter,
  parseTime,
  scheduleState,
} from "../agents/schedule.ts";
import type { AppParts } from "./app-parts.ts";
import { SCHEDULES_KEY, agentRoot } from "./workspace-context.ts";

/** Work that starts at a set time. */
export class ScheduleHandlers {
  readonly #app: AppParts;

  constructor(app: AppParts) {
    this.#app = app;
  }

  get list(): readonly Schedule[] {
    const raw = this.#app.workspaceState?.get<unknown>(SCHEDULES_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is Schedule => {
      if (!item || typeof item !== "object") return false;
      const s = item as Partial<Schedule>;
      return (
        typeof s.id === "string" &&
        s.id.length > 0 &&
        typeof s.goal === "string" &&
        s.goal.trim().length > 0 &&
        (s.repeat === "once" || s.repeat === "daily" || s.repeat === "weekdays" || s.repeat === "weekly") &&
        typeof s.hour === "number" &&
        Number.isInteger(s.hour) &&
        s.hour >= 0 &&
        s.hour <= 23 &&
        typeof s.minute === "number" &&
        Number.isInteger(s.minute) &&
        s.minute >= 0 &&
        s.minute <= 59 &&
        typeof s.budgetMinutes === "number" &&
        Number.isFinite(s.budgetMinutes) &&
        s.budgetMinutes >= 0 &&
        (s.maxRounds === undefined ||
          (typeof s.maxRounds === "number" &&
            Number.isInteger(s.maxRounds) &&
            s.maxRounds >= 0 &&
            s.maxRounds <= 500)) &&
        Array.isArray(s.checks) &&
        s.checks.every((c) => typeof c === "string") &&
        (s.setupCommands === undefined ||
          (Array.isArray(s.setupCommands) && s.setupCommands.every((c) => typeof c === "string"))) &&
        typeof s.approvedScripts === "string" &&
        typeof s.nextRun === "number" &&
        Number.isFinite(s.nextRun)
      );
    });
  }

  async save(schedules: readonly Schedule[]): Promise<void> {
    await this.#app.workspaceState?.update(SCHEDULES_KEY, schedules);
    await this.#app.page.refresh();
  }

  async add(): Promise<void> {
    const root = agentRoot();
    if (!this.#app.workspaceState) throw new Error(tr("Không lưu được lịch cho thư mục này."));
    const ask = { ignoreFocusOut: true };
    const goal = (
      await vscode.window.showInputBox({ ...ask, title: tr("Đặt lịch: mục tiêu"), prompt: tr("Autopilot cần làm việc gì?") })
    )?.trim();
    if (!goal) return;
    const repeats: { label: string; repeat: ScheduleRepeat }[] = [
      { label: tr("Một lần"), repeat: "once" },
      { label: tr("Mỗi ngày"), repeat: "daily" },
      { label: tr("Thứ Hai đến thứ Sáu"), repeat: "weekdays" },
      { label: tr("Mỗi tuần, vào ngày của lần chạy đầu"), repeat: "weekly" },
    ];
    const picked = await vscode.window.showQuickPick(repeats, { ...ask, title: tr("Đặt lịch: bao lâu một lần?") });
    if (!picked) return;
    const text = await vscode.window.showInputBox({
      ...ask,
      title: tr("Đặt lịch: giờ chạy"),
      prompt: tr("Chạy vào lần tới đồng hồ chỉ giờ này, ví dụ 21:30. Vibecode phải đang mở dự án này."),
      validateInput: (value) => (parseTime(value) ? undefined : tr("Nhập giờ theo dạng 24 giờ, ví dụ 21:30")),
    });
    const time = parseTime(text ?? "");
    if (!time) return;
    const options = await this.#app.agents.askAutopilotOptions(root);
    if (!options) return;
    const when = { repeat: picked.repeat, ...time };
    const setupCommands = options.setupCommands ?? [];
    const schedule: Schedule = {
      id: crypto.randomUUID(),
      goal,
      ...when,
      budgetMinutes: options.budgetMinutes,
      ...(options.maxRounds !== undefined ? { maxRounds: options.maxRounds } : {}),
      ...(options.setupCommands !== undefined ? { setupCommands: options.setupCommands } : {}),
      checks: [...setupCommands, ...options.checks.filter((c) => !setupCommands.includes(c))],
      approvedScripts: options.approvedScripts,
      uiCheck: options.uiCheck,
      nextRun: nextRunAfter(when, Date.now()),
    };
    await this.save([...this.list, schedule]);
    void vscode.window.showInformationMessage(
      tr`Đã đặt lịch lúc ${new Date(schedule.nextRun).toLocaleString(uiLanguage())}. Hãy để Vibecode mở dự án này và không cho máy ngủ.`,
    );
  }

  /** Starts the run whose time has come. A run waits while another one is working. */
  async runDue(): Promise<void> {
    const now = Date.now();
    for (const schedule of this.list) {
      const state = scheduleState(schedule, now);
      if (state === "waiting" || (state === "due" && this.#app.chats.all.some((c) => c.isBusy))) continue;
      const advance = () => this.save(advanceSchedule(this.list, schedule.id, now));
      if (state === "missed") {
        await advance();
        const text = tr`Đã bỏ qua một lịch vì Vibecode đóng hoặc đang bận lúc ${new Date(schedule.nextRun).toLocaleString(uiLanguage())}: ${schedule.goal}`;
        this.#app.chats.current.push({ role: "system", text });
        await this.#app.chats.save();
        void vscode.window.showWarningMessage(text);
        await this.#app.page.refresh();
        continue;
      }
      void vscode.window.showInformationMessage(tr`Lịch bắt đầu chạy: ${schedule.goal}`);
      // It gets a chat of its own, so that it does not end up in the middle of another one.
      const chat = this.#app.chats.current.messages.length === 0 ? this.#app.chats.current : this.#app.chats.add();
      // Nothing may wait between the busy check above and #run, or two runs could start.
      await this.#app.chats.run(chat, { text: schedule.goal, spec: this.#app.page.activeTab === "spec" }, async (turn) => {
        // Stored before the work, so that a crash cannot start it twice.
        await advance();
        const setupSet = new Set(schedule.setupCommands ?? []);
        const options: AutopilotOptions = {
          budgetMinutes: schedule.budgetMinutes,
          ...(schedule.maxRounds !== undefined ? { maxRounds: schedule.maxRounds } : {}),
          ...(schedule.setupCommands !== undefined ? { setupCommands: schedule.setupCommands } : {}),
          checks: schedule.setupCommands ? schedule.checks.filter((c) => !setupSet.has(c)) : schedule.checks,
          approvedScripts: schedule.approvedScripts,
          uiCheck: schedule.uiCheck ?? null,
          unattended: true,
        };
        await this.#app.turns.runAutopilotPrompt(turn, readAgentSettings().engine, options);
      });
      return;
    }
  }
}
