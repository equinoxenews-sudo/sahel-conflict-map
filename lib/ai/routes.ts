// Routes : pour une tâche et un profil, la liste ordonnée des modèles à essayer (le premier, puis les replis).
// Ordre de priorité : table ai_routes (modifiable sans redéploiement) > variable AI_ROUTE_<TÂCHE> > route par défaut du code.
// Module pur (aucun accès réseau ni base) : testé à part.
import { parseModelSpec } from "./router";
import type { AiProfile, ModelRef, Provider, TaskName } from "./types";

export interface RouteRule {
  task: string;
  profile: AiProfile;
  /** « fournisseur:modèle » dans l'ordre d'essai ; un nom seul désigne Anthropic. */
  chain: string[];
  enabled: boolean;
  /** Délai par appel pour cette route, en millisecondes (absent : celui de l'appelant). */
  timeoutMs?: number;
}

/** Profil « souverain » : Mistral (entreprise française) ou un point d'accès désigné, jamais Anthropic ni OpenAI. */
const SOVEREIGN_PROVIDERS: readonly Provider[] = ["mistral", "openai-compatible"];
const ALL_PROVIDERS: readonly Provider[] = ["anthropic", "openai", "mistral", "openai-compatible"];

export function providersForProfile(profile: AiProfile): readonly Provider[] {
  return profile === "souverain" ? SOVEREIGN_PROVIDERS : ALL_PROVIDERS;
}

export function isAiProfile(value: unknown): value is AiProfile {
  return value === "standard" || value === "souverain";
}

/** AI_ROUTE_TRI, AI_ROUTE_BREVES… ; suffixe _SOUVERAIN pour le profil souverain. Valeur : « mistral:mistral-small-2603,anthropic:claude-haiku-5-5 ». */
export function envChain(env: Record<string, string | undefined>, task: string, profile: AiProfile): string[] | null {
  const name = `AI_ROUTE_${task.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}${profile === "souverain" ? "_SOUVERAIN" : ""}`;
  const value = env[name]?.trim();
  if (!value) return null;
  const chain = value.split(",").map((part) => part.trim()).filter(Boolean);
  return chain.length > 0 ? chain : null;
}

export interface ResolvedRoutes {
  chain: ModelRef[];
  /** Délai propre à la route configurée. */
  timeoutMs?: number;
  /** D'où vient la liste : pour le journal. */
  source: "table" | "env" | "defaut";
  /** Routes retirées parce que le profil ou le client ne les autorise pas. */
  excluded: ModelRef[];
}

export interface ResolveInput {
  rules: readonly RouteRule[];
  env: Record<string, string | undefined>;
  task: TaskName;
  profile: AiProfile;
  defaultModel: string;
  dataClass: "public" | "client_confidential";
  allowedProviders?: readonly Provider[];
}

export function resolveRoutes(input: ResolveInput): ResolvedRoutes {
  const rule = input.rules.find((candidate) => candidate.enabled && candidate.task === input.task && candidate.profile === input.profile && candidate.chain.length > 0);
  const fromEnv = rule ? null : envChain(input.env, input.task, input.profile);
  const specs = rule?.chain ?? fromEnv ?? [input.defaultModel];
  const source: ResolvedRoutes["source"] = rule ? "table" : fromEnv ? "env" : "defaut";

  let refs = specs.map(parseModelSpec);
  // Compatibilité : BRIEFS_MODEL remplace la première route des brèves (consigne §5).
  if (input.task === "breves" && input.env.BRIEFS_MODEL?.trim() && refs.length > 0) {
    refs = [parseModelSpec(input.env.BRIEFS_MODEL), ...refs.slice(1)];
  }

  const profileProviders = providersForProfile(input.profile);
  const clientProviders = input.dataClass === "client_confidential" ? input.allowedProviders : undefined;
  const allowed = (ref: ModelRef) => profileProviders.includes(ref.provider) && (!clientProviders || clientProviders.includes(ref.provider));
  return {
    chain: refs.filter(allowed),
    timeoutMs: rule?.timeoutMs,
    source,
    excluded: refs.filter((ref) => !allowed(ref)),
  };
}

/** Lignes de la table ai_routes (colonnes en minuscules avec soulignés) → règles ; les lignes illisibles sont ignorées. */
export function rulesFromRows(rows: unknown): RouteRule[] {
  if (!Array.isArray(rows)) return [];
  const rules: RouteRule[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const chain = Array.isArray(row.chain) ? row.chain.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim()) : [];
    if (typeof row.task !== "string" || !isAiProfile(row.profile) || chain.length === 0) continue;
    const timeout = Number(row.timeout_ms);
    rules.push({
      task: row.task,
      profile: row.profile,
      chain,
      enabled: row.enabled !== false,
      ...(Number.isFinite(timeout) && timeout > 0 ? { timeoutMs: timeout } : {}),
    });
  }
  return rules;
}
