import assert from "node:assert/strict";
import test from "node:test";
import { AiRouteRefusedError, generate, generateWithTools, openMessageStream, run, type GenerateRequest, type RunRequest } from "../lib/ai";
import { CircuitBreaker } from "../lib/ai/breaker";
import { effectiveProfile, instanceProfile } from "../lib/ai/sovereign";
import { sovereignReport } from "../lib/ai/souverainCheck";

const request: GenerateRequest = {
  task: "tri", dataClass: "client_confidential", apiKey: "cle", model: "claude-haiku-5-5", maxOutputTokens: 100, messages: [{ role: "user", content: "x" }],
};

/** Instance souveraine le temps du test ; le réseau est coupé : tout appel qui partirait serait une faute. */
function sovereignInstance(t: { after: (fn: () => void) => void; mock: { method: (obj: object, name: string, impl: (...args: never[]) => unknown) => { mock: { callCount(): number } } } }) {
  const old = process.env.AI_INSTANCE_PROFILE;
  process.env.AI_INSTANCE_PROFILE = "souverain";
  t.after(() => {
    if (old === undefined) delete process.env.AI_INSTANCE_PROFILE;
    else process.env.AI_INSTANCE_PROFILE = old;
  });
  return t.mock.method(globalThis, "fetch", (async () => {
    throw new Error("aucun appel réseau attendu");
  }) as never);
}

test("instance souveraine : aucun point d'entrée n'envoie quoi que ce soit chez Anthropic, OpenAI ou OpenRouter", async (t) => {
  const network = sovereignInstance(t);
  await assert.rejects(generate(request), AiRouteRefusedError);
  await assert.rejects(generate({ ...request, model: "openai:gpt-6-luna" }), AiRouteRefusedError);
  await assert.rejects(generate({ ...request, model: "anthropic:claude-haiku-5-5" }), /Instance souveraine/);
  await assert.rejects(
    generateWithTools({ task: "psit", dataClass: "public", apiKey: "cle", model: "claude-opus-5-5", maxOutputTokens: 100, prompt: "x", turnTimeoutMs: 1000, maxContinuations: 1 }),
    AiRouteRefusedError,
  );
  await assert.rejects(openMessageStream({ apiKey: "cle", model: "claude-haiku-5-5", maxOutputTokens: 100, messages: [{ role: "user", content: "x" }] }, new AbortController().signal), AiRouteRefusedError);
  assert.equal(network.mock.callCount(), 0, "aucune requête réseau n'est partie");
});

test("instance souveraine : un appel routé ignore le profil « standard » du compte et ne sort jamais de Mistral", async (t) => {
  sovereignInstance(t);
  const calls: string[] = [];
  const callRoute = async (req: GenerateRequest) => {
    calls.push(req.model);
    return { text: "ok", usage: { inputTokens: 1, outputTokens: 1, webSearches: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: 0, route: { provider: "mistral" as const, model: "m" }, latencyMs: 1, providerRequestId: null, finishReason: "stop" as const };
  };
  const env = { MISTRAL_API_KEY: "cle-mistral", OPENAI_API_KEY: "cle-openai", AI_INSTANCE_PROFILE: "souverain" };
  const asked: RunRequest = { ...request, apiKey: "cle-anthropic", profile: "standard", allowedProviders: ["anthropic", "openai", "mistral"] };
  const rules = [{ task: "tri", profile: "souverain" as const, chain: ["anthropic:claude-haiku-5-5", "openai:gpt-6-luna", "mistral:mistral-small-2603"], enabled: true }];
  const out = await run(asked, { rules, env, callRoute, log: () => {}, breaker: new CircuitBreaker({ failures: 9, windowMs: 1, cooldownMs: 1 }) });
  assert.equal(out.profile, "souverain");
  assert.deepEqual(calls, ["mistral:mistral-small-2603"]);
  // Sans route souveraine configurée : refus, jamais de repli vers Anthropic.
  await assert.rejects(run(asked, { rules: [], env, callRoute, log: () => {} }), AiRouteRefusedError);
  assert.equal(calls.length, 1);
});

test("instance standard : rien ne change (le profil du compte s'applique, tous les fournisseurs restent permis)", () => {
  assert.equal(instanceProfile({}), "standard");
  assert.equal(effectiveProfile(undefined, {}), "standard");
  assert.equal(effectiveProfile("souverain", {}), "souverain");
  assert.equal(effectiveProfile("standard", { AI_INSTANCE_PROFILE: "souverain" }), "souverain");
  assert.equal(effectiveProfile("standard", { AI_INSTANCE_PROFILE: " Souverain " }), "souverain");
});

test("rapport de conformité : tâches refusées, sans route, sans clé, conformes", () => {
  const env = { AI_INSTANCE_PROFILE: "souverain" };
  const empty = sovereignReport([], env);
  const status = (task: string, report = empty) => report.tasks.find((entry) => entry.task === task)?.status;
  assert.equal(empty.instance, "souverain");
  assert.equal(status("breves"), "refusee");
  assert.equal(status("psit"), "refusee");
  assert.equal(status("tri"), "sans-route");
  assert.equal(empty.tasks.some((entry) => entry.task === "essai"), false);

  const rules = [
    { task: "tri", profile: "souverain" as const, chain: ["mistral:mistral-small-2603"], enabled: true },
    { task: "supervision", profile: "souverain" as const, chain: ["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"], enabled: true },
  ];
  const noKey = sovereignReport(rules, env);
  assert.equal(status("tri", noKey), "sans-cle");
  const ready = sovereignReport(rules, { ...env, MISTRAL_API_KEY: "x" });
  assert.equal(status("tri", ready), "ok");
  const supervision = ready.tasks.find((entry) => entry.task === "supervision");
  assert.deepEqual(supervision?.chain, ["mistral:mistral-small-2603"], "Anthropic est retiré de la chaîne souveraine");
  assert.match(supervision?.detail ?? "", /uniquement chez : mistral/);
  assert.equal(sovereignReport([], {}).instance, "standard");
});
