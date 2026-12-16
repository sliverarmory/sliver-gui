import { resolve } from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

import { monacoCspPlugin } from "./scripts/monacoCspPlugin.mjs";
import { ghosttyAppearancePlugin } from "./scripts/ghosttyAppearancePlugin.mjs";
import { cssInvalidationPlugin } from "./scripts/cssInvalidationPlugin.mjs";

export default defineConfig({
  main: {
    build: {
      externalizeDeps: {
        // Bundle sliver-script into Electron main's runtime graph so packaged
        // applications do not load it as a separate installed npm module.
        exclude: [
          "sliver-script",
          "@bufbuild/protobuf",
          "@grpc/grpc-js",
          "nice-grpc",
          "nice-grpc-common",
          "rxjs",
        ],
      },
      outDir: resolve("dist/main"),
      sourcemap: false,
      rolldownOptions: {
        input: resolve("src/main/index.ts"),
      },
    },
  },
  preload: {
    build: {
      // Sandboxed preloads cannot require shared chunks or npm packages.
      externalizeDeps: false,
      isolatedEntries: true,
      outDir: resolve("dist/preload"),
      sourcemap: false,
      rolldownOptions: {
        input: {
          index: resolve("src/preload/index.ts"),
          navigation: resolve("src/preload/navigation.ts"),
          "cloud-deployment": resolve("src/preload/cloud-deployment.ts"),
          network: resolve("src/preload/network.ts"),
          armory: resolve("src/preload/armory.ts"),
          ssh: resolve("src/preload/ssh.ts"),
          rdp: resolve("src/preload/rdp.ts"),
          "text-editor": resolve("src/preload/text-editor.ts"),
        },
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs",
        },
      },
    },
  },
  renderer: {
    root: resolve("src/renderer"),
    plugins: [monacoCspPlugin(), ghosttyAppearancePlugin(), react(), tailwindcss(), cssInvalidationPlugin()],
    resolve: {
      // React Flow imports the compatibility runtime's memo cache. React 19 provides it directly.
      alias: [{ find: /^react-compiler-runtime$/, replacement: "react/compiler-runtime" }],
    },
    // Preserve Monaco's source seams for the strict-CSP transform in dev too.
    optimizeDeps: { exclude: ["monaco-editor", "ghostty-web"] },
    worker: { format: "es" },
    build: {
      outDir: resolve("dist/renderer"),
      sourcemap: false,
      rolldownOptions: {
        input: resolve("src/renderer/index.html"),
      },
    },
  },
});
