import { AGENTS_TEAM_TEXTS_EN } from "./texts-en/agents-team.ts";
import { COMMANDS_TEXTS_EN } from "./texts-en/commands.ts";
import { CORE_UI_TEXTS_EN } from "./texts-en/core-ui.ts";
import { DEPLOY_WEB_TEXTS_EN } from "./texts-en/deploy-web.ts";
import { N8N_FDE_TEXTS_EN } from "./texts-en/n8n-fde.ts";
import { SPECS_MEMORY_TEXTS_EN } from "./texts-en/specs-memory.ts";
import { STUDIO_TEXTS_EN } from "./texts-en/studio.ts";

/** One file for each part of the app. A text is in one of them only; tests/ui-language.test.ts checks it. */
export const PARTIAL_CATALOGS: readonly Readonly<Record<string, string>>[] = [
  AGENTS_TEAM_TEXTS_EN,
  COMMANDS_TEXTS_EN,
  CORE_UI_TEXTS_EN,
  DEPLOY_WEB_TEXTS_EN,
  N8N_FDE_TEXTS_EN,
  SPECS_MEMORY_TEXTS_EN,
  STUDIO_TEXTS_EN,
];

/** English version of every text that goes through tr(). The key is the Vietnamese text in the code. */
export const ENGLISH_TEXTS: Readonly<Record<string, string>> = Object.assign({}, ...PARTIAL_CATALOGS);
