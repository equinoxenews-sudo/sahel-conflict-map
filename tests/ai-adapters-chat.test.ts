import assert from "node:assert/strict";
import test from "node:test";
import { pricingFromEnv } from "../lib/aiBudget";
import { generate, ProviderCallError, type GenerateRequest } from "../lib/ai";
import { lowestOpenAiEffort } from "../lib/ai/adapters/openai";
import { mistralReasoning } from "../lib/ai/adapters/mistral";
import { contentText } from "../lib/ai/adapters/chatCompletions";

const base: GenerateRequest = {
  task: "essai",
  dataClass: "public",
  apiKey: "cle-de-test",
  model: "openai:gpt-6-luna",
  maxOutputTokens: 500,
  messages: [{ role: "user", content: "Bonjour" }],
};

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
function fakeApi(t: { mock: { method: (obj: object, name: string, impl: (...args: never[]) => unknown) => unknown } }, replies: Response[]) {
  const sent: Sent[] = [];
  t.mock.method(globalThis, "fetch", (async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const next = replies.shift();
    if (!next) throw new Error("plus de réponse prévue");
    return next;
  }) as never);
  return sent;
}
const chat = (content: unknown, extra: Record<string, unknown> = {}, usage: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      id: "chatcmpl-1",
      choices: [{ message: { content }, finish_reason: "stop", ...extra }],
      usage: { prompt_tokens: 1000, completion_tokens: 200, ...usage },
    }),
    { status: 200, headers: { "x-request-id": "req_openai_1" } },
  );
const failure = (status: number, error: Record<string, unknown>, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error }), { status, headers });

test("OpenAI : requête Chat Completions (adresse, authentification, max_completion_tokens, rôle developer), réponse, jetons, coût", async (t) => {
  const sent = fakeApi(t, [chat("Réponse", {}, { prompt_tokens_details: { cached_tokens: 400 } })]);
  const result = await generate({ ...base, system: "Consigne" });
  assert.equal(sent[0].url, "https://api.openai.com/v1/chat/completions");
  assert.equal(sent[0].headers.authorization, "Bearer cle-de-test");
  assert.deepEqual(sent[0].body, {
    model: "gpt-6-luna",
    max_completion_tokens: 500,
    messages: [{ role: "developer", content: "Consigne" }, { role: "user", content: "Bonjour" }],
  });
  assert.equal(result.text, "Réponse");
  assert.deepEqual(result.usage, { inputTokens: 1000, outputTokens: 200, webSearches: 0, cacheReadTokens: 400, cacheWriteTokens: 0 });
  // GPT-6 Luna : 0,10 $ en entrée, 0,50 $ en sortie par million (le cache n'est pas déduit : estimation prudente).
  assert.ok(Math.abs(result.costUsd - (1000 * 0.1 + 200 * 0.5) / 1e6) < 1e-12);
  assert.deepEqual(result.route, { provider: "openai", model: "gpt-6-luna" });
  assert.equal(result.providerRequestId, "req_openai_1");
  assert.equal(result.finishReason, "stop");
});

test("OpenAI : « off » envoie le niveau le plus bas permis (none pour Luna et Terra, low pour Astra et Sol) ; absent = rien", async (t) => {
  const sent = fakeApi(t, [chat("a"), chat("b"), chat("c"), chat("d")]);
  await generate({ ...base, reasoning: "off" });
  await generate({ ...base, model: "openai:gpt-6.3-astra", reasoning: "off" });
  await generate({ ...base, reasoning: "high" });
  await generate(base);
  assert.equal(sent[0].body.reasoning_effort, "none");
  assert.equal(sent[1].body.reasoning_effort, "low");
  assert.equal(sent[2].body.reasoning_effort, "high");
  assert.equal("reasoning_effort" in sent[3].body, false);
  assert.equal(lowestOpenAiEffort("gpt-6.1-terra"), "none");
  assert.equal(lowestOpenAiEffort("gpt-6.2-sol"), "low");
  assert.equal(lowestOpenAiEffort("gpt-5.4-mini"), "low");
});

