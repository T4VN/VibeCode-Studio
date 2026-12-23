import type { VirtualFile } from "../types.ts";

function normalizeRoute(route: string): string {
  const clean = route.split("?")[0].split("#")[0].trim();
  if (!clean || clean === "/") return "index.html";
  const trimmed = clean.replace(/^\/+/, "").replace(/\/+$/, "");
  if (trimmed.endsWith(".html") || trimmed.endsWith(".xml") || trimmed.endsWith(".txt")) {
    return trimmed;
  }
  return `${trimmed}.html`;
}

function findHtmlFile(files: readonly VirtualFile[], activeRoute: string): VirtualFile | undefined {
  const target = normalizeRoute(activeRoute).toLowerCase();
  const map = new Map<string, VirtualFile>();
  for (const file of files) {
    map.set(file.path.replace(/^\/+/, "").toLowerCase(), file);
  }

  return (
    map.get(target) ??
    map.get(`src/public/${target}`) ??
    map.get(target.replace(/\.html$/, "/index.html")) ??
    map.get("index.html") ??
    map.get("src/public/index.html")
  );
}

function inlineStaticAssets(html: string, files: readonly VirtualFile[]): string {
  const assetMap = new Map<string, string>();
  for (const f of files) {
    const key = f.path.replace(/^\/+/, "").replace(/^src\/public\//, "");
    assetMap.set(key, f.content);
  }

  // Inline local <link rel="stylesheet" href="...">
  let out = html.replace(
    /<link\s+[^>]*rel=["']stylesheet["'][^>]*href=["']\/?([^"']+)["'][^>]*>/gi,
    (full, href: string) => {
      const css = assetMap.get(href.replace(/^\/+/, ""));
      return css ? `<style>${css}</style>` : full;
    },
  );

  // Inline local <img src="/...svg"> as data URIs for srcdoc preview
  out = out.replace(
    /(<img\b[^>]*\bsrc=["'])\/?([^"']+\.svg)(["'][^>]*>)/gi,
    (full, pre: string, src: string, post: string) => {
      const svg = assetMap.get(src.replace(/^\/+/, ""));
      if (!svg) return full;
      const encoded = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
      return `${pre}${encoded}${post}`;
    },
  );

  return out;
}

export const PREVIEW_NAV_SCRIPT =
  '(function(){var ve=false;function post(m){try{window.parent.postMessage(m,"*");}catch(_){}}["log","warn","error"].forEach(function(lv){var orig=console[lv];console[lv]=function(){var args=Array.prototype.slice.call(arguments).map(function(a){try{return typeof a==="string"?a:JSON.stringify(a);}catch(_){return String(a);}}).join(" ");post({type:"vibecode:console",level:lv,text:args});if(orig)orig.apply(console,arguments);};});window.addEventListener("error",function(ev){post({type:"vibecode:console",level:"error",text:String(ev.message||"Script error")});});window.addEventListener("unhandledrejection",function(ev){post({type:"vibecode:console",level:"error",text:String(ev.reason||"Unhandled rejection")});});window.addEventListener("message",function(ev){var d=ev.data;if(d&&d.type==="vibecode:visual-edit"){ve=!!d.enabled;document.body.style.cursor=ve?"text":"";if(!ve){var eds=document.querySelectorAll("[data-vc-edit]");for(var i=0;i<eds.length;i++){eds[i].removeAttribute("contenteditable");eds[i].removeAttribute("data-vc-edit");eds[i].style.outline="";}}}});var SEL="h1,h2,h3,h4,p,a,button,span,li,label";function emitEdit(el){var tag=el.tagName.toLowerCase();var all=document.querySelectorAll(tag);var idx=Array.prototype.indexOf.call(all,el);post({type:"vibecode:visual-text",tag:tag,index:idx,text:el.textContent||""});}document.addEventListener("click",function(e){if(ve){var ed=e.target&&e.target.closest?e.target.closest(SEL):null;if(ed){e.preventDefault();e.stopPropagation();ed.setAttribute("contenteditable","true");ed.setAttribute("data-vc-edit","1");ed.style.outline="2px dashed #38bdf8";ed.focus();if(!ed._vcBound){ed._vcBound=true;ed.addEventListener("input",function(){emitEdit(ed);});ed.addEventListener("blur",function(){ed.style.outline="";emitEdit(ed);});}return;}}var t=e.target;while(t&&t.tagName!=="A")t=t.parentElement;if(!t)return;var h=t.getAttribute("href");if(!h||h.startsWith("http://")||h.startsWith("https://")||h.startsWith("mailto:")||h.startsWith("#"))return;e.preventDefault();post({type:"vibecode:navigate",href:h});});})();';

export const PREVIEW_NAV_SCRIPT_CSP_HASH =
  "'sha256-9jzCm++nrlSPY8y2oXpwkt1xmnbIWHm3d0tRABIwVj4='";

export function buildSandboxedPreviewHtml(
  files: readonly VirtualFile[],
  activeRoute = "/",
): string {
  const file = findHtmlFile(files, activeRoute);
  if (!file) {
    return `<!DOCTYPE html><html lang="vi"><body style="font-family:system-ui,sans-serif;padding:2rem;color:#374151;"><h1>Chưa có index.html</h1><p>Hãy chọn mẫu hoặc yêu cầu AI tạo giao diện để xem trước.</p></body></html>`;
  }

  const inlined = inlineStaticAssets(file.content, files);
  const navScript = `<script>${PREVIEW_NAV_SCRIPT}</script>`;

  if (/<\/body>/i.test(inlined)) {
    return inlined.replace(/<\/body>/i, `${navScript}</body>`);
  }
  return `${inlined}${navScript}`;
}

export interface PreviewCallbacks {
  onNavigate?: (route: string) => void;
  onConsole?: (entry: { level: string; text: string }) => void;
  onVisualTextEdit?: (edit: { tag: string; index: number; text: string }) => void;
}

export interface MountedPreview {
  update(files: readonly VirtualFile[], activeRoute: string, force?: boolean): void;
  setVisualEdit?(enabled: boolean): void;
  destroy(): void;
}

export function mountPreviewIframe(
  container: HTMLElement,
  onNavigateOrCallbacks?: ((route: string) => void) | PreviewCallbacks,
): MountedPreview {
  const callbacks: PreviewCallbacks =
    typeof onNavigateOrCallbacks === "function"
      ? { onNavigate: onNavigateOrCallbacks }
      : (onNavigateOrCallbacks ?? {});

  container.innerHTML = "";
  let visualEditEnabled = false;

  const createIframe = (): HTMLIFrameElement => {
    const el = document.createElement("iframe");
    // Strictly sandbox="allow-scripts" WITHOUT allow-same-origin so previewed AI code cannot read BYOK keys.
    el.setAttribute("sandbox", "allow-scripts");
    el.setAttribute("title", "Vibecode Live Preview");
    el.style.width = "100%";
    el.style.height = "100%";
    el.style.flex = "1 1 auto";
    el.style.border = "0";
    el.style.background = "#0f172a";
    if (typeof el.addEventListener === "function") {
      el.addEventListener("load", () => {
        if (visualEditEnabled) {
          el.contentWindow?.postMessage({ type: "vibecode:visual-edit", enabled: true }, "*");
        }
      });
    }
    return el;
  };

  let iframe = createIframe();
  container.appendChild(iframe);

  const handleMessage = (event: MessageEvent) => {
    if (event.source !== iframe.contentWindow) return;
    const data = event.data as {
      type?: string;
      href?: string;
      level?: string;
      text?: string;
      tag?: string;
      index?: number;
    } | null;
    if (!data?.type) return;

    if (data.type === "vibecode:navigate" && typeof data.href === "string") {
      callbacks.onNavigate?.(data.href);
    } else if (data.type === "vibecode:console" && typeof data.text === "string") {
      callbacks.onConsole?.({
        level: typeof data.level === "string" ? data.level : "log",
        text: data.text,
      });
    } else if (
      data.type === "vibecode:visual-text" &&
      typeof data.tag === "string" &&
      typeof data.index === "number" &&
      typeof data.text === "string"
    ) {
      callbacks.onVisualTextEdit?.({
        tag: data.tag,
        index: data.index,
        text: data.text,
      });
    }
  };
  window.addEventListener("message", handleMessage);

  return {
    update(files: readonly VirtualFile[], activeRoute: string, force = false) {
      const html = buildSandboxedPreviewHtml(files, activeRoute);
      if (force || iframe.srcdoc === html) {
        const nextIframe = createIframe();
        nextIframe.srcdoc = html;
        if (typeof iframe.replaceWith === "function") {
          iframe.replaceWith(nextIframe);
        } else {
          container.innerHTML = "";
          container.appendChild(nextIframe);
        }
        iframe = nextIframe;
        return;
      }
      iframe.srcdoc = html;
    },
    setVisualEdit(enabled: boolean) {
      visualEditEnabled = enabled;
      iframe.contentWindow?.postMessage({ type: "vibecode:visual-edit", enabled }, "*");
    },
    destroy() {
      window.removeEventListener("message", handleMessage);
      iframe.remove();
    },
  };
}
