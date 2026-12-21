// Rapport de conformité d'une instance souveraine : pour chaque tâche, ce qui partirait réellement, et chez qui. Module pur, testé à part.
import { providersForProfile, resolveRoutes, type RouteRule } from "./routes";
import { instanceProfile, TASK_PATHS } from "./sovereign";
import type { Provider, TaskName } from "./types";

export type TaskStatus = "ok" | "sans-route" | "sans-cle" | "refusee";

export interface TaskReport {
  task: TaskName;
  label: string;
  status: TaskStatus;
  /** Routes qui serviraient, dans l'ordre. */
  chain: string[];
  detail: string;
}

export interface SovereignReport {
  instance: "standard" | "souverain";
  tasks: TaskReport[];
  /** Vrai si l'instance est souveraine et qu'aucune tâche ne peut partir chez un fournisseur interdit. */
  conformant: boolean;
}

const KEY_ENV: Record<Provider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  mistral: "MISTRAL_API_KEY",
  "openai-compatible": "AI_COMPATIBLE_BASE_URL",
};

export function sovereignReport(rules: readonly RouteRule[], env: Record<string, string | undefined>): SovereignReport {
  const instance = instanceProfile(env);
  const allowed = providersForProfile("souverain");
  const tasks = (Object.keys(TASK_PATHS) as TaskName[])
    .filter((task) => task !== "essai")
    .map((task): TaskReport => {
      const { path, label } = TASK_PATHS[task];
      if (path === "anthropic-seul") {
        return { task, label, status: "refusee", chain: [], detail: "Pas de version souveraine : la tâche est refusée (rien ne part, elle ne tourne pas)." };
      }
      const resolved = resolveRoutes({ rules, env, task, profile: "souverain", defaultModel: "claude-haiku-5-5", dataClass: "client_confidential" });
      const chain = resolved.chain.map((ref) => `${ref.provider}:${ref.model}`);
      if (chain.length === 0) {
        return { task, label, status: "sans-route", chain, detail: "Aucune route souveraine configurée : la tâche est refusée. Ajouter une route Mistral (table ai_routes ou AI_ROUTE_*_SOUVERAIN)." };
      }
      const missing = resolved.chain.filter((ref) => allowed.includes(ref.provider) && !env[KEY_ENV[ref.provider]]?.trim()).map((ref) => KEY_ENV[ref.provider]);
      if (missing.length > 0) return { task, label, status: "sans-cle", chain, detail: `Variable manquante : ${[...new Set(missing)].join(", ")}.` };
      return { task, label, status: "ok", chain, detail: `Part uniquement chez : ${[...new Set(resolved.chain.map((ref) => ref.provider))].join(", ")}.` };
    });
  return { instance, tasks, conformant: instance === "souverain" };
}
