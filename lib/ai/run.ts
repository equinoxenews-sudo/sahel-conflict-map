// Appel routé (phase 3) : choisit la liste de routes d'une tâche, saute les fournisseurs écartés ou sans clé, repasse à la route suivante
// quand le fournisseur est en panne, valide le JSON, et ne sort jamais des fournisseurs autorisés pour le profil ou le client.
// Sans configuration, la liste n'a qu'une route (celle de l'appelant) : le comportement est alors celui de `generate`, erreurs comprises.
import { CircuitBreaker, sharedBreaker } from "./breaker";
import { generate } from "./generate";
import { repairPrompt, validateJson } from "./json";
import { loadRouteRules } from "./routeConfig";
import { resolveRoutes, type RouteRule } from "./routes";
import { effectiveProfile } from "./sovereign";
import {
  AiAllRoutesFailedError,
  AiRouteRefusedError,
  ProviderCallError,
  type GenerateRequest,
  type GenerateResult,
  type ModelRef,
  type RunRequest,
} from "./types";

export interface RunDeps {
  rules?: readonly RouteRule[];
  env?: Record<string, string | undefined>;
  breaker?: CircuitBreaker;
  /** Appel d'une route (remplacé dans les tests). */
  callRoute?: (req: GenerateRequest) => Promise<GenerateResult>;
  log?: (event: Record<string, unknown>) => void;
}

const routeName = (ref: ModelRef) => `${ref.provider}:${ref.model}`;

