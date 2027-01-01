import { FLOW_FIELDS, type FlowAction, type FlowField, type FlowStep, type UiFlow } from "@vibecode/deployers";
import { tr } from "@vibecode/studio-ui";
import { randomUUID } from "node:crypto";
import { type FlowFile, FLOW_ACTIONS, checkFlow, readFlows, saveFlow } from "../ui-testing/flow-file.ts";
import { buildSuggestPrompt, readSuggestions, suggestInstructions } from "../ui-testing/flow-suggest.ts";

/** One step as it is typed. Every field stays, so that trying another action loses nothing. */
export interface FormStep extends Readonly<Record<FlowField, string>> {
  readonly id: string;
  readonly action: FlowAction;
}

export interface FlowForm {
  /** The file that is changed, or the suggestion, or neither for a new test. */
  readonly slug: string;
  readonly draft: string;
  readonly title: string;
  readonly viewport: UiFlow["viewport"];
  readonly startPath: string;
  readonly spec: string;
  readonly steps: readonly FormStep[];
  readonly error: string;
}

export interface Draft {
  readonly id: string;
  readonly flow: UiFlow;
}

const newStep = (step: Partial<FlowStep> = {}): FormStep => ({ role: "button", name: "", value: "", text: "", path: "/", key: "Enter", action: "click", ...step, id: randomUUID().slice(0, 8) });

type WriteText = (instructions: string, prompt: string, signal: AbortSignal) => Promise<{ readonly text?: string; readonly error?: string; readonly cancelled?: boolean }>;

/** The tests of the open project: reading, writing by hand, and letting an AI suggest some. */
export class StudioFlows {
  readonly #changed: () => void;
  files: readonly FlowFile[] = [];
  open = "";
  form: FlowForm | null = null;
  /** What the AI suggested. It is not in the project until the user saves it. */
  drafts: readonly Draft[] = [];
  #asking: AbortController | null = null;

  constructor(changed: () => void) {
    this.#changed = changed;
  }

  get suggesting(): boolean {
    return this.#asking !== null;
  }

  look(root: string | undefined): void {
    this.files = root ? readFlows(root) : [];
    this.#changed();
  }

  edit(slug: string): void {
    const file = this.files.find((f) => f.slug === slug);
    if (file?.flow) this.#toForm(file.flow, { slug });
  }

  editDraft(id: string): void {
    const draft = this.drafts.find((d) => d.id === id);
    if (draft) this.#toForm(draft.flow, { draft: id });
  }

  create(): void {
    this.form = { slug: "", draft: "", title: "", viewport: "desktop", startPath: "/", spec: "", steps: [newStep(), newStep({ action: "expectText" })], error: "" };
    this.#changed();
  }

  #toForm({ title, viewport, startPath, spec = "", steps }: UiFlow, from: { slug?: string; draft?: string }): void {
    this.form = { slug: "", draft: "", ...from, title, viewport, startPath, spec, steps: steps.map(newStep), error: "" };
    this.#changed();
  }

  /** Takes over what is in the fields of the page. */
  fill(fields: Readonly<Record<string, unknown>>): void {
    if (!this.form) return;
    const text = (name: string, old: string): string => (typeof fields[name] === "string" ? fields[name] : old);
    const steps = this.form.steps.map((step): FormStep => {
      const action = text(`${step.id}.action`, step.action);
      const next = { ...step, action: FLOW_ACTIONS.find((a) => a === action) ?? step.action };
      for (const field of Object.values(FLOW_FIELDS).flat()) next[field] = text(`${step.id}.${field}`, step[field]);
      return next;
    });
    this.form = { ...this.form, title: text("title", this.form.title), viewport: text("viewport", this.form.viewport) === "mobile" ? "mobile" : "desktop", startPath: text("startPath", this.form.startPath), steps, error: "" };
    this.#changed();
  }

  changeStep(what: "add" | "remove" | "up", id: string): void {
    if (!this.form) return;
    const steps = [...this.form.steps];
    const at = steps.findIndex((step) => step.id === id);
    if (what === "add") steps.push(newStep());
    else if (at >= 0 && what === "remove") steps.splice(at, 1);
    else if (at > 0) steps.splice(at - 1, 2, steps[at], steps[at - 1]);
    this.form = { ...this.form, steps };
    this.#changed();
  }

  /** True when it is saved, or back among the suggestions. */
  saveForm(root: string): boolean {
    const { form } = this;
    if (!form) return false;
    try {
      const flow = checkFlow({
        title: form.title,
        viewport: form.viewport,
        startPath: form.startPath,
        ...(form.spec ? { spec: form.spec } : {}),
        steps: form.steps.map((step) => ({ action: step.action, ...Object.fromEntries(FLOW_FIELDS[step.action].map((field) => [field, step[field]])) })),
      });
      if (form.draft) this.drafts = this.drafts.map((draft) => (draft.id === form.draft ? { ...draft, flow } : draft));
      else this.open = saveFlow(root, flow, form.slug || undefined);
      this.form = null;
      this.look(root);
      return true;
    } catch (err) {
      this.form = { ...form, error: err instanceof Error ? err.message : String(err) };
      this.#changed();
      return false;
    }
  }

  closeForm(): void {
    this.form = null;
    this.#changed();
  }

  /** One request to the AI, only ever after a click. The result is why there is nothing, or "". */
  async suggest(root: string, wishes: readonly string[], writeText: WriteText): Promise<string> {
    if (this.#asking) return "";
    const asking = (this.#asking = new AbortController());
    this.#changed();
    try {
      const known = this.files.flatMap(({ flow }) => (flow ? [flow.title] : []));
      const { text, error, cancelled } = await writeText(suggestInstructions(), buildSuggestPrompt(root, wishes, known), asking.signal);
      if (cancelled || asking.signal.aborted) return "";
      if (error !== undefined || text === undefined) return tr`AI chưa đề xuất được: ${error ?? ""}`;
      this.drafts = readSuggestions(text).map((flow) => ({ id: randomUUID().slice(0, 8), flow }));
      return this.drafts.length > 0 ? "" : tr("AI không trả về kịch bản nào dùng được. Bạn có thể thử lại hoặc tự viết.");
    } finally {
      this.#asking = null;
      this.#changed();
    }
  }

  stopAsking(): void {
    this.#asking?.abort();
  }

  dropDraft(id: string): void {
    this.drafts = id ? this.drafts.filter((draft) => draft.id !== id) : [];
    this.#changed();
  }

  saveDrafts(root: string): void {
    try {
      for (const draft of this.drafts) {
        saveFlow(root, draft.flow);
        this.drafts = this.drafts.filter((d) => d !== draft);
      }
    } finally {
      this.look(root);
    }
  }
}
