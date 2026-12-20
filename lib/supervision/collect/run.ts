// Supervision V1, Lot 4 : un passage de collecte pour UNE Supervision. SANS IA : recherche Google Actualités (flux RSS public),
// correspondance déterministe, rangement idempotent, journal.
//
// Garanties :
//  - l'ouverture du passage est atomique (sv_begin_collection) : propriétaire vérifié, pas de passage simultané, intervalle minimal ;
//  - relancer un passage ne crée jamais de doublon (publication unique par adresse canonique, rattachement unique par Supervision) ;
//  - chaque passage laisse une ligne de journal, même en cas d'échec ;
//  - un flux en panne n'arrête pas les autres : le passage est alors « partiel », jamais présenté comme complet ;
//  - une PANNE (réseau, refus, document illisible, temps écoulé) n'est jamais confondue avec un flux lu qui ne contient rien de nouveau.

import { fetchPublicText } from "../../safeFetch";
import { addPagePhotos, type PageReader } from "./photos";
import { translatePublications } from "../translate/run";
import { COUNTRY_CODES } from "../../countryCodes";
import { fetchFeedChecked as realFetchFeedChecked, type FeedItem, type FeedRead } from "../../rss";
import { GEO_SOURCE, candidateKeys, locate, type Located, type PlaceRow } from "../geo/gazetteer";
import { StoreError, adminDb, callRpc, getScopeSnapshot, getSupervision, type Db, type FailureCode } from "../core/store";
import { matchItem, type MatchResult } from "./match";
import { THEME_OF_OBJECTIVE, themeOfText } from "./terms";
import { keeps, loadFeedback, triageConfig, triageKey, triageTitles, type TriageConfig, type TriageDeps } from "../triage/run";
import { applyReevaluation, loadStoredMatches, reevaluate } from "./reevaluate";
import { normalizeFeedItem, type ItemRow } from "./normalize";
import { buildQueries, type SearchQuery } from "./queries";
import { MAX_SOURCES, parseSource } from "./sourceInput";
import { fetchSourceChecked as realFetchSourceChecked } from "./sources";

export const DEFAULT_MIN_INTERVAL_MINUTES = 15;
/** Ancienneté maximale d'une publication rangée. */
export const MAX_AGE_DAYS = 30;
const MAX_MATCHED_PER_RUN = 600;
const FETCH_CONCURRENCY = 3;
/** Sources de la veille lues en parallèle : cinq à la fois, une source lente ou en panne n'arrête pas les autres. */
const WATCH_CONCURRENCY = 5;
/** Un passage doit finir avant la limite de l'hébergeur (60 s) : lecture des flux jusqu'à 25 s, tri IA jusqu'à 40 s, le reste sert à ranger. */
const FETCH_BUDGET_MS = 25_000;
const TRIAGE_BUDGET_MS = 40_000;
const CHUNK = 150;
/** Les filtres « in » partent dans l'adresse de la requête : au-delà, la base la refuse (les liens Google Actualités sont très longs). */
const MAX_FILTER_CHARS = 6000;

/** Paquets d'adresses bornés en LONGUEUR totale (et en nombre). Une adresse plus longue que la borne part seule. */
export function chunksByLength(values: readonly string[], maxChars: number = MAX_FILTER_CHARS, maxCount: number = CHUNK): string[][] {
  const out: string[][] = [];
  let size = 0;
  for (const value of values) {
    const length = encodeURIComponent(value).length + 3;
    const last = out[out.length - 1];
    if (!last || last.length >= maxCount || size + length > maxChars) {
      out.push([value]);
      size = length;
    } else {
      last.push(value);
      size += length;
    }
  }
  return out;
}

