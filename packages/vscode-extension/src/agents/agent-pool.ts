import { type AiProviderId, tr, uiLanguage } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import { askInTurn } from "../chat-session.ts";
import { notifyUser } from "../notify.ts";
import {
  acpArgs,
  configuredPath,
  labelOf,
  providerOf,
  readAgentSettings,
  saveEngine,
} from "./agent-settings.ts";
import { CLI_INFO, type CliStatus, locateCli, readCliStatus } from "./cli-locator.ts";
import { type AgentModel, listApiModels, listCliModels } from "./models.ts";
import { quotaEndsAt } from "./quota.ts";
import {
  API_AGENT_IDS,
  type AgentId,
  type AgentResult,
  CLI_AGENT_IDS,
  type CliAgentId,
  isCliAgentId,
} from "./types.ts";

const CLI_DAILY_USAGE_KEY = "vibecode.cliDailyUsage";

export interface CliDailyUsage {
  readonly day: string; // YYYY-MM-DD local date
  readonly runs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly lastQuotaError?: string;
}

function localDayString(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** The AIs of this computer: who is signed in, what each one offers, and who can work now. */
export class AgentPool {
  readonly getKey: (provider: AiProviderId) => Promise<string | undefined>;
  readonly #onStatusChange: () => void;
  readonly #globalState: vscode.Memento | undefined;
  readonly #statuses = new Map<CliAgentId, CliStatus>();
  readonly #dailyUsage = new Map<CliAgentId, CliDailyUsage>();
  readonly #models = new Map<AgentId, readonly AgentModel[]>();
  readonly #modelRuns = new Map<AgentId, number>();
  readonly #billingAccepted = new Set<CliAgentId>();
  /** Agents that have used up their limit, and when to ask them again. */
  readonly #resting = new Map<AgentId, number>();
  /** Agents that failed because of a limit, which ends, and not for a reason that stays. */
  readonly #hitQuota = new Set<AgentId>();

  constructor(
    getKey: (provider: AiProviderId) => Promise<string | undefined>,
    onStatusChange: () => void,
    globalState?: vscode.Memento,
  ) {
    this.getKey = getKey;
    this.#onStatusChange = onStatusChange;
    this.#globalState = globalState;
    this.#loadDailyUsage();
  }

  #loadDailyUsage(): void {
    const raw = this.#globalState?.get<unknown>(CLI_DAILY_USAGE_KEY);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
    const record = raw as Record<string, unknown>;
    const today = localDayString();
    for (const id of CLI_AGENT_IDS) {
      const entry = record[id];
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      if (e.day !== today) continue;
      this.#dailyUsage.set(id, {
        day: today,
        runs: typeof e.runs === "number" && Number.isFinite(e.runs) ? Math.max(0, Math.trunc(e.runs)) : 0,
        inputTokens:
          typeof e.inputTokens === "number" && Number.isFinite(e.inputTokens)
            ? Math.max(0, Math.trunc(e.inputTokens))
            : 0,
        outputTokens:
          typeof e.outputTokens === "number" && Number.isFinite(e.outputTokens)
            ? Math.max(0, Math.trunc(e.outputTokens))
            : 0,
        ...(typeof e.lastQuotaError === "string" && e.lastQuotaError
          ? { lastQuotaError: e.lastQuotaError.slice(0, 140) }
          : {}),
      });
    }
  }

  getDailyUsage(id: CliAgentId): CliDailyUsage {
    const today = localDayString();
    const current = this.#dailyUsage.get(id);
    if (!current || current.day !== today) {
      return { day: today, runs: 0, inputTokens: 0, outputTokens: 0 };
    }
    return current;
  }

  get dailyUsage(): Readonly<Record<CliAgentId, CliDailyUsage>> {
    return Object.fromEntries(CLI_AGENT_IDS.map((id) => [id, this.getDailyUsage(id)])) as Record<CliAgentId, CliDailyUsage>;
  }

  recordCliRun(id: CliAgentId, result: AgentResult): void {
    const prev = this.getDailyUsage(id);
    const quotaHit = result.errorKind === "quota";
    const lastQuotaError = quotaHit
      ? (result.errorMessage ?? tr("Đã hết hạn mức")).slice(0, 140)
      : result.status === "ok"
        ? undefined
        : prev.lastQuotaError;
    const next: CliDailyUsage = {
      day: prev.day,
      runs: prev.runs + 1,
      inputTokens: prev.inputTokens + (result.usage?.inputTokens ?? 0),
      outputTokens: prev.outputTokens + (result.usage?.outputTokens ?? 0),
      ...(lastQuotaError ? { lastQuotaError } : {}),
    };
    this.#dailyUsage.set(id, next);
    void this.#globalState?.update(CLI_DAILY_USAGE_KEY, this.dailyUsage);
    this.#onStatusChange();
  }

  get statuses(): readonly CliStatus[] {
    return CLI_AGENT_IDS.flatMap((id) => this.#statuses.get(id) ?? []);
  }

  async refreshStatuses(ids: readonly CliAgentId[] = CLI_AGENT_IDS): Promise<void> {
    await Promise.all(
      ids.map(async (id) => this.#statuses.set(id, await readCliStatus(id, configuredPath(id), acpArgs(id)))),
    );
    this.#onStatusChange();
    // The models depend on the account, so they are read again with it.
    void this.refreshModels(ids);
  }

  /** The models that each signed-in account or saved API key can use. Agents without a list are left out. */
  get models(): Readonly<Partial<Record<AgentId, readonly AgentModel[]>>> {
    return Object.fromEntries(this.#models);
  }

  async refreshModels(ids: readonly AgentId[] = [...CLI_AGENT_IDS, ...API_AGENT_IDS]): Promise<void> {
    const before = JSON.stringify(this.models);
    await Promise.all(
      ids.map(async (id) => {
        const run = (this.#modelRuns.get(id) ?? 0) + 1;
        this.#modelRuns.set(id, run);
        const models = await this.#listModels(id).catch(() => null);
        if (this.#modelRuns.get(id) !== run) return; // A newer check, maybe for another account.
        if (models) this.#models.set(id, models);
        else this.#models.delete(id);
      }),
    );
    if (JSON.stringify(this.models) !== before) this.#onStatusChange();
  }

  async #listModels(id: AgentId): Promise<AgentModel[] | null> {
    if (isCliAgentId(id)) {
      return this.#statuses.get(id)?.auth === "signed-out" ? null : listCliModels(id, configuredPath(id), acpArgs(id));
    }
    const provider = providerOf(id);
    const customUrl = vscode.workspace.getConfiguration("vibecode").get<string>("customBaseUrl");
    return listApiModels(provider, await this.getKey(provider), customUrl);
  }

  /** Who answers from now on, and with which model. Without a model the AI decides. */
  async chooseModel(agent: AgentId, model: string): Promise<void> {
    await saveEngine(agent, model);
    this.#resting.delete(agent); // The user wants this one now.
    this.#onStatusChange();
  }

  async install(id: CliAgentId): Promise<void> {
    const info = CLI_INFO[id];
    const windows = process.platform === "win32";
    const command = windows ? info.installCommand.win32 : info.installCommand.posix;
    if (!command) {
      if (info.installUrl) await vscode.env.openExternal(vscode.Uri.parse(info.installUrl));
      return;
    }
    const answer = await vscode.window.showInformationMessage(
      tr`Cài hoặc cập nhật ${info.label}?`,
      {
        modal: true,
        detail: tr`App sẽ tải và chạy bộ cài chính thức trong terminal:\n\n${command}\n\n${info.label} có điều khoản riêng và cần tài khoản của bạn.`,
      },
      tr("Cài"),
    );
    if (answer !== tr("Cài")) return;
    const terminal = vscode.window.createTerminal({
      name: tr`Cài ${info.label}`,
      ...(windows ? { shellPath: "powershell.exe", shellArgs: ["-NoProfile"] } : { shellPath: "/bin/bash" }),
    });
    this.#recheckOnClose(terminal, id);
    terminal.show();
    const wrappedCommand = windows
      ? tr`${command}; Write-Host ''; Write-Host 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; Read-Host; exit`
      : tr`${command}; echo ''; read -r -p 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; exit`;
    terminal.sendText(wrappedCommand, true);
  }

  async login(id: CliAgentId): Promise<void> {
    const info = CLI_INFO[id];
    const cliPath = locateCli(id, configuredPath(id));
    if (!cliPath) {
      await this.install(id);
      return;
    }
    // The CLI itself opens the browser and keeps the sign-in. Vibecode never sees a token.
    const terminal = vscode.window.createTerminal({
      name: tr`Đăng nhập ${info.label}`,
      shellPath: cliPath,
      shellArgs: [...info.loginArgs],
    });
    this.#recheckOnClose(terminal, id);
    terminal.show();
  }

  #recheckOnClose(terminal: vscode.Terminal, id: CliAgentId): void {
    const subscription = vscode.window.onDidCloseTerminal((closed) => {
      if (closed !== terminal) return;
      subscription.dispose();
      void this.refreshStatuses([id]);
    });
  }

  /** Remembers a used-up limit, so that the next messages do not wait for the same refusal. */
  noteFailure(id: AgentId, kind: AgentResult["errorKind"], message = ""): void {
    if (kind && kind !== "quota") this.#hitQuota.delete(id);
    if (kind !== "quota") return;
    this.#resting.set(id, quotaEndsAt(message, Date.now()));
    this.#hitQuota.add(id);
  }

  /** The time until which an agent is left alone, or null when it can be asked. */
  restingUntil(id: AgentId): number | null {
    const until = this.#resting.get(id);
    if (until === undefined) return null;
    if (until > Date.now()) return until;
    this.#resting.delete(id);
    return null;
  }

  /** Who answers instead while the limit of the chosen AI is used up. Null when it can answer itself. */
  async standInFor(id: AgentId, failed: Iterable<AgentId> = []): Promise<AgentId | null> {
    return this.restingUntil(id) === null ? null : this.nextFallback(new Set([...failed, id]));
  }

  describeStandIn(from: AgentId, next: AgentId): string {
    const until = this.restingUntil(from);
    return until === null
      ? tr`${labelOf(from)} không chạy tiếp được. ${labelOf(next)} làm thay`
      : tr`${labelOf(from)} đã hết lượt. ${labelOf(next)} làm thay, thử lại ${labelOf(from)} sau ${new Date(until).toLocaleTimeString(uiLanguage(), { hour: "2-digit", minute: "2-digit" })}`;
  }

  /**
   * The next agent in the user's own list that has not failed yet and can start without a question.
   * Nothing is chosen that the user did not put in the list, because it will see the project.
   */
  async nextFallback(failed: ReadonlySet<AgentId>): Promise<AgentId | null> {
    for (const id of readAgentSettings().fallback) {
      if (failed.has(id) || this.restingUntil(id) !== null) continue;
      const ready = isCliAgentId(id)
        ? locateCli(id, configuredPath(id)) !== null && this.#unconfirmedBilling(id).length === 0
        : id === "api-custom" || Boolean(await this.getKey(providerOf(id)));
      if (ready) return id;
    }
    return null;
  }

  /** Throws when an agent cannot start. Returns false when the user does not want to go on. */
  async ensureReady(id: AgentId, unattended = false): Promise<boolean> {
    if (!isCliAgentId(id)) {
      const provider = providerOf(id);
      if (provider !== "custom" && !(await this.getKey(provider))) {
        throw new Error(tr`Chưa có API key cho ${labelOf(id)}. Vào Cài đặt, bấm Nhập API key.`);
      }
      return true;
    }
    if (!locateCli(id, configuredPath(id))) {
      throw new Error(tr`Chưa cài ${labelOf(id)}. Vào Cài đặt để cài.`);
    }
    if (unattended && this.#unconfirmedBilling(id).length > 0) {
      throw new Error(
        tr`${labelOf(id)} có thể tính tiền vào tài khoản API của bạn (máy đang đặt ${this.#unconfirmedBilling(id).join(", ")}). Hãy tự chạy một lần để xác nhận.`,
      );
    }
    return this.confirmBilling(id);
  }

  #unconfirmedBilling(id: CliAgentId): string[] {
    if (this.#billingAccepted.has(id)) return [];
    return CLI_INFO[id].billingEnvVars.filter((name) => process.env[name]);
  }

  /** For an AI without a key: offers those that are signed in on this computer. The chosen one answers from now on. */
  async offerSignedIn(from: AgentId, signal: AbortSignal): Promise<CliAgentId | null> {
    const signedIn = () => this.statuses.filter((s) => s.path && s.auth === "signed-in" && this.restingUntil(s.id) === null).map((s) => s.id);
    // Looked at again when there is none: the user may just have signed in.
    if (!signedIn().length) await this.refreshStatuses();
    const ids = signedIn();
    if (!ids.length || signal.aborted) return null;
    notifyNeeded();
    const use = (id: CliAgentId): string => tr`Dùng ${labelOf(id)}`;
    const answer = await askInTurn(() => vscode.window.showInformationMessage(
      tr`${labelOf(from)} chưa có key. Dùng AI đã đăng nhập trên máy này?`,
      { modal: true, detail: tr("AI bạn chọn sẽ trả lời từ tin này. Muốn đổi, bấm tên model dưới ô chat.") },
      ...ids.map(use),
    ));
    const id = ids.find((i) => use(i) === answer);
    if (!id || signal.aborted) return null;
    await this.chooseModel(id, vscode.workspace.getConfiguration("vibecode").get<Record<string, string>>("agents.models")?.[id] ?? "");
    return id;
  }

  async confirmBilling(id: CliAgentId): Promise<boolean> {
    const info = CLI_INFO[id];
    const found = this.#unconfirmedBilling(id);
    if (found.length === 0) return true;
    notifyNeeded();
    const answer = await askInTurn(() => vscode.window.showWarningMessage(
      tr`${info.label} có thể tính tiền vào tài khoản API thay vì dùng gói của bạn.`,
      {
        modal: true,
        detail: tr`Máy này đang đặt ${found.join(", ")}. Nếu chỉ muốn dùng gói của bạn, hãy xóa biến đó rồi mở lại Vibecode.`,
      },
      tr("Tiếp tục"),
    ));
    if (answer !== tr("Tiếp tục")) return false;
    this.#billingAccepted.add(id);
    return true;
  }

  /** True for an agent that stopped because of a limit which should be over. */
  hasRecovered(id: AgentId): boolean {
    return this.#hitQuota.has(id) && this.restingUntil(id) === null;
  }
}

/** A question is open and the run waits for it. */
export const notifyNeeded = (): void => notifyUser(tr("AI đang chờ bạn trả lời một câu hỏi."));
