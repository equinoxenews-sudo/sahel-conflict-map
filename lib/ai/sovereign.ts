// Instance souveraine (phase 5) : une installation d'Équinoxe déclarée « souveraine » (variable AI_INSTANCE_PROFILE=souverain) n'appelle
// que Mistral ou le point d'accès désigné, pour TOUS les traitements, quel que soit le chemin de code emprunté.
// C'est une garantie d'instance, plus forte que le profil d'un compte : elle est appliquée à l'aiguillage même (lib/ai/generate.ts),
// donc un traitement qui n'a pas encore de version souveraine (brèves, synthèses de zone, points de situation) est REFUSÉ plutôt que de partir chez Anthropic.
import { providersForProfile } from "./routes";
import { AiRouteRefusedError, type AiProfile, type Provider, type TaskName } from "./types";

export function instanceProfile(env: Record<string, string | undefined> = process.env): AiProfile {
  return env.AI_INSTANCE_PROFILE?.trim().toLowerCase() === "souverain" ? "souverain" : "standard";
}

/** Le profil réellement appliqué : celui de l'instance l'emporte sur celui du compte ou de l'appelant (jamais l'inverse). */
export function effectiveProfile(requested: AiProfile | undefined, env: Record<string, string | undefined> = process.env): AiProfile {
  return instanceProfile(env) === "souverain" ? "souverain" : (requested ?? "standard");
}

/** Refuse un fournisseur non autorisé par l'instance. Appelé à l'aiguillage de chaque point d'entrée. */
export function assertInstanceAllows(provider: Provider, task: TaskName | undefined, env: Record<string, string | undefined> = process.env): void {
  if (instanceProfile(env) === "standard") return;
  if (providersForProfile("souverain").includes(provider)) return;
  throw new AiRouteRefusedError(
    `Instance souveraine : le fournisseur « ${provider} » est interdit${task ? ` (tâche « ${task} »)` : ""}. Cette tâche n'a pas de version souveraine ou sa route n'est pas configurée.`,
  );
}

/** Chemin de code de chaque tâche : « run » peut être routé vers Mistral ; « anthropic-seul » (flux, recherche web) ne le peut pas encore. */
export const TASK_PATHS: Record<TaskName, { path: "run" | "anthropic-seul"; label: string }> = {
  breves: { path: "anthropic-seul", label: "Brèves de zone (réponse en flux)" },
  "synthese-zone": { path: "anthropic-seul", label: "Synthèses de zone (recherche web)" },
  psit: { path: "anthropic-seul", label: "Points de situation (PSIT)" },
  "veille-osint": { path: "run", label: "Veille OSINT hebdomadaire" },
  supervision: { path: "run", label: "Supervision : synthèses, traductions, suggestions" },
  tri: { path: "run", label: "Supervision : tri des titres" },
  "traduction-osint": { path: "run", label: "Traduction de la fiche OSINT" },
  essai: { path: "run", label: "Scripts d'essai (hors produit)" },
};