export interface CollectStats {
  /** Publications traduites en français pendant ce passage. */
  translated?: number;
  queries: number;
  /** Recherches en PANNE (réseau, refus, document illisible, temps écoulé). Une recherche lue sans résultat n'en fait pas partie. */
  failedQueries: number;
  /** Recherches lues correctement mais sans aucune publication. */
  emptyQueries: number;
  /** Détail lisible des pannes de ce passage (au plus 6), par exemple « source t.me/chaine : HTTP 404 ». */
  failureNotes: string[];
  fetched: number;
  skipped: Record<string, number>;
  rejected: number;
  /** Parmi les écartées : parlent du sujet sans rapporter de fait (ou hors-sujet). Montre ce que le filtre « il faut un fait » retire. */
  rejectedTopic: number;
  /** Parmi les écartées : bon sujet mais pays douteux (nom partagé avec un autre lieu). Non affichées. */
  uncertain: number;
  matched: number;
  newItems: number;
  newMatches: number;
  /** Publications retenues auxquelles un lieu a été trouvé dans le texte (dictionnaire GeoNames, sans IA). */
  located: number;
  /** Faux si le dictionnaire de lieux n'est pas installé dans cette base : rien n'est localisé. */
  locationAvailable: boolean;
  /** Rattachements déjà connus MASQUÉS ce passage parce qu'ils ne correspondent plus au périmètre ou aux règles (rien n'est supprimé). */
  hidden: number;
  /** Rattachements masqués RÉTABLIS ce passage (une règle a été assouplie). */
  restored: number;
  /** Faux si la colonne de masquage n'existe pas dans cette base : aucune ré-évaluation. */
  reevaluationAvailable: boolean;
  truncated: boolean;
  /** Sources de la veille lues ce passage, et celles qui n'ont rien rendu. */
  sources: number;
  /** Sources en PANNE ce passage (hors sources lues mais vides). */
  failedSources: number;
  /** Sources lues correctement mais sans publication. */
  emptySources: number;
  /** Tri par IA de ce passage : titres jugés, retenus en plus des règles, mis à part, coût en dollars. */
  aiJudged: number;
  aiAdded: number;
  aiAside: number;
  aiCostUsd: number;
  /** Pourquoi le tri s'est arrêté, sinon null (ou tri éteint). */
  aiStopped: string | null;
}

export type CollectOutcome =
  | { ok: true; runId: string; status: "ok" | "partial" | "failed"; stats: CollectStats }
  | { ok: false; code: FailureCode | "no_queries" | "collect_failed"; detail: Record<string, unknown> };

export interface CollectDeps {
  db?: Db;
  fetchFeed?: (url: string) => Promise<FeedItem[]>;
  /** Lecture d'une recherche qui distingue panne et flux vide ; simulée dans les tests. Prioritaire sur fetchFeed. */
  fetchFeedChecked?: (url: string) => Promise<FeedRead>;
  /** Lecture d'une source qui distingue panne et source vide ; simulée dans les tests. Prioritaire sur fetchSource. */
  fetchSourceChecked?: (url: string) => Promise<FeedRead>;
  /** Lecture d'une source de la veille (flux d'un média, chaîne Telegram) ; simulée dans les tests. */
  fetchSource?: (url: string) => Promise<FeedItem[]>;
  now?: Date;
  /** Lecture de la page d'un article pour sa photo ; simulée dans les tests. */
  fetchPage?: PageReader;
  /** Tri par IA : null = éteint. Par défaut éteint quand le flux est simulé : un test ne doit jamais appeler le fournisseur. */
  triage?: TriageConfig | null;
  call?: TriageDeps["call"];
  /** Appel de traduction ; par défaut le vrai. Simulé dans les tests. */
  translateCall?: TriageDeps["call"];
}

async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const missingTable = (error: { code?: string; message?: string }) => error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");

/** Lieux du dictionnaire dont le nom figure dans les textes, pour les pays donnés. Table absente : « indisponible », sans erreur. */
async function loadPlaceRows(db: Db, texts: readonly string[], countries: readonly string[]): Promise<{ available: boolean; rows: PlaceRow[] }> {
  if (countries.length === 0) return { available: false, rows: [] };
  const rows: PlaceRow[] = [];
  const keys = candidateKeys(texts);
  for (let start = 0; start < keys.length; start += 150) {
    const { data, error } = await db.from("sv_place_names").select("geoname_id, name_key, name, country, latitude, longitude, feature_code, population, is_main").in("country", [...countries]).in("name_key", keys.slice(start, start + 150));
    if (error) {
      if (missingTable(error)) return { available: false, rows: [] };
      throw new StoreError("Lecture des lieux : " + error.message, error);
    }
    rows.push(...((data ?? []) as PlaceRow[]));
  }
  return { available: true, rows };
}

