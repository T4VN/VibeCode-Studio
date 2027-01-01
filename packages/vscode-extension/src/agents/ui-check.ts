import { tr } from "@vibecode/studio-ui";
import path from "node:path";
import { Browser, findBrowser, type Tab } from "./browser.ts";
import { serveStatic, SiteNotReady, startDevServer, type RunningSite, type SiteSource } from "./site-server.ts";

/**
 * Opens the changed site in a hidden browser and collects the errors, without any AI. The result is
 * a report for the user: it is not sent back to an agent, and it never says that the page looks right.
 */

export type UiCheckStatus = "passed" | "problems" | "not-run";
export type UiViewport = "mobile" | "desktop";

export interface UiFinding {
  readonly level: "must-fix" | "note";
  readonly page: string;
  /** "both" when mobile and desktop show the same problem. */
  readonly viewport: UiViewport | "both";
  readonly message: string;
}

export interface UiCheckReport {
  readonly status: UiCheckStatus;
  /** Why it did not run, in words for the user. */
  readonly reason?: string;
  readonly browser?: string;
  /** Pages that were opened in both sizes. */
  readonly pages: readonly string[];
  /** Pages that could not be checked, although the start page could. */
  readonly skipped: readonly string[];
  readonly findings: readonly UiFinding[];
}

export interface UiCheckLimits {
  readonly startMs: number;
  readonly pageMs: number;
  readonly settleMs: number;
  readonly totalMs: number;
}

export const DEFAULT_UI_LIMITS: UiCheckLimits = {
  startMs: 60_000,
  pageMs: 15_000,
  settleMs: 1_500,
  totalMs: 3 * 60_000,
};

export interface UiCheckRequest {
  readonly dir: string;
  readonly site: SiteSource;
  /** Already running local origin owned by Vibecode (e.g. LivePreview), so no second server is started or closed. */
  readonly existingOrigin?: string;
  /** Controls whether progress lines mention the temporary copy or the real project. */
  readonly targetLabel?: "copy" | "project";
  /** Besides the start page, which is always opened. */
  readonly pages: readonly string[];
  readonly browserPath?: string;
  /** Where the command of the site is found, when a plain shell would not find it. */
  readonly env?: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
  readonly onProgress: (line: string) => void;
  readonly limits?: Partial<UiCheckLimits>;
}

export const VIEWPORTS: Readonly<Record<UiViewport, { readonly width: number; readonly height: number }>> = {
  mobile: { width: 375, height: 812 },
  desktop: { width: 1280, height: 800 },
};
const MAX_FINDINGS_PER_PAGE = 12;

export const uiNotRun = (reason: string): UiCheckReport => ({
  status: "not-run", reason, pages: [], skipped: [], findings: [],
});

/** What the browser saw on one page in one size. */
export interface PageRecord {
  readonly page: string;
  readonly viewport: UiViewport;
  readonly loaded: boolean;
  /** Where the page wanted to go outside this computer, or null. */
  readonly leftTo: string | null;
  readonly status: number | null;
  readonly exceptions: readonly string[];
  readonly consoleErrors: readonly string[];
  readonly failedRequests: readonly { readonly url: string; readonly type: string; readonly reason: string }[];
  /** Addresses outside this computer that were blocked. */
  readonly blocked: readonly { readonly url: string; readonly type: string }[];
  readonly measured: {
    readonly blank: boolean;
    readonly width: number;
    readonly hasViewportTag: boolean;
  } | null;
}

/** Without these a page can look different, but it still works. CSS is not here: a page can wait for it and stay blank. */
const HARMLESS_WHEN_BLOCKED = new Set(["Font", "Image", "Media", "Ping"]);

export const isLocal = (url: string): boolean => {
  try {
    const { protocol, hostname } = new URL(url);
    return !/^(https?|wss?):$/.test(protocol) || ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  } catch {
    return false;
  }
};
const isFavicon = (url: string): boolean => /\/favicon\.ico(\?|$)/.test(url);
export const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url.slice(0, 80);
  }
};

