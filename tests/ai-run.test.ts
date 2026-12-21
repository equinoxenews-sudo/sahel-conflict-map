import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { AiAllRoutesFailedError, AiRouteRefusedError, ProviderCallError, run, type GenerateRequest, type GenerateResult, type RunRequest } from "../lib/ai";
import { fallbackAlerts } from "../lib/ai/alerts";
import { CircuitBreaker, breakerOptionsFromEnv } from "../lib/ai/breaker";
import { loadRouteRules, resetRouteCache, ROUTE_CACHE_MS } from "../lib/ai/routeConfig";
import { envChain, resolveRoutes, rulesFromRows, type RouteRule } from "../lib/ai/routes";
import { accountAiProfile } from "../lib/supervision/core/aiProfile";
import { isMissingColumnError, routeFieldsOf, usageExtraColumns } from "../lib/aiUsage";

const base: RunRequest = {
  task: "tri",
  dataClass: "public",
  apiKey: "cle-anthropic",
  model: "claude-haiku-5-5",
  maxOutputTokens: 300,
  messages: [{ role: "user", content: "Titre" }],
};
const ENV = { MISTRAL_API_KEY: "cle-mistral", OPENAI_API_KEY: "cle-openai" };
const rule = (chain: string[], extra: Partial<RouteRule> = {}): RouteRule => ({ task: "tri", profile: "standard", chain, enabled: true, ...extra });