const MAX_FAILURE_NOTES = 6;

/** Statut d'un passage : « échec » si plus aucune recherche n'a répondu, « partiel » dès qu'une recherche ou une source est en panne,
 *  « ok » sinon (y compris quand rien de nouveau n'a été publié : un flux lu et vide n'est pas une panne). */
export function collectStatus(stats: Pick<CollectStats, "queries" | "failedQueries" | "failedSources">): "ok" | "partial" | "failed" {
  if (stats.queries > 0 && stats.failedQueries >= stats.queries) return "failed";
  return stats.failedQueries > 0 || stats.failedSources > 0 ? "partial" : "ok";
}

/** Nom court d'une source pour le journal : l'adresse complète n'est pas utile et peut contenir des identifiants. */
function sourceLabel(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "t.me") return `t.me/${parsed.pathname.split("/").filter((part) => part && part !== "s")[0] ?? ""}`;
    return parsed.hostname;
  } catch {
    return "adresse invalide";
  }
}

const chunks = <T,>(values: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size));

export async function collectForSupervision(
  ownerId: string,
  supervisionId: string,
  options: { trigger: "manual" | "scheduled"; minIntervalMinutes?: number; deps?: CollectDeps; /** Heure (ms depuis 1970) à laquelle la fonction doit avoir fini ; absente : 55 s après le début de CE passage. */ hardStop?: number },
): Promise<CollectOutcome> {
  const db = options.deps?.db ?? adminDb();
  // Un flux simulé ancien (liste seule) ne dit pas pourquoi il est vide : une liste vide y est comptée comme une panne, comme avant.
  const legacyRead = (read: (url: string) => Promise<FeedItem[]>) => async (url: string): Promise<FeedRead> => {
    const items = await read(url);
    return { items, error: items.length === 0 ? "aucun résultat" : null };
  };
  const readFeed: (url: string) => Promise<FeedRead> = options.deps?.fetchFeedChecked ?? (options.deps?.fetchFeed ? legacyRead(options.deps.fetchFeed) : realFetchFeedChecked);
  const readSource: (url: string) => Promise<FeedRead> = options.deps?.fetchSourceChecked ?? (options.deps?.fetchSource ? legacyRead(options.deps.fetchSource) : realFetchSourceChecked);
  // Le flux est simulé (test) : aucun appel réel à un fournisseur d'IA.
  const simulatedFeed = Boolean(options.deps?.fetchFeed || options.deps?.fetchFeedChecked);
  const now = options.deps?.now ?? new Date();

  const begun = await callRpc<{ run_id: string }>(db, "sv_begin_collection", {
    p_owner: ownerId,
    p_supervision_id: supervisionId,
    p_trigger: options.trigger,
    p_min_interval_minutes: options.minIntervalMinutes ?? DEFAULT_MIN_INTERVAL_MINUTES,
    p_now: now.toISOString(),
  });
  if (!begun.ok) return { ok: false, code: begun.code, detail: begun.detail };
  const runId = begun.run_id;
  const startedAt = Date.now();
  const hardStop = options.hardStop ?? startedAt + 55_000;
  // Les limites de temps de chaque étape se resserrent si la fonction a déjà beaucoup servi (plusieurs veilles dans une même exécution).
  const fetchUntil = Math.min(startedAt + FETCH_BUDGET_MS, hardStop - 20_000);
  const triageUntil = Math.min(startedAt + TRIAGE_BUDGET_MS, hardStop - 10_000);

  const finish = async (status: "ok" | "partial" | "failed", stats: Partial<CollectStats>, queries: string[], error: string | null) => {
    await db.from("sv_collection_runs").update({ finished_at: new Date().toISOString(), status, stats, queries, error }).eq("id", runId);
  };

  try {
    const supervision = await getSupervision(ownerId, supervisionId, db);
    const snapshot = supervision?.currentScopeVersionId ? await getScopeSnapshot(ownerId, supervisionId, supervision.currentScopeVersionId, db) : null;
    if (!supervision || !snapshot) {
      await finish("failed", {}, [], "Périmètre introuvable.");
      return { ok: false, code: "not_found", detail: {} };
    }
    const queries: SearchQuery[] = buildQueries(snapshot);
    if (queries.length === 0) {
      await finish("failed", {}, [], "Aucune requête : zone non prise en charge pour la collecte.");
      return { ok: false, code: "no_queries", detail: {} };
    }

    // 1. Recherche : on distingue une PANNE (error renseigné) d'un flux lu sans article ; seules les pannes comptent comme échecs.
    const late = () => Date.now() > fetchUntil;
    const timeUp: FeedRead = { items: [], error: "temps écoulé" };
    const feedReads = await mapPool(queries, FETCH_CONCURRENCY, (query) => (late() ? Promise.resolve(timeUp) : readFeed(query.url).catch((): FeedRead => ({ items: [], error: "lecture impossible" }))));
    const feeds = feedReads.map((read) => read.items);
    // 1b. Les sources ajoutées à la veille (médias, chaînes Telegram), lues en parallèle ; mêmes règles de correspondance ensuite.
    const watchUrls = [...new Set((snapshot.scope.sources ?? []).flatMap((entry) => { const parsed = parseSource(entry); return parsed.ok ? [parsed.url] : []; }))].slice(0, MAX_SOURCES);
    const watchReads = await mapPool(watchUrls, WATCH_CONCURRENCY, (url) => (late() ? Promise.resolve(timeUp) : readSource(url).catch((): FeedRead => ({ items: [], error: "lecture impossible" }))));
    const watchFeeds = watchReads.map((read) => read.items);
    const failureNotes: string[] = [];
    queries.forEach((query, index) => {
      const error = feedReads[index].error;
      if (error && failureNotes.length < MAX_FAILURE_NOTES) failureNotes.push(`recherche « ${query.query.slice(0, 40)} » : ${error}`);
    });
    watchUrls.forEach((url, index) => {
      const error = watchReads[index].error;
      if (error && failureNotes.length < MAX_FAILURE_NOTES) failureNotes.push(`source ${sourceLabel(url)} : ${error}`);
    });
    const stats: CollectStats = { queries: queries.length, failedQueries: feedReads.filter((read) => read.error).length, emptyQueries: feedReads.filter((read) => !read.error && read.items.length === 0).length, failureNotes, sources: watchUrls.length, failedSources: watchReads.filter((read) => read.error).length, emptySources: watchReads.filter((read) => !read.error && read.items.length === 0).length, fetched: 0, skipped: {}, rejected: 0, rejectedTopic: 0, uncertain: 0, matched: 0, newItems: 0, newMatches: 0, located: 0, locationAvailable: false, hidden: 0, restored: 0, reevaluationAvailable: false, truncated: false, aiJudged: 0, aiAdded: 0, aiAside: 0, aiCostUsd: 0, aiStopped: null };

    // 2. Normalisation, dédoublonnage par adresse canonique, correspondance.
    type Ai = { ai_key: string; ai_keep: boolean; ai_important: boolean; ai_nature: string };
    const matched = new Map<string, { row: ItemRow; score: number; reason: string; terms: string[]; theme: string; ai?: Ai; hidden?: boolean }>();
    const candidates = new Map<string, { row: ItemRow; verdict: MatchResult }>();
    // Une même publication remonte souvent par plusieurs recherches : « fetched » compte les remontées, le reste compte chaque publication UNE fois.
    const seen = new Set<string>();
    const allFeeds = [...feeds.map((items) => ({ items, kind: "gnews" as const })), ...watchFeeds.map((items) => ({ items, kind: "rss" as const }))];
    for (const { items, kind } of allFeeds) {
      for (const item of items) {
        stats.fetched++;
        if (item.url) {
          if (seen.has(item.url)) continue;
          seen.add(item.url);
        }
        const normalized = normalizeFeedItem(item, { kind, now, maxAgeDays: MAX_AGE_DAYS });
        if (!normalized.ok) {
          stats.skipped[normalized.reason] = (stats.skipped[normalized.reason] ?? 0) + 1;
          continue;
        }
        if (candidates.has(normalized.row.url_canonical)) continue;
        const verdict = matchItem({ title: normalized.row.title, excerpt: normalized.row.excerpt, source: normalized.row.source_name }, snapshot);
        candidates.set(normalized.row.url_canonical, { row: normalized.row, verdict });
        if (!verdict.matched) {
          stats.rejected++;
          if (verdict.rejection === "topic") stats.rejectedTopic++;
          if (verdict.rejection === "uncertain") stats.uncertain++;
          continue;
        }
        matched.set(normalized.row.url_canonical, { row: normalized.row, score: verdict.score, reason: verdict.reason, terms: verdict.terms, theme: verdict.theme });
      }
    }
    // 2a. Tri par IA des titres pas encore jugés pour ce périmètre. Une exclusion de l'utilisateur n'est jamais soumise ; avec des
    // mots-clés ou des entités choisis, l'IA ne fait que juger ce qui les cite.
    const config = options.deps?.triage !== undefined ? options.deps.triage : simulatedFeed ? null : triageConfig();
    if (config && !(await db.from("sv_matches").select("ai_key").limit(1)).error) {
      const key = triageKey(snapshot);
      const { data: judgedRows } = await db.from("sv_matches").select("sv_items(url_canonical)").eq("supervision_id", supervisionId).eq("ai_key", key).limit(5000);
      const judged = new Set(((judgedRows ?? []) as unknown as { sv_items: { url_canonical: string } | null }[]).flatMap((row) => row.sv_items?.url_canonical ?? []));
      const userTerms = snapshot.scope.keywords.length + snapshot.scope.entities.length > 0;
      const todo = [...candidates.values()]
        .filter((entry) => !entry.verdict.reason.startsWith("Exclu") && (!userTerms || entry.verdict.matched) && !judged.has(entry.row.url_canonical))
        .sort((a, b) => Number(b.verdict.matched) - Number(a.verdict.matched) || b.row.published_at.localeCompare(a.row.published_at));
      const outcome = await triageTitles(todo.map((entry) => ({ id: entry.row.url_canonical, title: entry.row.title })), snapshot, { ownerId, supervisionId, runId, feedback: await loadFeedback(db, supervisionId) }, config, db, { call: options.deps?.call, now, deadline: triageUntil });
      stats.aiJudged = outcome.verdicts.size;
      stats.aiCostUsd = Number(outcome.costUsd.toFixed(5));
      stats.aiStopped = outcome.stopped;
      const fallback = THEME_OF_OBJECTIVE[snapshot.scope.objective] ?? "securite";
      for (const [canonical, verdict] of outcome.verdicts) {
        const entry = candidates.get(canonical)!;
        const ai: Ai = { ai_key: key, ai_keep: keeps(verdict), ai_important: verdict.important, ai_nature: verdict.nature };
        const byRules = matched.get(canonical);
        if (byRules) {
          byRules.ai = ai;
          if (!ai.ai_keep) stats.aiAside++;
          continue;
        }
        if (ai.ai_keep) stats.aiAdded++;
        matched.set(canonical, {
          row: entry.row, score: 0, terms: [], ai, hidden: !ai.ai_keep,
          theme: themeOfText(entry.row.title, entry.row.excerpt, fallback),
          reason: ai.ai_keep ? "Retenue par le tri IA (les règles ne la reconnaissaient pas)" : "Écartée par les règles et par le tri IA",
        });
      }
    }

    let kept = [...matched.values()].sort((a, b) => b.row.published_at.localeCompare(a.row.published_at));
    if (kept.length > MAX_MATCHED_PER_RUN) {
      kept = kept.slice(0, MAX_MATCHED_PER_RUN);
      stats.truncated = true;
    }
    stats.matched = kept.filter((entry) => !entry.hidden).length;

    // 2b. Localisation d'après les noms de lieux du texte (dictionnaire GeoNames, sans IA) : aucun lieu reconnu ou lieu ambigu = pas de position.
    const zone = snapshot.scope.primaryZone;
    const iso2 = zone.kind === "countries" ? zone.codes.flatMap((code) => COUNTRY_CODES.find((entry) => entry.iso3 === code)?.iso2 ?? []) : [];
    const places = await loadPlaceRows(db, kept.flatMap((entry) => [entry.row.title, entry.row.excerpt ?? ""]), iso2);
    stats.locationAvailable = places.available;
    const located = new Map<string, Located>();
    if (places.available) {
      for (const entry of kept) {
        const found = locate(entry.row.title, entry.row.excerpt, places.rows);
        if (found) located.set(entry.row.url_canonical, found);
      }
    }
    stats.located = located.size;

    // 3. Rangement idempotent : publications (partagées), puis rattachements (propres à la Supervision).
    const canonicals = kept.map((entry) => entry.row.url_canonical);
    const known = new Set<string>();
    for (const part of chunksByLength(canonicals)) {
      const { data, error } = await db.from("sv_items").select("url_canonical").in("url_canonical", part);
      if (error) throw new StoreError(`Lecture des publications : ${error.message}`, error);
      for (const row of (data ?? []) as { url_canonical: string }[]) known.add(row.url_canonical);
    }
    const fresh = kept.filter((entry) => !known.has(entry.row.url_canonical));
    // Photos manquantes, lues sur la page de l'article quand le lien mène au média (jamais pour un flux simulé).
    const fetchPage = options.deps?.fetchPage ?? (simulatedFeed ? null : fetchPublicText);
    if (fetchPage) await addPagePhotos(fresh.map((entry) => entry.row), fetchPage);
    for (const part of chunks(fresh, CHUNK)) {
      const write = (rows: object[]) => db.from("sv_items").upsert(rows, { onConflict: "url_canonical", ignoreDuplicates: true });
      let { error } = await write(part.map((entry) => entry.row));
      // Colonne de photo pas encore créée (script SQL non exécuté) : on range sans la photo plutôt que d'échouer.
      if (error && /image_url/i.test(error.message)) ({ error } = await write(part.map((entry) => ({ ...entry.row, image_url: undefined }))));
      if (error) throw new StoreError(`Rangement des publications : ${error.message}`, error);
    }
    stats.newItems = fresh.length;

    const idByCanonical = new Map<string, string>();
    for (const part of chunksByLength(canonicals)) {
      const { data, error } = await db.from("sv_items").select("id, url_canonical").in("url_canonical", part);
      if (error) throw new StoreError(`Lecture des publications : ${error.message}`, error);
      for (const row of (data ?? []) as { id: string; url_canonical: string }[]) idByCanonical.set(row.url_canonical, row.id);
    }
    /** Rattachements déjà en base → lieu qu'ils portent aujourd'hui (null : aucun), pour ne réécrire que ce qui change. */
    const alreadyMatched = new Map<string, string | null>();
    const itemIds = [...idByCanonical.values()];
    for (const part of chunks(itemIds, CHUNK)) {
      const { data, error } = await db.from("sv_matches").select(places.available ? "item_id, place_name" : "item_id").eq("supervision_id", supervisionId).in("item_id", part);
      if (error) throw new StoreError(`Lecture des rattachements : ${error.message}`, error);
      for (const row of (data ?? []) as unknown as { item_id: string; place_name?: string | null }[]) alreadyMatched.set(row.item_id, row.place_name ?? null);
    }
    // Position : seulement si le dictionnaire est installé (sinon les colonnes de position n'existent peut-être pas encore).
    const geoFields = (entry: (typeof kept)[number]) => {
      if (!places.available) return {};
      const found = located.get(entry.row.url_canonical);
      return { place_name: found?.name ?? null, latitude: found?.latitude ?? null, longitude: found?.longitude ?? null, geo_precision: found?.precision ?? null, geo_source: found ? GEO_SOURCE : null };
    };
    const links = kept.flatMap((entry) => {
      const itemId = idByCanonical.get(entry.row.url_canonical);
      return itemId && !alreadyMatched.has(itemId) ? [{ supervision_id: supervisionId, item_id: itemId, score: entry.score, reason: entry.reason, terms: entry.terms, theme: entry.theme, matched_at: now.toISOString(), ...geoFields(entry), ...(entry.ai ?? {}), ...(entry.hidden ? { hidden_at: now.toISOString(), hidden_reason: entry.reason } : {}) }] : [];
    });
    for (const part of chunks(links, CHUNK)) {
      const { error } = await db.from("sv_matches").upsert(part, { onConflict: "supervision_id,item_id", ignoreDuplicates: true });
      if (error) throw new StoreError("Rattachement des publications : " + error.message, error);
    }
    // Rattachements déjà connus : leur position est mise à jour (dictionnaire enrichi depuis), rien d'autre ne change.
    if (places.available) {
      // Un vrai UPDATE (un upsert tenterait d'abord un INSERT, refusé : le score est obligatoire). Seuls les lieux qui CHANGENT sont réécrits,
      // y compris un lieu retiré (une règle de localisation corrigée depuis ne doit pas laisser une position devenue fausse).
      const known = kept.flatMap((entry) => {
        const itemId = idByCanonical.get(entry.row.url_canonical);
        const geo = geoFields(entry);
        return itemId && alreadyMatched.has(itemId) && (geo.place_name ?? null) !== alreadyMatched.get(itemId) ? [{ itemId, geo }] : [];
      });
      for (const part of chunks(known, 20)) {
        const results = await Promise.all(part.map(({ itemId, geo }) => db.from("sv_matches").update(geo).eq("supervision_id", supervisionId).eq("item_id", itemId)));
        const failed = results.find((result) => result.error);
        if (failed?.error) throw new StoreError("Mise à jour des positions : " + failed.error.message, failed.error);
      }
    }
    stats.newMatches = links.filter((link) => !("hidden_at" in link)).length;

    // Rattachements déjà connus qui viennent d'être jugés : on enregistre le verdict.
    const rejudged = kept.flatMap((entry) => {
      const itemId = idByCanonical.get(entry.row.url_canonical);
      return itemId && entry.ai && alreadyMatched.has(itemId) ? [{ itemId, ai: entry.ai }] : [];
    });
    for (const part of chunks(rejudged, 20)) {
      const results = await Promise.all(part.map(({ itemId, ai }) => db.from("sv_matches").update(ai).eq("supervision_id", supervisionId).eq("item_id", itemId)));
      const failed = results.find((result) => result.error);
      if (failed?.error) throw new StoreError("Enregistrement du tri : " + failed.error.message, failed.error);
    }

    // 3b. Ré-évaluation des rattachements déjà en base avec le périmètre COURANT : un rattachement qui ne correspond plus est masqué
    // (jamais supprimé), un masqué qui correspond de nouveau est rétabli. Sans cela, changer de mots-clés ou corriger une règle
    // laisserait d'anciennes publications affichées à tort.
    const stored = await loadStoredMatches(db, supervisionId);
    stats.reevaluationAvailable = stored.available;
    if (stored.available) {
      const plan = reevaluate(stored.rows, snapshot, triageKey(snapshot));
      await applyReevaluation(plan, supervisionId, now, db);
      stats.hidden = plan.hide.length;
      stats.restored = plan.restore.length;
    }

    // 3c. Traduction en français des publications retenues (même condition que le tri : jamais sans IA configurée).
    // Jamais d'appel réel quand le flux est simulé.
    if (config && (options.deps?.translateCall || !simulatedFeed)) {
      const translation = await translatePublications({ ownerId, supervisionId, runId }, config, db, { call: options.deps?.translateCall, now, deadline: hardStop - 6_000 });
      stats.translated = translation.translated;
      stats.aiCostUsd = Number(((stats.aiCostUsd ?? 0) + translation.costUsd).toFixed(5));
    }

    // 4. Journal : « partiel » dès qu'une recherche ou une source est en PANNE (jamais présenté comme complet), « échec » si plus aucune
    // recherche n'a répondu. Une recherche lue sans résultat n'est pas une panne : « terminé », aucune nouvelle publication.
    const status = collectStatus(stats);
    await finish(status, stats, queries.map((query) => query.query), status === "failed" ? "Aucune recherche n'a répondu." : null);
    return { ok: true, runId, status, stats };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "Erreur inconnue.";
    await finish("failed", {}, [], message).catch(() => undefined);
    return { ok: false, code: "collect_failed", detail: { message } };
  }
}
