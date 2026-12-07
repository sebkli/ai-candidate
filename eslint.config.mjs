import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: { "@typescript-eslint/no-unused-vars": ["error", { args: "all" }] },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    rules: { "no-undef": "error", "no-unreachable": "error" },
  },
  globalIgnores([
    ".netlify/**",
    "coverage/**",
    "test-results/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
