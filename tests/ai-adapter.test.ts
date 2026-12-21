import assert from "node:assert/strict";
import test from "node:test";
import { generate, generateWithTools, openMessageStream, ProviderRequestError, type GenerateRequest } from "../lib/ai";

const base: GenerateRequest = {
  task: "essai",
  dataClass: "public",
  apiKey: "cle-de-test",
  model: "claude-haiku-5-5",
  maxOutputTokens: 500,
  messages: [{ role: "user", content: "Bonjour" }],
};

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
/** Simule l'API : chaque réponse de la file est servie dans l'ordre ; les requêtes envoyées sont conservées. */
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
const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), { status: 200, headers: { "request-id": "req_1" }, ...init });
const message = (text: string, extra: Record<string, unknown> = {}) => ({
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  usage: { input_tokens: 1000, output_tokens: 200 },
  ...extra,
});

test("generate : requête Anthropic standard, texte, jetons, coût et identifiant de requête", async (t) => {
  const sent = fakeApi(t, [json(message("Réponse"))]);
  const result = await generate(base);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(sent[0].headers["x-api-key"], "cle-de-test");
  assert.equal(sent[0].headers["anthropic-version"], "2023-06-01");
  assert.deepEqual(sent[0].body, { model: "claude-haiku-5-5", max_tokens: 500, messages: [{ role: "user", content: "Bonjour" }] });
  assert.equal(result.text, "Réponse");
  assert.deepEqual(result.usage, { inputTokens: 1000, outputTokens: 200, webSearches: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
  // Haiku 5.5 : 0,1 $ par million en entrée, 0,5 $ en sortie.
  assert.ok(Math.abs(result.costUsd - (1000 * 0.1 + 200 * 0.5) / 1e6) < 1e-12);
  assert.deepEqual(result.route, { provider: "anthropic", model: "claude-haiku-5-5" });
  assert.equal(result.providerRequestId, "req_1");
  assert.equal(result.finishReason, "stop");
});

test("generate : « reasoning: off » désactive explicitement la réflexion, son absence n'envoie rien", async (t) => {
  const sent = fakeApi(t, [json(message("a")), json(message("b"))]);
  await generate({ ...base, reasoning: "off" });
  await generate(base);
  assert.deepEqual(sent[0].body.thinking, { type: "disabled" });
  assert.equal("thinking" in sent[1].body, false);
  await assert.rejects(generate({ ...base, reasoning: "high" }), /non pris en charge/);
});

test("generate : limite de jetons atteinte → finishReason « length » ; jetons de cache remontés", async (t) => {
  fakeApi(t, [json(message("coupé", { stop_reason: "max_tokens", usage: { input_tokens: 10, output_tokens: 500, cache_read_input_tokens: 7, cache_creation_input_tokens: 3 } }))]);
  const result = await generate(base);
  assert.equal(result.finishReason, "length");
  assert.equal(result.usage.cacheReadTokens, 7);
  assert.equal(result.usage.cacheWriteTokens, 3);
});

test("generate : une moitié de paire de substitution (emoji coupé) est retirée du texte envoyé", async (t) => {
  const sent = fakeApi(t, [json(message("ok"))]);
  await generate({ ...base, messages: [{ role: "user", content: "texte \ud83d" }] });
  const content = (sent[0].body.messages as { content: string }[])[0].content;
  assert.equal(content.includes("\ud83d"), false);
});

test("generate : erreurs de requête et plafond de dépenses ne sont jamais retentés", async (t) => {
  const bad = new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "max_tokens trop grand" } }), { status: 400 });
  const spend = new Response(JSON.stringify({ error: { type: "rate_limit_error", message: "You have reached your specified API usage limits." } }), { status: 429 });
  const sent = fakeApi(t, [bad, spend]);
  await assert.rejects(generate(base), /API Anthropic : 400 \(invalid_request_error\)$/);
  await assert.rejects(generate(base), /API Anthropic : 429 \(rate_limit_error\) — plafond de dépenses ou crédit épuisé/);
  assert.equal(sent.length, 2);
});