/** Turns what the browser saw into findings. */
export function classify(record: PageRecord): UiFinding[] {
  const { page, viewport } = record;
  const found: UiFinding[] = [];
  const add = (level: UiFinding["level"], message: string): void => {
    found.push({ level, page, viewport, message });
  };
  if (record.leftTo) {
    add("note", tr`Trang chuyển sang ${hostOf(record.leftTo)}, nằm ngoài máy này, nên không xem tiếp được.`);
    return found;
  }
  if (record.status !== null && record.status >= 400) {
    // The planner may have guessed a page that does not exist.
    add(page === "/" || record.status >= 500 ? "must-fix" : "note", tr`Trang trả về mã lỗi ${record.status}.`);
    return found;
  }

  // Our own blocking can break a page that needs a library from the Internet. That is not its fault.
  const needsInternet = record.blocked.some((b) => !HARMLESS_WHEN_BLOCKED.has(b.type));
  const level = needsInternet ? "note" : "must-fix";
  const doubt = needsInternet ? tr(" Có thể do UI Check chặn tài nguyên từ Internet.") : "";
  for (const text of record.exceptions) add(level, tr`Lỗi JavaScript: ${text}${doubt}`);
  if (record.measured?.blank) add(level, tr`Trang trắng, không thấy nội dung nào.${doubt}`);
  for (const { url, type, reason } of record.failedRequests) {
    if (isFavicon(url)) continue;
    const own = type === "Script" || type === "Stylesheet";
    const what = type === "Script" ? tr("tệp JavaScript") : type === "Stylesheet" ? tr("tệp CSS") : type === "Image" ? tr("ảnh") : tr("tài nguyên");
    add(own ? "must-fix" : "note", tr`Không tải được ${what} ${url} (${reason}).`);
  }
  for (const text of record.consoleErrors) add("note", `console.error: ${text}`);
  if (viewport === "mobile" && record.measured) {
    const { width, hasViewportTag } = record.measured;
    if (!hasViewportTag) add("note", tr("Thiếu thẻ viewport, nên điện thoại sẽ hiện trang thu nhỏ."));
    // Compared with the real screen: without the tag, the page believes the screen is wider.
    else if (width > VIEWPORTS.mobile.width) add("note", tr`Nội dung rộng ${width}px, tràn khỏi màn hình điện thoại ${VIEWPORTS.mobile.width}px.`);
  }
  const hosts = [...new Set(record.blocked.map((b) => hostOf(b.url)))];
  if (hosts.length > 0) {
    add("note", tr`UI Check đã chặn tài nguyên từ Internet: ${hosts.slice(0, 5).join(", ")}${hosts.length > 5 ? "…" : ""}.`);
  }
  return found;
}

/** Merges what both sizes have in common, must-fix first. */
export function mergeFindings(findings: readonly UiFinding[]): UiFinding[] {
  const merged = new Map<string, UiFinding>();
  for (const finding of findings) {
    const key = `${finding.level}\n${finding.page}\n${finding.message}`;
    const known = merged.get(key);
    merged.set(key, known && known.viewport !== finding.viewport ? { ...known, viewport: "both" } : finding);
  }
  const perPage = new Map<string, number>();
  return [...merged.values()]
    .sort((a, b) => Number(a.level === "note") - Number(b.level === "note"))
    .filter(({ page }) => {
      const count = (perPage.get(page) ?? 0) + 1;
      perPage.set(page, count);
      return count <= MAX_FINDINGS_PER_PAGE;
    });
}

const MEASURE = `(() => {
  const root = document.documentElement, body = document.body;
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const things = [...document.querySelectorAll("img,svg,canvas,video,iframe,input,textarea,select,button")].some(shown);
  const cut = [root, body].some((el) => el && /hidden|clip/.test(getComputedStyle(el).overflowX));
  return {
    blank: !(body?.innerText ?? "").trim() && !things,
    width: cut ? 0 : Math.max(root.scrollWidth, body?.scrollWidth ?? 0),
    hasViewportTag: Boolean(document.querySelector('meta[name="viewport" i]')),
  };
})()`;

type Params = Record<string, unknown>;
interface RemoteValue { readonly value?: unknown; readonly description?: string }

