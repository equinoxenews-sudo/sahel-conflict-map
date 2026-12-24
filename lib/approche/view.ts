import { formatDate, formatUnit, formatValue } from "./formatters";
import { isForecast, periodYear, recentMeasures, staleYear, subjectOf } from "./freshness";
import { isOtherSourceOf, normalizeScope, sameQuantity } from "./measures";
import { conflictingObservations, isVisible, publishedObservations, publishedRelationships } from "./sourceRegistry";
import type { CountryData, Observation, SourceRecord } from "./schema";

// Données prêtes à afficher : tout le texte (valeur, unité, période, sources) est mis en forme ici, côté serveur, à partir des
// observations publiées. Les composants n'écrivent jamais un chiffre à la main.

export interface SourceView {
  id: string;
  title: string;
  publisher: string;
  url: string;
  license: string;
  licenseUrl: string | null;
  reuse: "allowed" | "citation_only" | "unknown";
  accessedAt: string;
  /** Date de publication de la page, de la série ou du rapport, quand elle est connue. */
  publishedAt: string | null;
  notes: string | null;
}

/** Une autre mesure du même sujet, avec de quoi la distinguer : organisme, période, périmètre, nature, méthode et lien vers la source. */
export interface OtherMeasure {
  label: string;
  value: string;
  unit: string;
  period: string;
  scope: string;
  publisher: string;
  kind: string;
  methodology: string;
  uncertainty: string | null;
  sourceTitle: string;
  sourceUrl: string;
  /** Écart relatif avec la valeur de la tuile, en %, seulement si valeur, unité, période et périmètre sont identiques ; sinon null. */
  gapPercent: string | null;
  gapUnit: "%" | "point(s)";
}

export interface MetricView {
  key: string;
  /** Libellé propre à l'observation (ex. nom d'une branche économique), sinon vide. */
  label: string;
  /** Valeur chiffrée brute, pour dessiner une part ou une barre (jamais affichée telle quelle). */
  raw: number | null;
  value: string;
  unit: string;
  period: string;
  scope: string;
  methodology: string;
  kind: string;
  verifiedAt: string;
  /** « En fonction depuis » : début de validité, quand une source le donne. */
  validFrom: string | null;
  /** Incertitude connue de la valeur (révision, marge, estimation), quand la source la donne. */
  uncertainty: string | null;
  sources: SourceView[];
  /** Autres mesures du même sujet (autre organisme, autre période), jamais fondues en une moyenne. */
  others: OtherMeasure[];
  /** Valeurs des périodes précédentes pour la courbe, de la plus ancienne à la plus récente. */
  series: { period: string; value: number }[];
  /** Valeur ancienne : affichée comme historique, avec les mesures récentes documentées sur le même sujet (jamais substituées). */
  stale?: { year: number; recent: OtherMeasure[] };
  /** Divergences signalées par la fiche sur la même grandeur. `samePeriod` : l'une porte sur la même année que la valeur affichée. */
  disputes?: { samePeriod: boolean; measures: OtherMeasure[] };
  /** Observation au statut « conflicting » : consultable, jamais présentée comme vérifiée. */
  conflicting?: boolean;
}

const KIND_LABELS: Record<Observation["dataKind"], string> = {
  observed: "Donnée observée",
  calculated: "Donnée calculée",
  official_statement: "Déclaration officielle",
  editorial_analysis: "Analyse éditoriale",
};

function sourceView(source: SourceRecord): SourceView {
  return {
    id: source.id,
    title: source.title,
    publisher: source.publisher,
    url: source.canonicalUrl,
    license: source.license ?? "Licence non vérifiée",
    licenseUrl: source.licenseUrl ?? null,
    reuse: source.reuse === "allowed" ? "allowed" : source.reuse === "citation_only" ? "citation_only" : "unknown",
    accessedAt: formatDate(source.accessedAt),
    publishedAt: source.publishedAt ? formatDate(source.publishedAt) : null,
    notes: source.methodNotes ?? null,
  };
}

/**
 * Écart entre deux mesures du même sujet (relatif, en % ; en POINTS quand la mesure est elle-même un pourcentage), SEULEMENT si elles sont comparables : deux nombres, même unité et même
 * devise, même période de référence, même périmètre. Sinon null : on ne calcule jamais un écart entre des définitions, des dates
 * ou des unités différentes, et on ne désigne jamais la « bonne » valeur.
 */
export function comparableGap(base: Observation, other: Observation): string | null {
  if (typeof base.value !== "number" || typeof other.value !== "number" || base.value === 0) return null;
  if (base.unit !== other.unit || (base.currency ?? null) !== (other.currency ?? null)) return null;
  if (base.referencePeriod !== other.referencePeriod || normalizeScope(base.geographicScope) !== normalizeScope(other.geographicScope)) return null;
  const gap = gapUnit(base) === "point(s)" ? other.value - base.value : ((other.value - base.value) / Math.abs(base.value)) * 100;
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(gap);
}

/** Entre deux pourcentages, un écart se dit en points : 75,7 % contre 79,8 % font 4,1 points, pas « 5 % ». */
export function gapUnit(base: Observation): "%" | "point(s)" {
  return base.unit?.trim().startsWith("%") ? "point(s)" : "%";
}

function measureView(other: Observation, anchor: Observation, sources: Map<string, SourceRecord>): OtherMeasure {
  const source = sources.get(other.sourceIds[0]);
  return {
    label: other.label ?? "",
    value: formatValue(other),
    unit: formatUnit(other),
    period: other.referencePeriod,
    scope: other.geographicScope,
    publisher: source?.publisher ?? "",
    kind: KIND_LABELS[other.dataKind],
    methodology: other.methodology,
    uncertainty: other.uncertainty ?? null,
    sourceTitle: source?.title ?? "",
    sourceUrl: source?.canonicalUrl ?? "",
    gapPercent: comparableGap(anchor, other),
    gapUnit: gapUnit(anchor),
  };
}

