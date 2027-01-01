/** What the ready-made projects have in common. */

export type StarterLanguage = "vi" | "en";

/** What only the owner knows. It stands out on the page until it is filled in. */
export const blank = (text: string): string => `<mark>[${text}]</mark>`;

export const BASE_CSS = `:root {
  color-scheme: light dark;
  --bg: light-dark(#ffffff, #14161a);
  --soft: light-dark(#f3f5f8, #1e2127);
  --text: light-dark(#1c2230, #e8eaf0);
  --muted: light-dark(#5a6375, #a4acbc);
  --line: light-dark(#dfe3ea, #323743);
  --accent: light-dark(#1d5fd1, #7fb0ff);
  --on-accent: light-dark(#ffffff, #0d1626);
}
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; }

* { box-sizing: border-box; }
body { margin: 0; font: 17px/1.6 system-ui, sans-serif; background: var(--bg); color: var(--text); }
a { color: var(--accent); }
h1, h2, h3 { line-height: 1.2; text-wrap: balance; }
mark { background: light-dark(#fff0b3, #5b4a08); color: inherit; padding: 0 .25em; border-radius: 4px; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }

.wrap { max-width: 1040px; margin: 0 auto; padding: 0 20px; }
.top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; padding-block: 16px; }
.top strong { margin-right: auto; font-size: 1.1rem; }
.top a { color: inherit; text-decoration: none; }
.button { display: inline-block; padding: 10px 18px; border: 0; border-radius: 10px; background: var(--accent); color: var(--on-accent); font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
.quiet { padding: 6px 12px; border: 1px solid var(--line); border-radius: 10px; background: none; color: inherit; font: inherit; cursor: pointer; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 18px; }
.card { padding: 20px; border: 1px solid var(--line); border-radius: 14px; background: var(--soft); }
section { padding-block: 40px; }
footer { margin-top: 40px; padding-block: 24px; border-top: 1px solid var(--line); color: var(--muted); }
`;

export const GITIGNORE = "node_modules/\ndist/\n.env\n.env.*\n!.env.example\n.dev.vars\n.cloudflare/\n.vercel/\n.netlify/\n.DS_Store\n";

interface Page {
  readonly lang: StarterLanguage;
  readonly title: string;
  readonly description: string;
  readonly css: string;
  readonly script?: string;
  readonly body: string;
}

export const page = ({ lang, title, description, css, script, body }: Page): string => `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="stylesheet" href="${css}">${script ? `\n  <script src="${script}" defer></script>` : ""}
</head>
<body>
${body}
</body>
</html>
`;
