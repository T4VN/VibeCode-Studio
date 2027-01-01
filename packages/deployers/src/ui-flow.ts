/** A test of a page, written down step by step. It runs in a hidden browser without any AI. */

export type FlowAction = "goto" | "click" | "fill" | "select" | "check" | "press" | "expectText" | "expectNoText" | "expectValue";
export type FlowField = "role" | "name" | "value" | "text" | "path" | "key";

export interface FlowStep {
  readonly action: FlowAction;
  readonly role?: string;
  readonly name?: string;
  readonly value?: string;
  readonly text?: string;
  readonly path?: string;
  readonly key?: string;
}

export interface UiFlow {
  readonly title: string;
  readonly viewport: "mobile" | "desktop";
  readonly startPath: string;
  /** The requirement that this is a test of, such as `checkout#R1`. */
  readonly spec?: string;
  readonly steps: readonly FlowStep[];
}

export const UI_FLOW_DIR = ".vibecode/ui-flows";

/** What a step needs, in the order in which it is written. */
export const FLOW_FIELDS: Readonly<Record<FlowAction, readonly FlowField[]>> = {
  goto: ["path"],
  click: ["role", "name"],
  fill: ["role", "name", "value"],
  select: ["role", "name", "value"],
  check: ["role", "name"],
  press: ["key"],
  expectText: ["text"],
  expectNoText: ["text"],
  expectValue: ["role", "name", "value"],
};

/** The file of a flow. Every text is in double quotes, so nothing in it can mean anything else. */
export function formatUiFlow(flow: UiFlow): string {
  const line = (key: string, value: string): string => `${key}: ${JSON.stringify(value)}`;
  return [
    line("title", flow.title),
    `viewport: ${flow.viewport}`,
    line("startPath", flow.startPath),
    ...(flow.spec ? [line("spec", flow.spec)] : []),
    "steps:",
    ...flow.steps.flatMap((step) => [`  - action: ${step.action}`, ...FLOW_FIELDS[step.action].map((field) => `    ${line(field, step[field] ?? "")}`)]),
    "",
  ].join("\n");
}