/** Clé et adresse d'une route ; null si le fournisseur n'est pas configuré (une clé absente désactive ses routes, sans plantage). */
function credentialsFor(ref: ModelRef, req: RunRequest, env: Record<string, string | undefined>): { apiKey: string; baseUrl?: string } | null {
  const clean = (value: string | undefined) => value?.trim().replace(/^["']|["']$/g, "") || "";
  switch (ref.provider) {
    case "anthropic":
      return clean(req.apiKey) ? { apiKey: clean(req.apiKey) } : null;
    case "openai":
      return clean(env.OPENAI_API_KEY) ? { apiKey: clean(env.OPENAI_API_KEY) } : null;
    case "mistral":
      return clean(env.MISTRAL_API_KEY) ? { apiKey: clean(env.MISTRAL_API_KEY) } : null;
    case "openai-compatible":
      return clean(env.AI_COMPATIBLE_BASE_URL) ? { apiKey: clean(env.AI_COMPATIBLE_API_KEY), baseUrl: clean(env.AI_COMPATIBLE_BASE_URL) } : null;
  }
}

/** Faut-il passer à la route suivante ? Pannes du fournisseur oui ; erreur de requête (bug de chez nous) non : elle doit alerter. */
export function isFallbackError(error: unknown): { fallback: boolean; reason: string } {
  if (error instanceof ProviderCallError) {
    const status = error.status ?? 0;
    if (error.kind === "overloaded" || error.kind === "rate_limited" || error.kind === "spend_limit" || error.kind === "timeout" || error.kind === "network") {
      return { fallback: true, reason: error.message };
    }
    if (status >= 500) return { fallback: true, reason: error.message };
    return { fallback: false, reason: error.message };
  }
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") return { fallback: true, reason: "délai dépassé" };
  if (error instanceof TypeError && /fetch failed|network|terminated/i.test(error.message)) return { fallback: true, reason: "réseau" };
  return { fallback: false, reason: error instanceof Error ? error.message : String(error) };
}

function addResults(first: GenerateResult, second: GenerateResult): GenerateResult {
  return {
    ...second,
    usage: {
      inputTokens: first.usage.inputTokens + second.usage.inputTokens,
      outputTokens: first.usage.outputTokens + second.usage.outputTokens,
      webSearches: first.usage.webSearches + second.usage.webSearches,
      cacheReadTokens: first.usage.cacheReadTokens + second.usage.cacheReadTokens,
      cacheWriteTokens: first.usage.cacheWriteTokens + second.usage.cacheWriteTokens,
    },
    costUsd: first.costUsd + second.costUsd,
    latencyMs: first.latencyMs + second.latencyMs,
  };
}

export async function run(req: RunRequest, deps: RunDeps = {}): Promise<GenerateResult> {
  const env = deps.env ?? process.env;
  const breaker = deps.breaker ?? sharedBreaker();
  const callRoute = deps.callRoute ?? generate;
  const log = deps.log ?? ((event) => console.log("[ai]", JSON.stringify(event)));
  // Une instance souveraine impose son profil à tous les appels, quel que soit celui du compte.
  const profile = effectiveProfile(req.profile, env);
  const rules = deps.rules ?? (await loadRouteRules());

  const resolved = resolveRoutes({ rules, env, task: req.task, profile, defaultModel: req.model, dataClass: req.dataClass, allowedProviders: req.allowedProviders });
  if (resolved.chain.length === 0) {
    throw new AiRouteRefusedError(
      `Aucune route autorisée pour la tâche « ${req.task} » (profil ${profile}${req.dataClass === "client_confidential" ? ", données de client" : ""}) : ${resolved.excluded.map(routeName).join(", ") || "aucune route configurée"}.`,
    );
  }

  // Une route sans clé est écartée ; si plus rien ne reste, c'est un refus explicite.
  const usable = resolved.chain.flatMap((ref) => {
    const credentials = credentialsFor(ref, req, env);
    return credentials ? [{ ref, credentials }] : [];
  });
  if (usable.length === 0) {
    throw new AiRouteRefusedError(`Aucune clé disponible pour les routes de « ${req.task} » : ${resolved.chain.map(routeName).join(", ")}.`);
  }
  if (usable.length < resolved.chain.length) {
    const missing = resolved.chain.filter((ref) => !usable.some((item) => item.ref === ref)).map(routeName);
    log({ event: "route_sans_cle", task: req.task, routes: missing });
  }

  // Fournisseurs écartés par le disjoncteur : sautés, sauf si tous le sont (on tente alors dans l'ordre).
  const open = usable.filter((item) => breaker.isOpen(item.ref.provider));
  const candidates = open.length === usable.length ? usable : usable.filter((item) => !open.includes(item));
  if (open.length > 0 && open.length < usable.length) log({ event: "disjoncteur_ouvert", task: req.task, routes: open.map((item) => routeName(item.ref)) });

  const tried: ModelRef[] = [];
  const attempts: { route: string; reason: string }[] = [];
  let lastError: unknown;

  for (const { ref, credentials } of candidates) {
    const base: GenerateRequest = {
      ...req,
      model: ref.model,
      apiKey: credentials.apiKey,
      ...(credentials.baseUrl ? { baseUrl: credentials.baseUrl } : {}),
      ...(resolved.timeoutMs ? { timeoutMs: resolved.timeoutMs } : {}),
    };
    // Le modèle est déjà résolu ; le fournisseur se lit dans le préfixe de la route.
    const routed = { ...base, model: routeName(ref) };
    try {
      let result = await callRoute(routed);
      breaker.recordSuccess(ref.provider);
      const schema = req.output?.kind === "json" ? req.output.schema : undefined;

      if (req.output?.kind === "json" && result.finishReason === "length") {
        tried.push(ref);
        attempts.push({ route: routeName(ref), reason: "réponse coupée (limite de jetons)" });
        lastError = new Error("Réponse JSON coupée par la limite de jetons.");
        log({ event: "repli", task: req.task, de: routeName(ref), raison: "length" });
        continue;
      }

      if (schema) {
        let check = validateJson(result.text, schema);
        if (!check.ok) {
          // Une seule relance de réparation, en renvoyant la sortie fautive avec l'erreur.
          const repair = await callRoute({
            ...routed,
            messages: [...req.messages, { role: "assistant", content: result.text }, { role: "user", content: repairPrompt(check.error) }],
          });
          result = addResults(result, repair);
          check = validateJson(repair.text, schema);
          result = { ...result, text: repair.text };
        }
        if (!check.ok) {
          tried.push(ref);
          attempts.push({ route: routeName(ref), reason: `JSON invalide : ${check.error}` });
          lastError = new Error(`JSON invalide après réparation : ${check.error}`);
          log({ event: "repli", task: req.task, de: routeName(ref), raison: "json_invalide" });
          continue;
        }
        result = { ...result, json: check.value };
      }

      return { ...result, profile, ...(tried.length > 0 ? { fallbackFrom: tried } : {}) };
    } catch (error) {
      const decision = isFallbackError(error);
      if (!decision.fallback) throw error;
      breaker.recordFailure(ref.provider);
      tried.push(ref);
      attempts.push({ route: routeName(ref), reason: decision.reason });
      lastError = error;
      log({ event: "repli", task: req.task, de: routeName(ref), raison: decision.reason.slice(0, 160) });
    }
  }

  // Une seule route essayée : l'erreur d'origine, telle quelle (comportement de `generate`).
  if (attempts.length === 1 && tried.length === 1) throw lastError;
  throw new AiAllRoutesFailedError(
    `Toutes les routes de « ${req.task} » ont échoué : ${attempts.map((attempt) => `${attempt.route} (${attempt.reason.slice(0, 120)})`).join(" ; ")}`,
    attempts,
    lastError,
  );
}