async function visit(
  browser: Browser,
  origin: string,
  page: string,
  viewport: UiViewport,
  limits: UiCheckLimits,
  signal: AbortSignal,
  tidy: (text: string) => string,
): Promise<PageRecord> {
  const exceptions: string[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: { url: string; type: string; reason: string }[] = [];
  const blocked: { url: string; type: string }[] = [];
  const requests = new Map<unknown, { url: string; type: string }>();
  let status: number | null = null;
  let leftTo: string | null = null;
  let onLoad = (): void => {};
  const load = new Promise<void>((resolve) => (onLoad = resolve));

  const listen = (method: string, params: Params, tab: Tab): void => {
    if (method === "Page.loadEventFired") onLoad();
    // A dialog would stop the page and nobody can answer it.
    else if (method === "Page.javascriptDialogOpening") {
      void tab.send("Page.handleJavaScriptDialog", { accept: false }).catch(() => {});
    } else if (method === "Fetch.requestPaused") {
      const { url } = params.request as { url: string };
      const allowed = isLocal(url);
      if (!allowed) {
        blocked.push({ url, type: String(params.resourceType) });
        if (params.resourceType === "Document" && params.frameId === tab.frameId) {
          leftTo = url;
          onLoad();
        }
      }
      void tab
        .send(allowed ? "Fetch.continueRequest" : "Fetch.failRequest", {
          requestId: params.requestId,
          ...(allowed ? {} : { errorReason: "BlockedByClient" }),
        })
        .catch(() => {});
    } else if (method === "Network.requestWillBeSent") {
      const { url } = params.request as { url: string };
      requests.set(params.requestId, { url, type: String(params.type) });
    } else if (method === "Network.responseReceived") {
      const response = params.response as { url: string; status: number };
      if (params.type === "Document" && params.frameId === tab.frameId) status = response.status;
      else if (response.status >= 400) {
        failedRequests.push({ url: tidy(response.url), type: String(params.type), reason: tr`mã ${response.status}` });
      }
    } else if (method === "Network.loadingFailed") {
      const request = requests.get(params.requestId);
      const reason = String(params.errorText);
      // Aborted: the page itself changed its mind.
      if (!request || params.canceled === true || reason === "net::ERR_ABORTED" || !isLocal(request.url)) return;
      failedRequests.push({ url: tidy(request.url), type: request.type, reason });
    } else if (method === "Runtime.exceptionThrown") {
      const details = params.exceptionDetails as { text: string; exception?: RemoteValue };
      const text = details.exception?.description ?? String(details.exception?.value ?? details.text);
      exceptions.push(tidy(text.split("\n").slice(0, 2).join(" ").replace(/\s+/g, " ")).slice(0, 300));
    } else if (method === "Runtime.consoleAPICalled" && params.type === "error") {
      const text = (params.args as RemoteValue[]).map((a) => String(a.value ?? a.description ?? "")).join(" ");
      consoleErrors.push(tidy(text.split("\n")[0]).slice(0, 300));
    }
  };

  const tab = await browser.openTab(listen);
  try {
    const { width, height } = VIEWPORTS[viewport];
    await Promise.all([
      tab.send("Page.enable"),
      tab.send("Runtime.enable"),
      tab.send("Network.enable"),
      tab.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }),
      tab.send("Emulation.setDeviceMetricsOverride", {
        width, height, deviceScaleFactor: 1, mobile: viewport === "mobile",
      }),
    ]);
    const refused = (): boolean => status !== null && status >= 400;
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), limits.pageMs);
      signal.addEventListener("abort", () => resolve(false), { once: true });
    });
    const opened = (async () => {
      const { errorText } = await tab.send("Page.navigate", { url: `${origin}${page}` }, limits.pageMs);
      // An error page without any content ends up here as well, and its status says enough.
      if (errorText) return leftTo !== null || refused();
      await load;
      return true;
    })().catch(() => false);
    const loaded = await Promise.race([opened, tooLate]);
    clearTimeout(timer);

    let measured: PageRecord["measured"] = null;
    if (loaded && !leftTo && !refused()) {
      await new Promise((resolve) => setTimeout(resolve, limits.settleMs));
      const result = await tab
        .send("Runtime.evaluate", { expression: MEASURE, returnByValue: true }, 5_000)
        .catch(() => null);
      measured = ((result?.result as RemoteValue | undefined)?.value as PageRecord["measured"]) ?? null;
    }
    return {
      // A page that froze after loading was not looked at either.
      page, viewport, loaded: loaded && (leftTo !== null || refused() || measured !== null),
      leftTo, status, exceptions, consoleErrors, failedRequests, blocked, measured,
    };
  } finally {
    await tab.close();
  }
}

