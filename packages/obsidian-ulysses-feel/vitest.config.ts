import path from "node:path";
import { defineConfig } from "vitest/config";

const pkgDir = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      obsidian: path.resolve(pkgDir, "test/obsidian-mock.ts"),
      "@writer/cm6-ulysses-core": path.resolve(pkgDir, "../cm6-ulysses-core/src/index.ts"),
    },
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.ts"],
  },
});
