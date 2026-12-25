import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("./webtest/ui/", import.meta.url)),
  publicDir: false,
  envDir: false,
  build: {
    outDir: fileURLToPath(new URL("./dist-web/", import.meta.url)),
    emptyOutDir: true,
    modulePreload: false,
    sourcemap: false,
  },
});
