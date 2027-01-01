import type { FlowStep, UiFlow } from "@vibecode/deployers";
import { VIEWPORTS } from "../agents/ui-check.ts";
import { FLOW_LIMITS } from "./flow-runner.ts";

/** Where the tests for Playwright go when the user does not say otherwise. */
export const PLAYWRIGHT_FILE = "tests/e2e/vibecode.spec.ts";

/** A text in the code. JSON is also JavaScript, and nothing in it can end the quotes. */
const quote = (text: string): string => JSON.stringify(text).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");

const TOGGLES = ["checkbox", "radio", "switch"];

function codeOf(step: FlowStep): string {
  const { role = "", name = "", value = "", text = "" } = step;
  const element = `page.getByRole(${quote(role)}, { name: ${quote(name)}, exact: true })`;
  const shown = `page.getByText(${quote(text)}).filter({ visible: true })`;
  switch (step.action) {
    case "goto":
      return `await page.goto(${quote(step.path ?? "/")});`;
    case "click":
      return `await ${element}.click();`;
    case "fill":
      return `await ${element}.fill(${quote(value)});`;
    case "select":
      return `await ${element}.selectOption({ label: ${quote(value)} });`;
    case "check":
      return `await ${element}.check();`;
    case "press":
      return `await page.keyboard.press(${quote(step.key ?? "")});`;
    case "expectText":
      return `await expect(${shown}.first()).toBeVisible();`;
    case "expectNoText":
      return `await expect(${shown}).toHaveCount(0);`;
    case "expectValue":
      if (TOGGLES.includes(role)) return `await expect(${element}).toBeChecked({ checked: ${value === "true"} });`;
      // A list has the value of the option that is chosen, and the test knows its text.
      if (role === "combobox") return `await expect(${element}.locator("option:checked")).toHaveText(${quote(value)});`;
      return `await expect(${element}).toHaveValue(${quote(value)});`;
  }
}

/** One file for Playwright Test with all flows in it. It needs `@playwright/test`, which the user installs when they want it. */
export function exportPlaywright(flows: readonly UiFlow[], origin: string): string {
  const tests = flows.map((flow) => {
    const { width, height } = VIEWPORTS[flow.viewport];
    const lines = [`await page.setViewportSize({ width: ${width}, height: ${height} });`, codeOf({ action: "goto", path: flow.startPath }), ...flow.steps.map(codeOf)];
    return `test(${quote(flow.title)}, async ({ page }) => {\n${lines.map((line) => `  ${line}`).join("\n")}\n});\n`;
  });
  return `// Made by Vibecode Studio from .vibecode/ui-flows. Exporting again replaces this file.
// Run it with: npm install -D @playwright/test, then npx playwright test
// Start the site first. BASE_URL says where it is.
import { expect as base, test } from "@playwright/test";

const expect = base.configure({ timeout: ${FLOW_LIMITS.stepMs} });
test.use({ baseURL: process.env.BASE_URL ?? ${quote(origin)}, actionTimeout: ${FLOW_LIMITS.stepMs}, reducedMotion: "reduce" });
test.setTimeout(${FLOW_LIMITS.flowMs});

${uniqueTitles(tests)}`;
}

/** Playwright refuses a file in which two tests have the same title. */
function uniqueTitles(tests: readonly string[]): string {
  const seen = new Map<string, number>();
  return tests
    .map((code) => {
      const title = code.slice(0, code.indexOf(", async"));
      const count = (seen.get(title) ?? 0) + 1;
      seen.set(title, count);
      return count === 1 ? code : code.replace(title, () => `${title.slice(0, -1)} (${count})"`);
    })
    .join("\n");
}
