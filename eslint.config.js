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
    files: ["src/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["zod", "**/shared/contracts"],
              allowTypeImports: true,
              message:
                "Import only types here. The Worker validates input, and Zod would slow down the first page.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["scripts/*.mjs", "tests/*.mjs"],
    languageOptions: { globals: { console: "readonly", URL: "readonly" } },
  },
];
