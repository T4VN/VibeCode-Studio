import type { DeployProviderId, Starter } from "@vibecode/deployers";
import type { DeployOutcome } from "../../deploy-result.ts";
import type { FlowForm } from "../studio-flows.ts";
import type { CheckState, StudioScreen } from "../studio-state.ts";

/** Everything that the pages of Studio show. They are made from this alone. */
export interface AiRow {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
  readonly state: "checking" | "missing" | "signed-out" | "signed-in" | "unknown" | "ready";
}

export interface ChatRow {
  /** What the user pointed at for this message. */
  readonly about: string;
  readonly index: number;
  readonly role: "user" | "assistant" | "system";
  readonly html: string;
  readonly files: readonly { readonly path: string; readonly applied: boolean; readonly risky: boolean }[];
}

export interface FindingRow {
  readonly mustFix: boolean;
  readonly where: string;
  readonly message: string;
}

export type TestState = "untried" | "running" | "passed" | "failed" | "not-run" | "stale" | "broken";

export interface TestRow {
  readonly slug: string;
  readonly title: string;
  readonly state: TestState;
}

export interface TestDetail extends TestRow {
  readonly phone: boolean;
  readonly steps: readonly string[];
  /** The step that did not work, or -1. */
  readonly failedStep: number;
  readonly reason: string;
  readonly expected: string;
  readonly seen: string;
  readonly errors: readonly string[];
  readonly notes: readonly string[];
  /** A data address, or "". */
  readonly picture: string;
}

export interface StudioView {
  readonly screen: StudioScreen;
  /** Studio fills the window of our own app. In another editor it is a tab. */
  readonly ownApp: boolean;
  readonly projectName: string;
  readonly hasFolder: boolean;
  /** Said at the top of the page, with one button when something can be done about it. */
  readonly notice: { readonly text: string; readonly action?: string; readonly label?: string } | null;
  readonly idea: string;
  readonly recent: readonly { readonly path: string; readonly name: string }[];
  readonly aiReady: boolean;
  readonly ais: readonly AiRow[];
  readonly name: string;
  readonly folder: string;
  readonly starter: string;
  readonly starters: readonly Starter[];
  readonly withAi: boolean;
  /** The field for a Gemini key. What is typed in it is never here. */
  readonly key: { readonly open: boolean; readonly busy: boolean; readonly error: string };
  /** Changes of the AI go into the project without a click. Null when that is not for this project. */
  readonly auto: boolean | null;
  readonly creating: boolean;
  readonly chat: {
    readonly rows: readonly ChatRow[];
    readonly busy: boolean;
    readonly steps: readonly string[];
    readonly streamHtml: string;
    readonly queued: readonly { readonly id: string; readonly text: string }[];
    /** The AI waits for an answer that only the full chat can take. */
    readonly asks: "plan" | "other" | null;
    /** A message that waits until an AI is connected or the folder is trusted. */
    readonly unsent: { readonly text: string; readonly why: "ai" | "trust" } | null;
    readonly undoIndex: number | null;
    readonly hint: string;
  };
  readonly preview: {
    readonly state: "none" | "trust" | "node" | "ask" | "starting" | "running" | "blocked" | "failed";
    readonly origin: string;
    /** Where the frame finds the same page. */
    readonly frame: string;
    /** The command that runs, or why it did not work. */
    readonly detail: string;
  };
  /** The place on the page that the next message is about. */
  readonly target: { readonly id: string; readonly name: string; readonly suggestions: readonly { readonly label: string; readonly text: string }[] } | null;
  readonly code: { readonly open: boolean; readonly files: readonly string[]; readonly file: string; readonly text: string | null };
  readonly check: {
    readonly state: CheckState;
    readonly stale: boolean;
    readonly progress: string;
    readonly reason: string;
    readonly pages: readonly string[];
    readonly findings: readonly FindingRow[];
  };
  /** The tests of the project, which run after the check. */
  readonly tests: {
    readonly items: readonly TestRow[];
    /** The steps, the picture and the reason of the test that is open. */
    readonly open: TestDetail | null;
    /** Everything together, the check included. */
    readonly overall: CheckState;
    readonly suggesting: boolean;
    readonly drafts: readonly { readonly id: string; readonly title: string; readonly phone: boolean; readonly steps: readonly string[] }[];
    readonly form: FlowForm | null;
    /** The switch for trying again after the user applied changes. */
    readonly again: boolean;
  };
  readonly live: {
    readonly provider: DeployProviderId;
    /** Null while the files are being read. */
    readonly secrets: { readonly found: number; readonly unread: boolean } | null;
    /** Null when the project has no website rules turned on. */
    readonly rules: { readonly open: number } | null;
    /** What the main button does: the first thing that is still missing, or the way online. */
    readonly step: "node" | "tool" | "config" | "git" | "github" | "commit" | "login" | "deploy";
    /** Files that are not in a commit yet. */
    readonly changed: number;
    readonly siteName: string;
    /** `running`: a command is at work in the terminal. */
    readonly busy: "" | "preparing" | "running";
    readonly outcome: DeployOutcome | null;
    readonly online: { readonly provider: DeployProviderId; readonly label: string; readonly url: string; readonly at: number } | null;
  };
}