function baseView(observation: Observation, sources: Map<string, SourceRecord>): MetricView {
  return {
    key: observation.key,
    label: observation.label ?? "",
    raw: typeof observation.value === "number" ? observation.value : null,
    value: formatValue(observation),
    unit: formatUnit(observation),
    period: observation.referencePeriod,
    scope: observation.geographicScope,
    methodology: observation.methodology,
    kind: KIND_LABELS[observation.dataKind],
    verifiedAt: observation.verifiedAt ? formatDate(observation.verifiedAt) : "non vérifiée",
    validFrom: observation.validFrom ? formatDate(observation.validFrom) : null,
    uncertainty: observation.uncertainty ?? null,
    sources: observation.sourceIds.flatMap((id) => (sources.has(id) ? [sourceView(sources.get(id) as SourceRecord)] : [])),
    others: [],
    series: observation.history,
  };
}

/**
 * Observations publiées d'une fiche, indexées par clé, avec leurs sources. Une fiche non publiée ne donne rien.
 * `now` : année de référence pour juger l'ancienneté d'une mesure (année du rendu par défaut).
 */
export function metricViews(data: CountryData, now: number = new Date().getFullYear()): Map<string, MetricView> {
  const published = publishedObservations(data);
  const disputed = conflictingObservations(data);
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  const views = new Map<string, MetricView>();
  for (const observation of published) {
    const view = baseView(observation, sources);
    view.others = published
      // « Autres sources » : même sujet, mais lu dans une autre source. Deux mesures d'une même source (production et consommation d'un même
      // bilan, branches d'un même tableau) sont des notions distinctes, pas deux versions d'une même valeur.
      .filter((other) => isOtherSourceOf(observation, other))
      .map((other) => measureView(other, observation, sources));

    const year = staleYear(observation, now);
    if (year !== null) view.stale = { year, recent: recentMeasures(observation, published, now).map((other) => ({ ...measureView(other, observation, sources), gapPercent: null })) };

    // Jamais de contradiction déduite d'un écart de chiffres : seul le statut « conflicting » posé par la fiche en crée une.
    const subject = subjectOf(observation);
    const conflicts = subject
      ? disputed.filter((other) => subjectOf(other) === subject && sameQuantity(observation, other, data.name) && isForecast(other, now) === isForecast(observation, now))
      : [];
    if (conflicts.length > 0) {
      view.disputes = {
        samePeriod: conflicts.some((other) => periodYear(other.referencePeriod) === periodYear(observation.referencePeriod)),
        // Aucun écart chiffré face à une valeur contestée : on montre la divergence, on ne la mesure pas.
        measures: conflicts.map((other) => ({ ...measureView(other, observation, sources), gapPercent: null })),
      };
    }
    views.set(observation.key, view);
  }
  return views;
}

/**
 * Observations aux sources contradictoires, indexées par clé. Gardées à part des valeurs publiées : aucun graphique, calcul ni
 * badge ne doit les prendre pour des faits (pas de valeur brute ni de courbe).
 */
export function conflictViews(data: CountryData): Map<string, MetricView> {
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  return new Map(conflictingObservations(data).map((observation) => [observation.key, { ...baseView(observation, sources), raw: null, series: [], conflicting: true }]));
}

/** Affirmations vérifiées, dans l'ordre du fichier, avec leurs sources. */
export function claimViews(data: CountryData): { id: string; statement: string; sources: SourceView[] }[] {
  if (!isVisible(data)) return [];
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  return data.claims
    .filter((claim) => claim.status === "verified")
    .map((claim) => ({ id: claim.id, statement: claim.statement, sources: claim.sourceIds.flatMap((id) => (sources.has(id) ? [sourceView(sources.get(id) as SourceRecord)] : [])) }));
}

/** Valeurs en attente de vérification : jamais affichées comme des faits, mais comptées pour que le suivi éditorial les voie. */
export function pendingObservations(data: CountryData): { key: string; reason: string }[] {
  return data.observations.filter((observation) => observation.status === "pending").map((observation) => ({ key: observation.key, reason: observation.methodology }));
}

export interface RelationView {
  id: string;
  targetName: string;
  targetIso2: string | null;
  type: "treaty" | "cooperation" | "tension";
  title: string;
  topics: string[];
  summary: string;
  validFrom: string | null;
  reviewedAt: string;
  sources: SourceView[];
}

/** Relations vérifiées avec leurs sources, dans l'ordre du fichier. */
export function relationViews(data: CountryData): RelationView[] {
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  return publishedRelationships(data).map((relationship) => ({
    id: relationship.id,
    targetName: relationship.targetName,
    targetIso2: relationship.targetIso2 ?? null,
    type: relationship.relationType,
    title: relationship.title,
    topics: relationship.topics,
    summary: relationship.summary,
    validFrom: relationship.validFrom ? formatDate(relationship.validFrom) : null,
    reviewedAt: formatDate(relationship.lastReviewedAt),
    sources: relationship.sourceIds.flatMap((id) => (sources.has(id) ? [sourceView(sources.get(id) as SourceRecord)] : [])),
  }));
}

/** Toutes les sources d'une fiche, indexées par identifiant (pour les fiches d'éléments et d'objets de carte). */
export function sourceViewMap(data: CountryData): Record<string, SourceView> {
  return Object.fromEntries(data.sources.map((source) => [source.id, sourceView(source)]));
}
