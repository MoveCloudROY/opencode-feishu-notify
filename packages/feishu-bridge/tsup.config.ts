import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    "cli/opencode-bridge": "src/cli/opencode-bridge.ts"
  },
  outDir: "dist",
  clean: true,
  platform: "node",
  target: "node20",
  format: ["esm"],
  bundle: true,
  splitting: false,
  sourcemap: false,
  external: ["better-sqlite3", "bun", "bun:sqlite"],
  noExternal: ["@feishu-opencode/shared"]
});
