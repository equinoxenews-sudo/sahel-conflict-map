// Supervision V1, Lot 4 : requêtes de recherche d'une Supervision (Google Actualités lu comme un flux RSS : gratuit, sans clé, sans IA).
// Module PUR : il construit des adresses, il n'appelle rien.

import { COUNTRY_CODES } from "../../countryCodes";
import { objectivesOf, type ScopeSnapshot } from "../core/majorChange";
import { COUNTRY_PROFILES } from "./countries";
import { OBJECTIVE_TERMS, countryName, type Lang } from "./terms";

export interface SearchQuery {
  query: string;
  lang: Lang;
  url: string;
}

/** Ancienneté demandée à Google : plus longue que l'intervalle entre deux passages, pour ne rien manquer. */
export const DEFAULT_DAYS = 14;
const MAX_QUERIES = 16;
/** Avec plusieurs objectifs : un peu plus de recherches, toujours bornées. */
const MAX_QUERIES_MULTI = 24;
/** Gentilés et villes ajoutés à la recherche (au plus). */
const MARKERS_IN_QUERY = 6;
const MAX_QUERY_CHARS = 500;
const USER_TERM_CHUNK = 4;

/** Un terme prêt pour une requête : guillemets s'il comporte un espace, sans caractère qui casserait la syntaxe. */
export function queryTerm(term: string): string {
  const clean = term.replace(/["()\\]/g, " ").replace(/\s+/g, " ").trim();
  return /\s/.test(clean) ? `"${clean}"` : clean;
}

const group = (terms: readonly string[]) => `(${terms.map(queryTerm).filter((term) => term.length > 0).join(" OR ")})`;

export function googleNewsUrl(query: string, lang: Lang): string {
  const edition = lang === "fr" ? "hl=fr&gl=FR&ceid=FR:fr" : "hl=en-US&gl=US&ceid=US:en";
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${edition}`;
}

/** Noms du pays dans les deux langues, sans doublon (« Nigeria » est le même mot des deux côtés). */
export function countryNames(iso3: string): { fr: string; en: string; names: string[] } | null {
  const code = COUNTRY_CODES.find((entry) => entry.iso3 === iso3);
  if (!code) return null;
  const fr = code.name;
  const en = countryName(code.iso2, "en");
  return { fr, en, names: [...new Set([fr, en])] };
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < values.length; start += size) out.push(values.slice(start, start + size));
  return out;
}

/**
 * Requêtes d'une Supervision. Chaque pays est servi à tour de rôle, pour qu'aucun ne soit oublié quand le plafond est atteint :
 *  1. pays + termes de l'objectif, en français puis en anglais (les homonymes connus sont exclus de la recherche) ;
 *  2. gentilés et villes du pays + termes de l'objectif (articles qui ne citent pas le nom du pays) ;
 *  3. pays + mots-clés de l'utilisateur, dans les deux langues ;
 *  4. pays + entités (lieux, groupes) de l'utilisateur, dans les deux langues.
 * Zone « cercle » : pas encore prise en charge (elle viendra avec le périmètre dessiné) : aucune requête.
 */
export function buildQueries(snapshot: ScopeSnapshot, days: number = DEFAULT_DAYS): SearchQuery[] {
  const zone = snapshot.scope.primaryZone;
  if (zone.kind !== "countries") return [];
  const objectives = objectivesOf(snapshot.scope).flatMap((key) => OBJECTIVE_TERMS[key] ?? []);
  const out: SearchQuery[] = [];
  const cap = objectives.length > 1 ? MAX_QUERIES_MULTI : MAX_QUERIES;
  const add = (query: string, lang: Lang) => {
    const full = `${query} when:${days}d`;
    if (full.length <= MAX_QUERY_CHARS && out.length < cap && !out.some((entry) => entry.query === full)) out.push({ query: full, lang, url: googleNewsUrl(full, lang) });
  };
  const countries = zone.codes.flatMap((iso3) => {
    const names = countryNames(iso3);
    return names ? [{ names, profile: COUNTRY_PROFILES[iso3] ?? {} }] : [];
  });
  const langs: Lang[] = ["fr", "en"];
  const excluded = (masks: readonly string[] | undefined, lang: Lang) =>
    (masks ?? []).filter((mask) => (lang === "fr" ? /^(etat|delta|fleuve) /.test(mask) : /state|delta|river/.test(mask))).slice(0, 3).map((mask) => ` -${queryTerm(mask)}`).join("");

  for (const { names, profile } of countries) {
    for (const objective of objectives) {
      for (const lang of langs) add(`${queryTerm(lang === "fr" ? names.fr : names.en)} ${group(objective[lang])}${profile.ambiguous ? excluded(profile.masks, lang) : ""}`, lang);
    }
  }
  for (const { profile } of countries) {
    if (profile.markers) for (const objective of objectives) for (const lang of langs) add(`${group(profile.markers.slice(0, MARKERS_IN_QUERY))} ${group(objective[lang])}`, lang);
  }
  for (const terms of [snapshot.scope.keywords, snapshot.scope.entities]) {
    for (const chunk of chunks(terms, USER_TERM_CHUNK)) {
      for (const { names } of countries) for (const lang of langs) add(`${queryTerm(lang === "fr" ? names.fr : names.en)} ${group(chunk)}`, lang);
    }
  }
  return out;
}
