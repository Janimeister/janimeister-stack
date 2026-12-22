import js from "@eslint/js";
import tseslint from "typescript-eslint";
export default [
  {
    ignores: [
      "dist/**",
      ".wrangler/**",
      ".cloudflare/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["scripts/*.mjs", "tests/*.mjs"],
    languageOptions: { globals: { console: "readonly", URL: "readonly" } },
  },
];