test("OpenAI : mode JSON, température seulement si demandée ; limite atteinte, refus et filtre de contenu sont distingués", async (t) => {
  const sent = fakeApi(t, [
    chat("{}", { finish_reason: "length" }),
    new Response(JSON.stringify({ choices: [{ message: { content: null, refusal: "Je ne peux pas." }, finish_reason: "stop" }], usage: {} }), { status: 200 }),
    chat("", { finish_reason: "content_filter" }),
  ]);
  const length = await generate({ ...base, output: { kind: "json" }, temperature: 0.2 });
  assert.deepEqual(sent[0].body.response_format, { type: "json_object" });
  assert.equal(sent[0].body.temperature, 0.2);
  assert.equal(length.finishReason, "length");
  const refused = await generate(base);
  assert.equal(refused.finishReason, "error");
  assert.equal(refused.refusal, "Je ne peux pas.");
  assert.equal(refused.text, "");
  assert.equal((await generate(base)).finishReason, "error");
  assert.equal("temperature" in sent[1].body, false);
  assert.equal("response_format" in sent[1].body, false);
});

test("erreurs : requête invalide et quota épuisé ne sont jamais retentés ; le message nomme le code", async (t) => {
  const sent = fakeApi(t, [
    failure(400, { code: "unsupported_value", type: "invalid_request_error", message: "reasoning_effort none non pris en charge" }),
    failure(429, { code: "insufficient_quota", type: "insufficient_quota", message: "You exceeded your current quota" }),
  ]);
  await assert.rejects(generate(base), (error: unknown) => {
    assert.ok(error instanceof ProviderCallError);
    assert.equal(error.message, "API OpenAI : 400 (unsupported_value)");
    assert.deepEqual([error.provider, error.status, error.kind], ["openai", 400, "other"]);
    return true;
  });
  await assert.rejects(generate(base), /API OpenAI : 429 \(insufficient_quota\) — plafond de dépenses ou crédit épuisé/);
  assert.equal(sent.length, 2);
});

test("erreurs : 429 de débit (retry-after-ms) et 503 sont retentés après une pause, avec avis à onRetry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = fakeApi(t, [
    failure(429, { code: "rate_limit_exceeded", type: "rate_limit_error", message: "Rate limit reached" }, { "retry-after-ms": "1500" }),
    failure(503, { code: "server_is_overloaded", type: "service_unavailable_error", message: "Overloaded" }),
    chat("enfin"),
  ]);
  const retries: [number, string, number][] = [];
  const pending = generate({ ...base, onRetry: (status, kind, pause) => retries.push([status, kind, pause]) });
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(30_000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(60_000);
  assert.equal((await pending).text, "enfin");
  assert.equal(sent.length, 3);
  assert.deepEqual(retries.map(([status, kind]) => [status, kind]), [[429, "rate_limited"], [503, "overloaded"]]);
  assert.ok(retries[0][2] >= 1500);
});