/** Never throws and never asks anything: what stands in the way ends up in the report. */
export async function runUiCheck(req: UiCheckRequest): Promise<UiCheckReport> {
  const limits = { ...DEFAULT_UI_LIMITS, ...req.limits };
  const found = findBrowser(req.browserPath);
  if (!found) {
    return uiNotRun(
      req.browserPath?.trim()
        ? tr("Không thấy trình duyệt ở đường dẫn trong cài đặt vibecode.agents.browserPath.")
        : tr("Không thấy Edge, Chrome hoặc Chromium trên máy."),
    );
  }
  const overall = AbortSignal.timeout(limits.totalMs);
  const signal = AbortSignal.any([req.signal, overall]);
  const whyStopped = (): string =>
    req.signal.aborted ? tr("Bạn đã dừng.") : tr`Đã hết ${Math.round(limits.totalMs / 60_000)} phút dành cho UI Check.`;
  let site: RunningSite | null = null;
  let browser: Browser | null = null;
  const pages: string[] = [];
  const skipped: string[] = [];
  const findings: UiFinding[] = [];
  try {
    signal.throwIfAborted();
    req.onProgress(
      req.targetLabel === "project"
        ? tr("UI Check · đang mở thử trang web")
        : tr("UI Check · đang mở web trong bản sao tạm"),
    );
    let origin: string;
    if (req.existingOrigin) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 300);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
      signal.throwIfAborted();
      origin = req.existingOrigin.replace(/\/+$/, "");
      if (!isLocal(origin)) return uiNotRun(tr("UI Check chỉ mở trang chạy ngay trên máy này."));
    } else {
      site =
        req.site.kind === "static"
          ? await serveStatic(path.join(req.dir, req.site.dir ?? ""))
          : await startDevServer({
              command: req.site.command, dir: req.dir, env: req.env, signal, startMs: limits.startMs, maxMs: limits.totalMs + 10_000,
            });
      signal.throwIfAborted();
      origin = site.origin;
    }
    browser = await Browser.launch(found, signal);
    const folders = [req.dir, req.dir.replaceAll("\\", "/")].map((d) => d + (d.includes("\\") ? path.sep : "/"));
    const tidy = (text: string): string =>
      [`${origin}/`, ...folders].reduce((out, part) => out.replaceAll(part, part.startsWith("http") ? "/" : ""), text);

    for (const page of ["/", ...req.pages.filter((p) => p !== "/")]) {
      const records: PageRecord[] = [];
      for (const viewport of ["mobile", "desktop"] as const) {
        if (signal.aborted) break;
        req.onProgress(`UI Check · ${page} (${viewport === "mobile" ? tr("điện thoại") : tr("máy tính")})`);
        const record = await visit(browser, origin, page, viewport, limits, signal, tidy);
        if (record.loaded && !signal.aborted) records.push(record);
      }
      if (records.length === 2) {
        pages.push(page);
        findings.push(...records.flatMap(classify));
        continue;
      }
      if (page === "/") {
        return { ...uiNotRun(signal.aborted ? whyStopped() : tr("Trang đầu không tải xong.")), browser: found.name };
      }
      skipped.push(page);
    }
    const merged = mergeFindings(findings);
    return {
      status: merged.some((f) => f.level === "must-fix") ? "problems" : "passed",
      browser: found.name, pages, skipped, findings: merged,
    };
  } catch (err) {
    if (signal.aborted) return uiNotRun(whyStopped());
    if (err instanceof SiteNotReady) return uiNotRun(err.message);
    return uiNotRun(tr`UI Check bị lỗi: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await Promise.allSettled([browser?.close(), site?.close()]);
  }
}
