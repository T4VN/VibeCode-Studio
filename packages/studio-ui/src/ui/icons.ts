export function renderFileTypeBadge(filePath: string): string {
  const ext = (filePath.split(".").pop() ?? "txt").toUpperCase();
  const label = ext.length > 4 ? ext.slice(0, 4) : ext;
  const palette: Record<string, string> = {
    HTML: "#e34c26",
    CSS: "#264de4",
    TS: "#3178c6",
    JS: "#f0db4f",
    JSON: "#eab308",
    MD: "#60a5fa",
    SVG: "#fb923c",
    XML: "#34d399",
  };
  const color = palette[label] ?? "#94a3b8";
  return `<span class="vb-file-badge" style="--vb-badge-color:${color};">${label}</span>`;
}