test("Mistral : adresse, max_tokens, rôle system, réflexion « none » sur Small 4, texte seul quand la réponse a des morceaux de réflexion", async (t) => {
  const thinking = chat([
    { type: "thinking", thinking: [{ type: "text", text: "je réfléchis" }] },
    { type: "text", text: "Voici " },
    { type: "text", text: "la réponse" },
  ]);
  const sent = fakeApi(t, [chat("ok", {}, { prompt_tokens: 100, completion_tokens: 10 }), thinking]);
  const result = await generate({ ...base, model: "mistral:mistral-small-2603", system: "Consigne", reasoning: "off" });
  assert.equal(sent[0].url, "https://api.mistral.ai/v1/chat/completions");
  assert.equal(sent[0].headers.authorization, "Bearer cle-de-test");
  assert.deepEqual(sent[0].body, {
    model: "mistral-small-2603",
    max_tokens: 500,
    reasoning_effort: "none",
    messages: [{ role: "system", content: "Consigne" }, { role: "user", content: "Bonjour" }],
  });
  assert.deepEqual(result.route, { provider: "mistral", model: "mistral-small-2603" });
  // Mistral Small 4 : 0,15 $ en entrée, 0,60 $ en sortie par million.
  assert.ok(Math.abs(result.costUsd - (100 * 0.15 + 10 * 0.6) / 1e6) < 1e-12);
  const withThinking = await generate({ ...base, model: "mistral:mistral-small-2603", reasoning: "high" });
  assert.equal(sent[1].body.reasoning_effort, "high");
  assert.equal(withThinking.text, "Voici la réponse");
  // Pas d'en-tête x-request-id documenté côté Mistral : à défaut, l'identifiant de la réponse.
  assert.equal(withThinking.providerRequestId, "req_openai_1");
});

test("Mistral : la réflexion n'est envoyée qu'aux modèles qui la comprennent (Large 4 n'accepte plus « none »)", () => {
  assert.deepEqual(mistralReasoning("off", "mistral-small-latest"), { reasoning_effort: "none" });
  assert.deepEqual(mistralReasoning("off", "mistral-medium-3-5"), { reasoning_effort: "none" });
  assert.deepEqual(mistralReasoning("off", "mistral-large-4-0"), { reasoning_effort: "low" });
  assert.deepEqual(mistralReasoning("off", "mistral-nemo"), {});
  assert.deepEqual(mistralReasoning(undefined, "mistral-small-2603"), {});
});

test("openai-compatible : adresse de la configuration, aucune authentification sans clé, aucune réflexion, coût nul ; adresse absente refusée", async (t) => {
  const sent = fakeApi(t, [chat("local")]);
  const result = await generate({
    ...base, model: "openai-compatible:mistral-small-2603", apiKey: "", baseUrl: "http://gmktec.local:8000/v1/", reasoning: "off", system: "Consigne",
  });
  assert.equal(sent[0].url, "http://gmktec.local:8000/v1/chat/completions");
  assert.equal("authorization" in sent[0].headers, false);
  assert.equal("reasoning_effort" in sent[0].body, false);
  assert.equal((sent[0].body.messages as { role: string }[])[0].role, "system");
  assert.equal(sent[0].body.max_tokens, 500);
  assert.equal(result.costUsd, 0);
  assert.deepEqual(result.route, { provider: "openai-compatible", model: "mistral-small-2603", baseUrl: "http://gmktec.local:8000/v1/" });
  await assert.rejects(generate({ ...base, model: "openai-compatible:x" }), /adresse du serveur absente/);
  assert.equal(sent.length, 1);
});

test("contentText : chaîne, morceaux, vide", () => {
  assert.equal(contentText("abc"), "abc");
  assert.equal(contentText([{ type: "text", text: "a" }, { type: "thinking", thinking: [] }, { type: "text", text: "b" }]), "ab");
  assert.equal(contentText(null), "");
});

test("tarifs : modèles OpenAI et Mistral connus au prix de la documentation, inconnus au tarif prudent par défaut", () => {
  const price = (model: string) => pricingFromEnv({}, model);
  assert.equal(price("gpt-6-luna").inputPerMillionTokens, 0.1);
  assert.equal(price("gpt-6.1-terra").outputPerMillionTokens, 5);
  assert.equal(price("gpt-6.2-sol").inputPerMillionTokens, 2);
  assert.equal(price("gpt-6.3-astra").outputPerMillionTokens, 40);
  assert.equal(price("mistral-small-2603").outputPerMillionTokens, 0.6);
  assert.equal(price("mistral-large-4-0").inputPerMillionTokens, 0.7);
  assert.equal(price("claude-haiku-5-5").inputPerMillionTokens, 0.1);
});
