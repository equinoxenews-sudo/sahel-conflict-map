// Supervision V1, Lot 3 : lecture, côté SERVEUR, des données publiques du site (articles analysés et signalements médiatiques)
// pour le périmètre d'une Supervision. Clé serveur (service_role) : les tables n'ont aucune lecture publique en préproduction.
// Jamais d'appel IA ici, jamais d'écriture : lecture seule.

import { citesCountry } from "../collect/countries";
import { countryNames } from "../collect/queries";
import { adminDb, type Db } from "../core/store";
import type { ScopeSnapshot } from "../core/majorChange";
import type { BoardEvent } from "../dashboard/fixtures";
import { byRecency, dedupeEvents } from "./dedupe";
import { triageKey } from "../triage/run";
import { groupStories } from "./stories";
import { briefToEvent, eventToEvent, matchCountry, matchToEvent, type BriefRow, type CountryMatch, type EventRow, type MatchRow } from "./mapping";

export const HISTORY_DAYS = 90;
export const ARTICLE_LIMIT = 1500;
export const SIGNAL_LIMIT = 2000;
export const PUBLICATION_LIMIT = 1500;

const BRIEF_COLUMNS = "id, zone_slug, title, summary, source_urls, source_domains, published_at, countries, primary_theme, event_type, importance, veracity, source_count, place_name, place_country, latitude, longitude";
const MATCH_COLUMNS = "theme, reason, terms, place_name, latitude, longitude, geo_precision, geo_source, sv_items(id, url, title, excerpt, source_name, published_at)";
const MATCH_COLUMNS_BASIC = "theme, reason, terms, sv_items(id, url, title, excerpt, source_name, published_at)";
const EVENT_COLUMNS = "id, event_date, country, latitude, longitude, category, source, num_mentions, summary";

export interface BoardData {
  events: BoardEvent[];
  countries: { iso3: string; name: string }[];
  coverage: {
    articles: number;
    signals: number;
    /** Publications de presse collectées pour cette Supervision (moteur de veille, sans IA). */
    publications: number;
    /** Entrées regroupées car elles décrivent la même publication (voir dedupe.ts). */
    merged: number;
    /** Publications de presse absorbées dans une histoire déjà présente (titres très proches, voir stories.ts). */
    grouped: number;
    /** Premier et dernier fait retrouvés (ISO) ; null s'il n'y en a aucun. */
    earliest: string | null;
    latest: string | null;
    /** Vrai si une limite de lecture a été atteinte : le tableau ne montre alors pas tout. */
    truncated: boolean;
    /** Les modules combinent le pays d'un article (champ « countries »), son lieu et les libellés de pays des signalements. */
    method: string;
  };
  /** Vrai tant que la base lue est un ÉCHANTILLON (préproduction). */
  sample: boolean;
  /** Publications retenues par les règles mais écartées par le tri IA. */
  aside: BoardEvent[];
}

export class DataError extends Error {}

/** Pays du périmètre : seule une zone « pays » est lue pour l'instant (les zones en cercle viendront avec la collecte dédiée). */
export function countriesOf(snapshot: ScopeSnapshot): CountryMatch[] {
  const zone = snapshot.scope.primaryZone;
  const codes = zone.kind === "countries" ? zone.codes : [];
  return codes.map((code) => matchCountry(code)).filter((match): match is CountryMatch => match !== null);
}

const quoted = (value: string) => `"${value.replace(/"/g, "")}"`;

/** La table n'existe pas encore (script SQL du moteur de veille pas exécuté) : on affiche le reste plutôt que d'échouer. */
const isMissingTable = (error: { code?: string; message?: string }) => error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");

/** Rattachements de la Supervision. Si les colonnes de position n'existent pas encore (script du dictionnaire pas exécuté), on relit sans elles. */
async function readMatches(client: Db, supervisionId: string): Promise<{ data: unknown[] | null; error: { code?: string; message?: string } | null }> {
  // Seuls les rattachements VISIBLES (hidden_at vide) : un rattachement masqué ne correspond plus au périmètre (voir collect/reevaluate.ts).
  const select = (columns: string, visibleOnly: boolean) => {
    const query = client.from("sv_matches").select(columns).eq("supervision_id", supervisionId);
    return (visibleOnly ? query.is("hidden_at", null) : query).order("matched_at", { ascending: false }).limit(PUBLICATION_LIMIT);
  };
  // Avec la photo d'abord ; sans elle si la colonne n'existe pas encore.
  const read = async (columns: string, visibleOnly: boolean) => {
    const extended = (extra: string) => select(columns.replace("published_at)", `published_at, ${extra})`), visibleOnly);
    const full = await extended("image_url, title_fr, excerpt_fr");
    if (!full.error || !/image_url|title_fr|excerpt_fr/i.test(full.error.message ?? "")) return full;
    const withImage = await extended("image_url");
    return withImage.error && /image_url/i.test(withImage.error.message ?? "") ? select(columns, visibleOnly) : withImage;
  };
  const missingColumn = (error: { code?: string; message?: string } | null) => Boolean(error && (error.code === "42703" || /column .* does not exist/i.test(error.message ?? "")));
  const withAi = await read(`ai_key, ai_keep, ai_important, ai_nature, ${MATCH_COLUMNS}`, true);
  if (!missingColumn(withAi.error)) return withAi;
  const first = await read(MATCH_COLUMNS, true);
  if (!missingColumn(first.error)) return first;
  const withoutHiding = await read(MATCH_COLUMNS, false); // colonne de masquage absente (script du Lot 5b pas exécuté)
  if (!missingColumn(withoutHiding.error)) return withoutHiding;
  return read(MATCH_COLUMNS_BASIC, false);
}

