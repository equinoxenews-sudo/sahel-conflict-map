// Choix de la route d'un appel. Phase 1 : une seule route possible (Anthropic) ; la syntaxe `fournisseur:modèle` est déjà
// comprise pour que la configuration (variables comme BRIEFS_MODEL, table de routes en phase 3) n'ait pas à changer de forme.
import type { ModelRef, Provider } from "./types";

const PROVIDERS: readonly Provider[] = ["anthropic", "openai", "mistral", "openai-compatible"];

/** « anthropic:claude-haiku-5-5 » ou « claude-haiku-5-5 » (un nom seul désigne Anthropic). */
export function parseModelSpec(spec: string): ModelRef {
  const trimmed = spec.trim();
  const colon = trimmed.indexOf(":");
  if (colon > 0) {
    const prefix = trimmed.slice(0, colon) as Provider;
    if (PROVIDERS.includes(prefix)) return { provider: prefix, model: trimmed.slice(colon + 1) };
  }
  return { provider: "anthropic", model: trimmed };
}

/** Phase 1 : seul l'adaptateur Anthropic existe ; une autre route est refusée clairement plutôt que d'appeler le mauvais service. */
export function requireAnthropic(ref: ModelRef): string {
  if (ref.provider !== "anthropic") {
    throw new Error(`Fournisseur « ${ref.provider} » pas encore disponible (phase 2) : route ${ref.provider}:${ref.model}`);
  }
  return ref.model;
}