test("generate : une surcharge (529) est retentée après une pause, avec avis à onRetry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const overloaded = () => new Response(JSON.stringify({ error: { type: "overloaded_error", message: "Overloaded" } }), { status: 529 });
  const sent = fakeApi(t, [overloaded(), json(message("après pause"))]);
  const retries: [number, string][] = [];
  const pending = generate({ ...base, onRetry: (status, kind) => retries.push([status, kind]) });
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(60_000);
  const result = await pending;
  assert.equal(result.text, "après pause");
  assert.equal(sent.length, 2);
  assert.deepEqual(retries, [[529, "overloaded"]]);
});

test("route : « anthropic:modèle » est compris ; la recherche web et le flux refusent un autre fournisseur sans appel réseau", async (t) => {
  const sent = fakeApi(t, [json(message("ok"))]);
  await generate({ ...base, model: "anthropic:claude-haiku-5-5" });
  assert.equal(sent[0].body.model, "claude-haiku-5-5");
  await assert.rejects(
    generateWithTools({ task: "psit", dataClass: "public", apiKey: "cle", model: "mistral:mistral-small-2603", maxOutputTokens: 100, prompt: "x", turnTimeoutMs: 1000, maxContinuations: 1 }),
    /seul Anthropic/,
  );
  assert.equal(sent.length, 1);
});

test("generateWithTools : reprise après pause_turn avec le contenu déjà produit, jetons additionnés, recherche web demandée", async (t) => {
  const first = json({
    content: [{ type: "server_tool_use", name: "web_search" }],
    stop_reason: "pause_turn",
    usage: { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 2 } },
  });
  const second = json(message("Synthèse finale", { usage: { input_tokens: 50, output_tokens: 20 } }));
  const sent = fakeApi(t, [first, second]);
  const result = await generateWithTools({
    task: "synthese-zone", dataClass: "public", apiKey: "cle", model: "claude-haiku-4-5-20251001", maxOutputTokens: 4000,
    prompt: "Synthétise", webSearch: { maxUses: 3, allowedDomains: ["exemple.test"] }, turnTimeoutMs: 180_000, maxContinuations: 4,
  });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].body.tools, [{ type: "web_search_20250305", name: "web_search", max_uses: 3, allowed_domains: ["exemple.test"] }]);
  assert.equal((sent[0].body.messages as unknown[]).length, 1);
  assert.deepEqual((sent[1].body.messages as { role: string }[]).map((m) => m.role), ["user", "assistant"]);
  assert.equal("thinking" in sent[0].body, false);
  assert.equal(result.usage.inputTokens, 150);
  assert.equal(result.usage.webSearches, 2);
  assert.equal(result.text, "Synthèse finale");
  assert.equal(result.rawStopReason, "end_turn");
  assert.equal(result.blocks.length, 2);
});

test("generateWithTools : sans recherche, pas d'outil ; un refus garde le statut et le corps (domaines refusés)", async (t) => {
  const sent = fakeApi(t, [new Response("domains are not accessible ['a.test']", { status: 400 })]);
  const request = {
    task: "psit" as const, dataClass: "public" as const, apiKey: "cle", model: "claude-opus-5-5", maxOutputTokens: 9000,
    prompt: "PSIT", turnTimeoutMs: 180_000, maxContinuations: 4,
  };
  await assert.rejects(generateWithTools(request), (error: unknown) => {
    assert.ok(error instanceof ProviderRequestError);
    assert.equal((error as ProviderRequestError).status, 400);
    assert.match((error as ProviderRequestError).body, /not accessible/);
    return true;
  });
  assert.equal("tools" in sent[0].body, false);
});

test("openMessageStream : requête en flux, réflexion désactivée seulement si demandée, texte envoyé tel quel", async (t) => {
  const sent = fakeApi(t, [new Response("", { status: 200 }), new Response("", { status: 200 })]);
  const signal = new AbortController().signal;
  await openMessageStream({ ...base, reasoning: "off" }, signal);
  await openMessageStream(base, signal);
  assert.equal(sent[0].body.stream, true);
  assert.deepEqual(sent[0].body.thinking, { type: "disabled" });
  assert.equal("thinking" in sent[1].body, false);
});
