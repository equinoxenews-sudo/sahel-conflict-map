// Alerte de repli (consigne §6) : plus de 5 % des appels d'une tâche se replient sur 24 h. Fonction pure, à brancher sur les lignes d'ai_usage.
export interface UsageRow {
  /** Tâche (colonne job d'ai_usage). */
  job: string;
  /** Colonne fallback_from : liste des routes essayées avant, vide ou absente si aucun repli. */
  fallback_from?: unknown[] | null;
}

export interface FallbackRate {
  job: string;
  calls: number;
  fallbacks: number;
  rate: number;
}

export function fallbackRates(rows: readonly UsageRow[]): FallbackRate[] {
  const byJob = new Map<string, { calls: number; fallbacks: number }>();
  for (const row of rows) {
    const entry = byJob.get(row.job) ?? { calls: 0, fallbacks: 0 };
    entry.calls += 1;
    if (Array.isArray(row.fallback_from) && row.fallback_from.length > 0) entry.fallbacks += 1;
    byJob.set(row.job, entry);
  }
  return [...byJob].map(([job, { calls, fallbacks }]) => ({ job, calls, fallbacks, rate: calls === 0 ? 0 : fallbacks / calls }));
}

/** Tâches à signaler : taux de repli au-dessus du seuil, avec assez d'appels pour que le chiffre ait un sens. */
export function fallbackAlerts(rows: readonly UsageRow[], threshold = 0.05, minCalls = 10): FallbackRate[] {
  return fallbackRates(rows).filter((entry) => entry.calls >= minCalls && entry.rate > threshold);
}
