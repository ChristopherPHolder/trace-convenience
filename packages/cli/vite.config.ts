import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/cli.ts"],
    platform: "node",
    // trace-core's workspace exports point at its TypeScript source, which
    // Node cannot load, so it is bundled in. The canvas and GIF encoder stay
    // dependencies.
    noExternal: ["@trace-convenience/trace-core"],
  },
});
