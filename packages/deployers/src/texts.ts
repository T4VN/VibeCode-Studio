import { ENGLISH_TEXTS } from "./texts-en.ts";

let currentLanguage: () => "vi" | "en" = () => "vi";

/** The extension tells here which language the user chose. It is asked again for every text. */
export function setUiLanguageSource(source: () => "vi" | "en"): void {
  currentLanguage = source;
}

export const uiLanguage = (): "vi" | "en" => currentLanguage();

/**
 * A text for the user, in the chosen language. The Vietnamese text in the code is the key of its
 * English version in texts-en.ts, where the values are written as {0}, {1}...
 * Call it where the text is shown. In a constant it would keep the language of the start.
 */
export function tr(text: string | TemplateStringsArray, ...values: readonly unknown[]): string {
  const key = typeof text === "string" ? text : text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  const shown = currentLanguage() === "en" ? (ENGLISH_TEXTS[key] ?? key) : key;
  return typeof text === "string" ? shown : shown.replace(/\{(\d+)\}/g, (_all, i: string) => String(values[Number(i)]));
}
