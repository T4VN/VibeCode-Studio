import { createStudioApp } from "@vibecode/studio-ui";

const root = document.getElementById("app");
if (!root) {
  throw new Error("Missing #app mount element.");
}

function resolveSdkApiBaseUrl(): string {
  const configured = (
    import.meta as unknown as { env?: { VITE_SDK_API_BASE_URL?: string } }
  ).env?.VITE_SDK_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const host = window.location.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1") {
    return "";
  }
  return "https://api.sdk.io.vn";
}

createStudioApp({
  root,
  edition: "web",
  apiBaseUrl: resolveSdkApiBaseUrl(),
  accountOrigin: "https://account.t4vn.com",
  clientId: "vibecode-web",
  editorFactoryLoader: () =>
    import("./monaco-web-driver.ts").then((m) => m.createMonacoWebEditorFactory()),
});
