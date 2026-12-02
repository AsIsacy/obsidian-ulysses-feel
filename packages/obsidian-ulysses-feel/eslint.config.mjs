import path from "node:path";
import tseslint from "typescript-eslint";
import { defineConfig } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";
import globals from "globals";

const pluginDir = import.meta.dirname;
const coreDir = path.resolve(pluginDir, "../cm6-ulysses-core");

export default defineConfig([
  ...obsidianmd.configs.recommended,
  {
    files: ["src/**/*.ts", "packages/obsidian-ulysses-feel/src/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: "./tsconfig.json",
        tsconfigRootDir: pluginDir,
      },
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ["packages/cm6-ulysses-core/src/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: "./tsconfig.json",
        tsconfigRootDir: coreDir,
      },
      globals: {
        ...globals.browser,
      },
    },
  },
]);
