import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // A leading underscore says "taken out on purpose".
  { rules: { "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }] } },
  // The one from Next asks the server for every link on screen. Ours waits until somebody goes for it.
  { files: ["src/**"], ignores: ["src/ui/link.tsx"], rules: { "no-restricted-imports": ["error", { paths: [{ name: "next/link", message: "Use @/ui/link." }] }] } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "dist/**",
    ".data/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
