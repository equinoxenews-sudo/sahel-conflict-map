import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  // Couche IA (21/12/2026) : seuls les adaptateurs de lib/ai/adapters/ peuvent importer le SDK d'un fournisseur.
  // Le reste du code passe par lib/ai ; tests/ai-lock.test.ts vérifie aussi les adresses d'API écrites en clair.
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs}"],
    ignores: ["lib/ai/adapters/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@anthropic-ai/sdk", message: "Passer par lib/ai (adaptateurs dans lib/ai/adapters/)." },
            { name: "openai", message: "Passer par lib/ai (adaptateurs dans lib/ai/adapters/)." },
          ],
          patterns: [
            { group: ["@anthropic-ai/*", "@mistralai/*", "openai/*"], message: "Passer par lib/ai (adaptateurs dans lib/ai/adapters/)." },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
