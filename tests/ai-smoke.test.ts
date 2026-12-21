// Test de fumée réel, UN par fournisseur (consigne « fournisseur interchangeable », §10). Désactivé par défaut : il appelle les vraies API
// (quelques centièmes de centime) et exige les clés dans l'environnement. Lancement à la main :
//   AI_SMOKE=1 OPENAI_API_KEY=… MISTRAL_API_KEY=… ANTHROPIC_API_KEY=… npx tsx --test tests/ai-smoke.test.ts
// Les clés sont créées et placées par Nicolas ; elles ne sont jamais écrites dans le dépôt. Une clé absente ignore simplement le test du fournisseur.
import assert from "node:assert/strict";
import test from "node:test";
import { generate, type GenerateRequest } from "../lib/ai";

const enabled = process.env.AI_SMOKE === "1";
const request = (apiKey: string, model: string): GenerateRequest => ({
  task: "essai",
  dataClass: "public",
  apiKey,
  model,
  maxOutputTokens: 300,
  reasoning: "off",
  output: { kind: "json" },
  messages: [{ role: "user", content: 'Réponds uniquement par un JSON {"gravite": n} (n de 1 à 4) pour : « Frappes sur le sud du Liban, 12 morts ». Réponse en JSON.' }],
});

const providers: { name: string; key: string | undefined; model: string }[] = [
  { name: "Anthropic", key: process.env.ANTHROPIC_API_KEY, model: process.env.AI_SMOKE_ANTHROPIC_MODEL ?? "anthropic:claude-haiku-5-5" },
  { name: "OpenAI", key: process.env.OPENAI_API_KEY, model: process.env.AI_SMOKE_OPENAI_MODEL ?? "openai:gpt-6-luna" },
  { name: "Mistral", key: process.env.MISTRAL_API_KEY, model: process.env.AI_SMOKE_MISTRAL_MODEL ?? "mistral:mistral-small-2603" },
];

for (const provider of providers) {
  test(`fumée réelle — ${provider.name}`, { skip: !enabled ? "AI_SMOKE=1 requis" : !provider.key ? "clé absente" : false }, async () => {
    const result = await generate(request(provider.key as string, provider.model));
    assert.equal(result.finishReason, "stop", `réponse coupée ou refusée : ${result.text.slice(0, 80)}`);
    const parsed = JSON.parse(result.text) as { gravite?: number };
    assert.ok(typeof parsed.gravite === "number");
    assert.ok(result.usage.inputTokens > 0 && result.usage.outputTokens > 0);
    assert.ok(result.costUsd > 0 && result.costUsd < 0.01);
  });
}
