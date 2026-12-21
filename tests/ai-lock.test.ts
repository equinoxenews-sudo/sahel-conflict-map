import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// Verrou de la couche IA (consigne « fournisseur interchangeable », §2) : seuls les fichiers de lib/ai/adapters/ connaissent
// une adresse, un en-tête ou un SDK de fournisseur. Tout le reste passe par lib/ai. Changer de fournisseur doit rester une affaire de configuration.
const ROOT = path.resolve(import.meta.dirname, "..");
const SKIPPED_DIRS = new Set(["node_modules", ".next", ".git", ".claude", "data", "public", "tests", "docs"]);
const ADAPTERS_DIR = path.join(ROOT, "lib", "ai", "adapters");
// La configuration d'ESLint nomme les SDK interdits : c'est elle qui les interdit.
const SKIPPED_FILES = new Set(["eslint.config.mjs"]);
const FORBIDDEN: { pattern: RegExp; why: string }[] = [
  { pattern: /api\.anthropic\.com/, why: "adresse de l'API Anthropic" },
  { pattern: /api\.openai\.com/, why: "adresse de l'API OpenAI" },
  { pattern: /api\.mistral\.ai/, why: "adresse de l'API Mistral" },
  { pattern: /openrouter\.ai/, why: "OpenRouter est réservé aux tests (hors du dépôt)" },
  { pattern: /anthropic-version/, why: "en-tête propre à Anthropic" },
  { pattern: /@anthropic-ai\/sdk|@mistralai\/|from ["']openai["']|require\(["']openai["']\)/, why: "SDK de fournisseur" },
];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) out.push(...sourceFiles(path.join(dir, entry.name)));
    } else if (/\.(ts|tsx|mjs|js|cjs)$/.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

test("aucune adresse, en-tête ni SDK de fournisseur IA hors de lib/ai/adapters/", () => {
  const violations: string[] = [];
  for (const file of sourceFiles(ROOT)) {
    if (file.startsWith(ADAPTERS_DIR + path.sep) || SKIPPED_FILES.has(path.relative(ROOT, file))) continue;
    const text = fs.readFileSync(file, "utf8");
    for (const { pattern, why } of FORBIDDEN) {
      if (pattern.test(text)) violations.push(`${path.relative(ROOT, file)} : ${why}`);
    }
  }
  assert.deepEqual(violations, [], "Passer par lib/ai (generate, generateWithTools, openMessageStream) ou ajouter un adaptateur dans lib/ai/adapters/.");
});

test("le verrou voit bien l'adaptateur Anthropic (le test ne passe pas à vide)", () => {
  const adapter = fs.readFileSync(path.join(ADAPTERS_DIR, "anthropic.ts"), "utf8");
  assert.match(adapter, /api\.anthropic\.com/);
  assert.ok(sourceFiles(ROOT).some((file) => file.endsWith(path.join("lib", "synthesizeBriefs.ts"))));
});
