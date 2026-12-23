import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [cloudflare()],
  resolve: {
    alias: {
      "@vibecode/studio-ui": fileURLToPath(
        new URL("../../packages/studio-ui/src/index.ts", import.meta.url),
      ),
      "@vibecode/deployers": fileURLToPath(
        new URL("../../packages/deployers/src/index.ts", import.meta.url),
      ),
    },
  },
});