export function aboutCountries(row: Pick<BriefRow, "title" | "place_country">, countries: readonly CountryMatch[]): boolean {
  return countries.some((country) => row.place_country === country.name || citesCountry(row.title, country.iso3, countryNames(country.iso3)?.names ?? [country.name]).verdict === "sure");
}

export async function loadBoardData(snapshot: ScopeSnapshot, now: Date = new Date(), client: Db = adminDb(), supervisionId?: string): Promise<BoardData> {
  const countries = countriesOf(snapshot);
  const sample = process.env.SUPERVISION_DATA_SAMPLE !== "0";
  const method = "Articles rattachés au pays (champ « pays » ou lieu) et signalements médiatiques portant ce pays. Un article qui n'a pas de pays renseigné peut manquer.";
  if (countries.length === 0) {
    return { events: [], countries: [], coverage: { articles: 0, signals: 0, publications: 0, merged: 0, grouped: 0, earliest: null, latest: null, truncated: false, method }, sample, aside: [] };
  }
  const since = new Date(now.getTime() - HISTORY_DAYS * 86_400_000);
  const codes = countries.map((country) => country.iso3).join(",");
  const frenchNames = countries.map((country) => quoted(country.name)).join(",");
  const eventNames = [...new Set(countries.flatMap((country) => country.eventNames))];

  const readArticles = (columns: string) =>
    client
      .from("zone_briefs")
      .select(columns)
      .or(`countries.ov.{${codes}},place_country.in.(${frenchNames})`)
      .gte("published_at", since.toISOString())
      .order("published_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(ARTICLE_LIMIT);

  const [articles, signals, matches] = await Promise.all([
    // La colonne d'image n'existe pas dans toutes les bases (préproduction) : on relit sans elle.
    (async () => {
      const withImage = await readArticles(`${BRIEF_COLUMNS}, image_url`);
      return withImage.error && (withImage.error.code === "42703" || /column .* does not exist/i.test(withImage.error.message ?? "")) ? readArticles(BRIEF_COLUMNS) : withImage;
    })(),
    client
      .from("conflict_events")
      .select(EVENT_COLUMNS)
      .in("country", eventNames)
      .gte("event_date", since.toISOString().slice(0, 10))
      .order("event_date", { ascending: false })
      // Des centaines de signalements partagent la même date : sans départage, l'ordre (donc le représentant d'un doublon, donc
      // l'identifiant d'une alerte) pouvait changer d'un chargement à l'autre.
      .order("id", { ascending: true })
      .limit(SIGNAL_LIMIT),
    supervisionId ? readMatches(client, supervisionId) : Promise.resolve({ data: [] as unknown[], error: null as { code?: string; message?: string } | null }),
  ]);
  if (articles.error) throw new DataError(`Lecture des articles impossible : ${articles.error.message}`);
  if (signals.error) throw new DataError(`Lecture des signalements impossible : ${signals.error.message}`);

  if (matches.error && !isMissingTable(matches.error)) throw new DataError(`Lecture des publications impossible : ${matches.error.message}`);
  const matchRows = (matches.error ? [] : (matches.data ?? [])) as unknown as MatchRow[];
  const placeLabel = countries.map((country) => country.name).join(", ");
  const aiKey = triageKey(snapshot);
  const allPublications = matchRows.flatMap((row) => matchToEvent(row, placeLabel, aiKey) ?? []).filter((event) => Date.parse(event.at) >= since.getTime());
  // Mises à part par le tri IA : consultables, mais hors du flux, des alertes et des comptes.
  const aside = allPublications.filter((event) => event.ai?.aside).sort(byRecency).slice(0, 100);
  const publicationEvents = allPublications.filter((event) => !event.ai?.aside);
  // Un article étiqueté avec de nombreux pays n'entre que s'il se passe dans un pays surveillé ou si son TITRE le cite.
  const articleRows = ((articles.data ?? []) as unknown as BriefRow[]).filter((row) => aboutCountries(row, countries));
  const signalRows = (signals.data ?? []) as unknown as EventRow[];
  const sorted = [...articleRows.map(briefToEvent), ...signalRows.map(eventToEvent), ...publicationEvents].sort(byRecency);
  const deduped = dedupeEvents(sorted);
  const merged = deduped.merged;
  // Même histoire racontée par plusieurs médias (titres très proches, 72 h) : regroupée sous la publication la plus ancienne.
  const { events, grouped } = groupStories(deduped.events);
  // Le français est posé APRÈS le regroupement, qui compare les titres d'origine entre eux.
  const french = new Map<string, { title: string; summary: string | null | undefined }>(matchRows.flatMap((row) => (row.sv_items?.title_fr ? [[`p-${row.sv_items.id}`, { title: row.sv_items.title_fr, summary: row.sv_items.excerpt_fr }] as const] : [])));
  const inFrench = <T extends { id: string; title: string; summary?: string }>(event: T): T => {
    const found = french.get(event.id);
    return found ? { ...event, title: found.title, summary: found.summary ?? event.summary } : event;
  };
  return {
    events: events.map(inFrench),
    aside: aside.map(inFrench),
    countries: countries.map(({ iso3, name }) => ({ iso3, name })),
    coverage: {
      articles: events.filter((event) => event.kind === "article").length,
      signals: events.filter((event) => event.kind === "signal").length,
      publications: events.filter((event) => event.kind === "publication").length,
      merged,
      grouped,
      earliest: events.length ? events[events.length - 1].at : null,
      latest: events.length ? events[0].at : null,
      truncated: articleRows.length >= ARTICLE_LIMIT || signalRows.length >= SIGNAL_LIMIT || matchRows.length >= PUBLICATION_LIMIT,
      method,
    },
    sample,
  };
}
