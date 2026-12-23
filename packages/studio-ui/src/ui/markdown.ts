export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function stripVibeFileBlocks(rawText: string): string {
  const matches = rawText.match(/<vibe-file\s+path=["'][^"']+["']\s*>[\s\S]*?<\/vibe-file>/gi) ?? [];
  const stripped = rawText
    .replace(/<vibe-file\s+path=["'][^"']+["']\s*>[\s\S]*?<\/vibe-file>/gi, "")
    .trim();

  if (!stripped && matches.length > 0) {
    return `Updated ${matches.length} file(s).`;
  }
  return stripped || rawText;
}

function formatInlineMarkdown(escapedLine: string): string {
  return escapedLine
    .replace(/`([^`]+)`/g, '<code class="vb-md-inline">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function renderMarkdownProse(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    if (trimmed.startsWith("### ")) {
      closeList();
      out.push(`<h4 class="vb-md-h">${formatInlineMarkdown(escapeHtml(trimmed.slice(4)))}</h4>`);
      continue;
    }
    if (trimmed.startsWith("## ")) {
      closeList();
      out.push(`<h3 class="vb-md-h">${formatInlineMarkdown(escapeHtml(trimmed.slice(3)))}</h3>`);
      continue;
    }
    if (/^(- |\* |\d+\. )/.test(trimmed)) {
      if (!inList) {
        out.push('<ul class="vb-md-list">');
        inList = true;
      }
      const itemText = trimmed.replace(/^(- |\* |\d+\. )/, "");
      out.push(`<li>${formatInlineMarkdown(escapeHtml(itemText))}</li>`);
      continue;
    }
    closeList();
    out.push(`<p class="vb-md-p">${formatInlineMarkdown(escapeHtml(trimmed))}</p>`);
  }

  closeList();
  return out.join("");
}

export function renderRichChatMarkdown(rawText: string): string {
  const cleaned = stripVibeFileBlocks(rawText);
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  const parts: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      parts.push(renderMarkdownProse(cleaned.slice(lastIndex, match.index)));
    }
    const lang = escapeHtml(match[1] || "code");
    const code = escapeHtml(match[2].replace(/\n$/, ""));
    parts.push(
      `<div class="vb-md-codeblock">
        <div class="vb-md-codehead">
          <span>${lang}</span>
          <button type="button" class="vb-md-copy" data-copy-code="${code}">Copy</button>
        </div>
        <pre><code>${code}</code></pre>
      </div>`,
    );
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < cleaned.length) {
    parts.push(renderMarkdownProse(cleaned.slice(lastIndex)));
  }

  return parts.join("") || `<p class="vb-md-p">${escapeHtml(cleaned)}</p>`;
}