const result = (text: string, extra: Partial<GenerateResult> = {}): GenerateResult => ({
  text,
  usage: { inputTokens: 100, outputTokens: 20, webSearches: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  costUsd: 0.001,
  route: { provider: "anthropic", model: "x" },
  latencyMs: 10,
  providerRequestId: null,
  finishReason: "stop",
  ...extra,
});
const down = (provider: "anthropic" | "mistral" | "openai", status = 529) =>
  new ProviderCallError(`API ${provider} : ${status}`, provider, status, status === 529 ? "overloaded" : "other");

/** Route simulée : chaque appel prend la réponse suivante (valeur ou erreur) et mémorise la requête reçue. */
function stub(replies: (GenerateResult | Error)[]) {
  const calls: GenerateRequest[] = [];
  const callRoute = async (req: GenerateRequest) => {
    calls.push(req);
    const next = replies.shift();
    if (!next) throw new Error("plus de réponse prévue");
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, callRoute };
}
const quiet = { log: () => {}, breaker: new CircuitBreaker({ failures: 99, windowMs: 1, cooldownMs: 1 }) };

// --- Routes -------------------------------------------------------------------------------------------------------------------

test("routes : sans configuration, la route de l'appelant ; la table l'emporte sur la variable d'environnement", () => {
  const input = { rules: [], env: {}, task: "tri" as const, profile: "standard" as const, defaultModel: "claude-haiku-5-5", dataClass: "public" as const };
  assert.deepEqual(resolveRoutes(input).chain, [{ provider: "anthropic", model: "claude-haiku-5-5" }]);
  assert.equal(resolveRoutes(input).source, "defaut");
  const env = { AI_ROUTE_TRI: "mistral:mistral-small-2603, anthropic:claude-haiku-5-5" };
  assert.deepEqual(resolveRoutes({ ...input, env }).chain.map((ref) => ref.provider), ["mistral", "anthropic"]);
  assert.equal(resolveRoutes({ ...input, env }).source, "env");
  const fromTable = resolveRoutes({ ...input, env, rules: [rule(["openai:gpt-6-luna"], { timeoutMs: 9000 })] });
  assert.deepEqual(fromTable.chain, [{ provider: "openai", model: "gpt-6-luna" }]);
  assert.equal(fromTable.source, "table");
  assert.equal(fromTable.timeoutMs, 9000);
  // Une règle désactivée ou d'un autre profil est ignorée.
  assert.equal(resolveRoutes({ ...input, rules: [rule(["openai:gpt-6-luna"], { enabled: false })] }).source, "defaut");
  assert.equal(resolveRoutes({ ...input, rules: [rule(["openai:gpt-6-luna"], { profile: "souverain" })] }).source, "defaut");
});

test("routes : BRIEFS_MODEL remplace la première route des brèves (syntaxe fournisseur:modèle comprise)", () => {
  const input = { rules: [], task: "breves" as const, profile: "standard" as const, defaultModel: "claude-haiku-5-5", dataClass: "public" as const };
  assert.deepEqual(resolveRoutes({ ...input, env: { BRIEFS_MODEL: "claude-sonnet-5-5" } }).chain, [{ provider: "anthropic", model: "claude-sonnet-5-5" }]);
  const withFallback = resolveRoutes({ ...input, env: { BRIEFS_MODEL: "mistral:mistral-small-2603", AI_ROUTE_BREVES: "claude-haiku-5-5,openai:gpt-6-luna" } });
  assert.deepEqual(withFallback.chain.map((ref) => `${ref.provider}:${ref.model}`), ["mistral:mistral-small-2603", "openai:gpt-6-luna"]);
});

test("routes : le profil souverain ne garde que Mistral ou le point d'accès désigné ; un client peut restreindre davantage", () => {
  const input = { rules: [], env: { AI_ROUTE_TRI: "anthropic:claude-haiku-5-5,openai:gpt-6-luna,mistral:mistral-small-2603" }, task: "tri" as const, defaultModel: "claude-haiku-5-5" };
  const sovereign = resolveRoutes({ ...input, profile: "souverain", dataClass: "public" });
  assert.deepEqual(sovereign.chain.map((ref) => ref.provider), []);
  const souverainEnv = { ...input.env, AI_ROUTE_TRI_SOUVERAIN: "mistral:mistral-small-2603,anthropic:claude-haiku-5-5" };
  const withRoute = resolveRoutes({ ...input, env: souverainEnv, profile: "souverain", dataClass: "client_confidential" });
  assert.deepEqual(withRoute.chain.map((ref) => ref.provider), ["mistral"]);
  assert.deepEqual(withRoute.excluded.map((ref) => ref.provider), ["anthropic"]);
  const restricted = resolveRoutes({ ...input, profile: "standard", dataClass: "client_confidential", allowedProviders: ["mistral"] });
  assert.deepEqual(restricted.chain.map((ref) => ref.provider), ["mistral"]);
  // Pour des données publiques, la restriction du client ne s'applique pas.
  assert.equal(resolveRoutes({ ...input, profile: "standard", dataClass: "public", allowedProviders: ["mistral"] }).chain.length, 3);
});

test("routes : lecture des lignes de la table, lignes illisibles ignorées ; variable d'environnement par tâche", () => {
  const rules = rulesFromRows([
    { task: "tri", profile: "standard", chain: ["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"], enabled: true, timeout_ms: 20000 },
    { task: "tri", profile: "inconnu", chain: ["x"], enabled: true },
    { task: "breves", profile: "standard", chain: [], enabled: true },
    { task: "psit", profile: "souverain", chain: ["mistral:mistral-large-4-0"], enabled: false },
  ]);
  assert.equal(rules.length, 2);
  assert.equal(rules[0].timeoutMs, 20000);
  assert.equal(rules[1].enabled, false);
  assert.deepEqual(rulesFromRows(null), []);
  assert.deepEqual(envChain({ AI_ROUTE_SYNTHESE_ZONE: "a,b" }, "synthese-zone", "standard"), ["a", "b"]);
});

test("table de routes : mise en cache 60 s, rechargée ensuite", async () => {
  resetRouteCache();
  let loads = 0;
  const loader = async () => (loads++, [rule(["mistral:mistral-small-2603"])]);
  await loadRouteRules(1_000, loader);
  await loadRouteRules(1_000 + ROUTE_CACHE_MS - 1, loader);
  assert.equal(loads, 1);
  await loadRouteRules(1_000 + ROUTE_CACHE_MS, loader);
  assert.equal(loads, 2);
  resetRouteCache();
});

// --- Disjoncteur --------------------------------------------------------------------------------------------------------------

test("disjoncteur : s'ouvre après N échecs dans la fenêtre, se referme après T, un succès remet à zéro", () => {
  let now = 0;
  const breaker = new CircuitBreaker({ failures: 3, windowMs: 10_000, cooldownMs: 60_000, now: () => now });
  breaker.recordFailure("mistral");
  breaker.recordFailure("mistral");
  assert.equal(breaker.isOpen("mistral"), false);
  breaker.recordSuccess("mistral");
  breaker.recordFailure("mistral");
  breaker.recordFailure("mistral");
  assert.equal(breaker.isOpen("mistral"), false);
  breaker.recordFailure("mistral");
  assert.equal(breaker.isOpen("mistral"), true);
  assert.equal(breaker.isOpen("anthropic"), false, "par fournisseur");
  now = 59_999;
  assert.equal(breaker.isOpen("mistral"), true);
  now = 60_000;
  assert.equal(breaker.isOpen("mistral"), false);
  // Des échecs trop espacés ne comptent pas.
  now = 100_000;
  breaker.recordFailure("openai");
  now = 120_000;
  breaker.recordFailure("openai");
  now = 140_000;
  breaker.recordFailure("openai");
  assert.equal(breaker.isOpen("openai"), false);
  assert.deepEqual(breakerOptionsFromEnv({ AI_BREAKER_FAILURES: "2", AI_BREAKER_WINDOW_MIN: "1", AI_BREAKER_COOLDOWN_MIN: "3" }), { failures: 2, windowMs: 60_000, cooldownMs: 180_000 });
  assert.deepEqual(breakerOptionsFromEnv({}), { failures: 5, windowMs: 600_000, cooldownMs: 900_000 });
});

// --- Routeur ------------------------------------------------------------------------------------------------------------------

test("run : sans configuration, un seul appel et l'erreur d'origine est relancée telle quelle (comportement de generate)", async () => {
  const failure = down("anthropic");
  const { calls, callRoute } = stub([result("ok"), failure]);
  const ok = await run(base, { rules: [], env: {}, callRoute, ...quiet });
  assert.equal(ok.text, "ok");
  assert.equal(ok.fallbackFrom, undefined);
  assert.equal(ok.profile, "standard");
  assert.equal(calls[0].model, "anthropic:claude-haiku-5-5");
  assert.equal(calls[0].apiKey, "cle-anthropic");
  await assert.rejects(run(base, { rules: [], env: {}, callRoute, ...quiet }), (error: unknown) => error === failure);
});

test("run : panne du fournisseur → route suivante avec sa propre clé, repli noté dans le résultat", async () => {
  const { calls, callRoute } = stub([down("anthropic"), result("de Mistral")]);
  const events: Record<string, unknown>[] = [];
  const out = await run(base, { rules: [rule(["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"])], env: ENV, callRoute, ...quiet, log: (event) => events.push(event) });
  assert.equal(out.text, "de Mistral");
  assert.deepEqual(out.fallbackFrom, [{ provider: "anthropic", model: "claude-haiku-5-5" }]);
  assert.equal(calls[1].model, "mistral:mistral-small-2603");
  assert.equal(calls[1].apiKey, "cle-mistral");
  assert.equal(events[0].event, "repli");
});

test("run : un délai dépassé ou une coupure réseau déclenchent un repli ; une erreur de requête (400) jamais", async () => {
  const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  const { calls, callRoute } = stub([timeout, result("repli")]);
  const chain = [rule(["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"])];
  assert.equal((await run(base, { rules: chain, env: ENV, callRoute, ...quiet })).text, "repli");
  const bad = down("anthropic", 400);
  const second = stub([bad, result("jamais")]);
  await assert.rejects(run(base, { rules: chain, env: ENV, callRoute: second.callRoute, ...quiet }), (error: unknown) => error === bad);
  assert.equal(second.calls.length, 1, "pas de repli sur une erreur de requête");
  assert.equal(calls.length, 2);
});

test("run : une route sans clé est écartée sans plantage ; sans aucune clé, refus explicite", async () => {
  const events: Record<string, unknown>[] = [];
  const { calls, callRoute } = stub([result("anthropic seul")]);
  const out = await run(base, { rules: [rule(["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"])], env: {}, callRoute, ...quiet, log: (event) => events.push(event) });
  assert.equal(out.text, "anthropic seul");
  assert.equal(calls.length, 1);
  assert.equal(events[0].event, "route_sans_cle");
  await assert.rejects(run({ ...base, apiKey: undefined }, { rules: [], env: {}, callRoute, ...quiet }), AiRouteRefusedError);
});

test("run : profil souverain sans route Mistral → refus clair ; avec route, jamais Anthropic ni OpenAI, même en repli", async () => {
  const { calls, callRoute } = stub([down("mistral"), result("jamais")]);
  await assert.rejects(run({ ...base, profile: "souverain" }, { rules: [], env: ENV, callRoute, ...quiet }), (error: unknown) => {
    assert.ok(error instanceof AiRouteRefusedError);
    assert.match(error.message, /Aucune route autorisée pour la tâche « tri » \(profil souverain/);
    return true;
  });
  const sovereign = rule(["mistral:mistral-small-2603", "anthropic:claude-haiku-5-5", "openai:gpt-6-luna"], { profile: "souverain" });
  await assert.rejects(run({ ...base, profile: "souverain", dataClass: "client_confidential" }, { rules: [sovereign], env: ENV, callRoute, ...quiet }), (error: unknown) => error instanceof ProviderCallError);
  assert.deepEqual(calls.map((call) => call.model), ["mistral:mistral-small-2603"], "aucun appel vers un fournisseur non autorisé");
});

test("run : données de client et fournisseurs autorisés : la chaîne est filtrée avant tout appel", async () => {
  const { calls, callRoute } = stub([result("ok")]);
  const out = await run(
    { ...base, dataClass: "client_confidential", allowedProviders: ["mistral"] },
    { rules: [rule(["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"])], env: ENV, callRoute, ...quiet },
  );
  assert.equal(out.text, "ok");
  assert.equal(calls[0].model, "mistral:mistral-small-2603");
  await assert.rejects(
    run({ ...base, dataClass: "client_confidential", allowedProviders: ["openai"] }, { rules: [rule(["anthropic:claude-haiku-5-5"])], env: ENV, callRoute, ...quiet }),
    AiRouteRefusedError,
  );
});

test("run : JSON valide validé par le schéma ; sinon une réparation, puis la route suivante", async () => {
  const schema = z.object({ gravite: z.number() });
  const request: RunRequest = { ...base, output: { kind: "json", schema } };
  const chain = [rule(["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"])];

  const direct = stub([result('```json\n{"gravite": 3}\n```')]);
  const ok = await run(request, { rules: chain, env: ENV, callRoute: direct.callRoute, ...quiet });
  assert.deepEqual(ok.json, { gravite: 3 });

  const repaired = stub([result('{"gravite": "haute"}'), result('{"gravite": 4}')]);
  const fixed = await run(request, { rules: chain, env: ENV, callRoute: repaired.callRoute, ...quiet });
  assert.deepEqual(fixed.json, { gravite: 4 });
  const repairMessages = repaired.calls[1].messages;
  assert.deepEqual(repairMessages.map((message) => message.role), ["user", "assistant", "user"]);
  assert.match(repairMessages[2].content, /gravite/);
  assert.equal(fixed.usage.inputTokens, 200, "les deux appels sont comptés");
  assert.ok(Math.abs(fixed.costUsd - 0.002) < 1e-12);
  assert.equal(fixed.fallbackFrom, undefined);

  const fallsBack = stub([result("pas du json"), result("toujours pas"), result('{"gravite": 2}')]);
  const second = await run(request, { rules: chain, env: ENV, callRoute: fallsBack.callRoute, ...quiet });
  assert.deepEqual(second.json, { gravite: 2 });
  assert.deepEqual(second.fallbackFrom, [{ provider: "anthropic", model: "claude-haiku-5-5" }]);
  assert.equal(fallsBack.calls[2].model, "mistral:mistral-small-2603");

  const allBad = stub([result("x"), result("y"), result("z"), result("w")]);
  await assert.rejects(run(request, { rules: chain, env: ENV, callRoute: allBad.callRoute, ...quiet }), (error: unknown) => {
    assert.ok(error instanceof AiAllRoutesFailedError);
    assert.equal(error.attempts.length, 2);
    return true;
  });
});

test("run : sortie JSON coupée par la limite de jetons → route suivante", async () => {
  const { calls, callRoute } = stub([result('{"gravite":', { finishReason: "length" }), result('{"gravite": 1}')]);
  const out = await run({ ...base, output: { kind: "json", schema: z.object({ gravite: z.number() }) } }, { rules: [rule(["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"])], env: ENV, callRoute, ...quiet });
  assert.deepEqual(out.json, { gravite: 1 });
  assert.equal(calls.length, 2);
});

test("run : un fournisseur écarté par le disjoncteur est sauté ; si tous le sont, on tente quand même dans l'ordre", async () => {
  const breaker = new CircuitBreaker({ failures: 1, windowMs: 60_000, cooldownMs: 600_000, now: () => 0 });
  const chain = [rule(["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"])];
  const first = stub([down("anthropic"), result("mistral")]);
  await run(base, { rules: chain, env: ENV, callRoute: first.callRoute, breaker, log: () => {} });
  assert.equal(breaker.isOpen("anthropic"), true);
  const second = stub([result("direct")]);
  const out = await run(base, { rules: chain, env: ENV, callRoute: second.callRoute, breaker, log: () => {} });
  assert.equal(out.text, "direct");
  assert.equal(second.calls[0].model, "mistral:mistral-small-2603", "Anthropic est sauté");
  // Mistral tombe aussi : tous écartés → l'ordre normal reprend.
  breaker.recordFailure("mistral");
  const third = stub([result("de nouveau Anthropic")]);
  const last = await run(base, { rules: chain, env: ENV, callRoute: third.callRoute, breaker, log: () => {} });
  assert.equal(last.text, "de nouveau Anthropic");
  assert.equal(third.calls[0].model, "anthropic:claude-haiku-5-5");
});

// --- Alertes et profil de compte ----------------------------------------------------------------------------------------------

test("alerte : plus de 5 % de replis sur une tâche, avec assez d'appels", () => {
  const rows = [
    ...Array.from({ length: 18 }, () => ({ job: "tri", fallback_from: null })),
    { job: "tri", fallback_from: [{ provider: "anthropic" }] },
    { job: "tri", fallback_from: [{ provider: "anthropic" }] },
    ...Array.from({ length: 30 }, () => ({ job: "breves", fallback_from: [] })),
    { job: "veille", fallback_from: [{ provider: "x" }] },
  ];
  const alerts = fallbackAlerts(rows);
  assert.deepEqual(alerts.map((alert) => [alert.job, alert.calls, alert.fallbacks]), [["tri", 20, 2]]);
});

test("profil du compte : valeur lue, « standard » si la colonne manque, si le compte est inconnu ou si la base répond mal", async () => {
  const dbWith = (data: unknown, error: unknown = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error }) }) }) }) }) as never;
  assert.equal(await accountAiProfile(dbWith({ ai_profile: "souverain" }), "marc"), "souverain");
  assert.equal(await accountAiProfile(dbWith({ ai_profile: "autre" }), "marc"), "standard");
  assert.equal(await accountAiProfile(dbWith(null), "marc"), "standard");
  assert.equal(await accountAiProfile(dbWith(null, { message: "column accounts.ai_profile does not exist" }), "marc"), "standard");
  assert.equal(await accountAiProfile({ from: () => ({}) } as never, "marc"), "standard");
});

test("journal des appels : colonnes de routage seulement quand il y en a ; colonne absente reconnue pour enregistrer sans elles", () => {
  assert.deepEqual(usageExtraColumns({}), {});
  const fields = routeFieldsOf(result("x", { route: { provider: "mistral", model: "mistral-small-2603" }, profile: "souverain", finishReason: "length", fallbackFrom: [{ provider: "anthropic", model: "claude-haiku-5-5" }] }));
  assert.equal(fields.model, "mistral-small-2603");
  assert.deepEqual(usageExtraColumns(fields), {
    provider: "mistral",
    profile: "souverain",
    fallback_from: [{ provider: "anthropic", model: "claude-haiku-5-5" }],
    finish_reason: "length",
  });
  assert.equal(isMissingColumnError("Could not find the 'provider' column of 'ai_usage' in the schema cache"), true);
  assert.equal(isMissingColumnError('column "finish_reason" of relation "ai_usage" does not exist'), true);
  assert.equal(isMissingColumnError("permission denied for table ai_usage"), false);
});
