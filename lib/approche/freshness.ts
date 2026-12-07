import { AUTOMATIC_SERIES } from "./keys";
import { unitFamily } from "./measures";
import type { Observation } from "./schema";

// Fraîcheur des chiffres : une mesure ancienne reste affichée, mais comme une valeur historique, jamais comme la situation actuelle.
// Règle générique (aucun pays ni aucune série en particulier) : seul l'âge du millésime compte. Une mesure plus récente documentée
// sur le même sujet est montrée à côté, avec sa propre définition ; elle ne remplace jamais la série.

/** Réglages de fraîcheur, en années. C'est le seul endroit à modifier pour changer les seuils. */
export const FRESHNESS_RULES = {
  /** Âge à partir duquel une mesure d'un sujet qui bouge vite est « ancienne ». */
  fastAfterYears: 3,
  /** Âge à partir duquel les autres mesures chiffrées sont « anciennes ». */
  slowAfterYears: 4,
  /** Âge maximal d'une mesure présentée comme « récente » à côté d'une valeur ancienne. */
  recentMaxAgeYears: 2,
  /** Sujets qui bougent vite. */
  fastSubjects: ["population", "gdp", "gdp_per_capita", "growth", "inflation", "unemployment", "public_debt"] as readonly string[],
};
export type FreshnessRules = typeof FRESHNESS_RULES;

/** Préfixes de clés qui désignent le même sujet qu'une tuile (même grandeur, quelle que soit la source). */
const SUBJECT_PREFIXES: readonly [prefix: string, subject: string][] = [
  ["demography.population", "population"],
  ["economy.gdp_nominal", "gdp"],
  ["economy.gdp_per_capita", "gdp_per_capita"],
  ["economy.gdp_growth", "growth"],
  ["economy.growth", "growth"],
  ["economy.inflation", "inflation"],
  ["economy.unemployment", "unemployment"],
  ["labour.unemployment", "unemployment"],
  ["economy.public_debt", "public_debt"],
  ["research.rd", "rd"],
];

export function subjectOf(observation: Pick<Observation, "key" | "topic">): string | null {
  const byKey = SUBJECT_PREFIXES.find(([prefix]) => observation.key.startsWith(prefix));
  if (byKey) return byKey[1];
  return AUTOMATIC_SERIES.find((series) => series.topic === observation.topic)?.topic ?? null;
}

/** Dernière année citée par une période (« 2026-07 » → 2026, « 2025-2026 » → 2026, « 2024/25 » → 2024). */
export function periodYear(period: string): number | null {
  const years = period.match(/(?:19|20)\d{2}/g);
  return years ? Math.max(...years.map(Number)) : null;
}

/** Une projection ou un objectif n'est pas une mesure constatée. */
export function isForecast(observation: Pick<Observation, "key" | "referencePeriod">, now: number): boolean {
  return /projection|target|forecast/i.test(observation.key) || (periodYear(observation.referencePeriod) ?? 0) > now;
}

/** Millésime d'une mesure chiffrée devenue ancienne, sinon null. La géographie, les institutions et la vie politique ne « vieillissent » pas. */
export function staleYear(observation: Observation, now: number, rules: FreshnessRules = FRESHNESS_RULES): number | null {
  if (typeof observation.value !== "number" || /^(geography|institutions|politics|identity)\./.test(observation.key)) return null;
  const year = periodYear(observation.referencePeriod);
  if (year === null) return null;
  const subject = subjectOf(observation);
  return now - year >= (subject && rules.fastSubjects.includes(subject) ? rules.fastAfterYears : rules.slowAfterYears) ? year : null;
}

/**
 * Mesures récentes documentées sur le même sujet qu'une valeur ancienne : constatées (ni projection ni objectif), dans une unité de
 * même famille, d'un millésime plus récent que la série et pas trop vieux (`recentMaxAgeYears`). De la plus récente à la plus ancienne.
 */
export function recentMeasures(anchor: Observation, candidates: readonly Observation[], now: number, rules: FreshnessRules = FRESHNESS_RULES): Observation[] {
  const subject = subjectOf(anchor);
  const anchorYear = periodYear(anchor.referencePeriod);
  if (!subject || anchorYear === null) return [];
  return candidates
    .filter((other) => {
      const year = periodYear(other.referencePeriod);
      return (
        other.id !== anchor.id &&
        typeof other.value === "number" &&
        subjectOf(other) === subject &&
        unitFamily(other.unit) === unitFamily(anchor.unit) &&
        !isForecast(other, now) &&
        year !== null &&
        year > anchorYear &&
        now - year <= rules.recentMaxAgeYears
      );
    })
    .sort((a, b) => b.referencePeriod.localeCompare(a.referencePeriod));
}
