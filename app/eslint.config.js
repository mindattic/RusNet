import kit from "@mindattic/electron-build/eslint";
import jsxA11y from "eslint-plugin-jsx-a11y";
import { defineConfig } from "eslint/config";

/** The kit's config; main and preload are type-checked with tsconfig.node.json, the renderer with tsconfig.json. */
export default defineConfig(
  kit,
  {
    files: ["**/*.{jsx,tsx}"],
    extends: [jsxA11y.flatConfigs.recommended],
    // The default depth (2) misses the slider labels, whose text sits one element deeper.
    rules: { "jsx-a11y/label-has-associated-control": ["error", { depth: 3 }] },
  },
  {
    files: ["src/main/**/*.ts", "src/preload/**/*.ts"],
    languageOptions: {
      parserOptions: { projectService: false, project: "./tsconfig.node.json", tsconfigRootDir: import.meta.dirname },
    },
  },
);
