// Supervision V1, Lot 4 : correspondance d'une publication avec une Supervision. Module PUR et DÉTERMINISTE (aucun appel IA) :
// la même publication donne toujours le même verdict, avec la raison écrite en français.
//
// Règles :
//  1. une publication doit CITER un pays de la zone : son nom, un gentilé, une ville ou une région ; les homonymes sont écartés
//     et un cas douteux n'est pas affiché mais compté « à confirmer » (voir countries.ts) ;
//  2. si l'utilisateur a choisi des mots-clés ou des entités, il faut en citer au moins un ; sinon il faut citer un terme de l'objectif ;
//  3. un terme d'exclusion écarte la publication, quoi qu'elle cite d'autre ;
//  4. avec le vocabulaire par défaut d'un objectif à « faits » (sécurité), un mot de SUJET seul ne suffit pas : il faut un fait ou un
//     groupe armé, et les expressions hors-sujet (« food security ») sont écartées. Les mots-clés choisis par l'utilisateur priment.

import { objectivesOf, type ScopeSnapshot } from "../core/majorChange";
import { ARMED_GROUPS, FACT_TERMS, OBJECTIVE_TERMS, OFFTOPIC_PHRASES, THEME_OF_OBJECTIVE, containsTerm, fold, themeOfText, type ThemeKey } from "./terms";
import { countryNames } from "./queries";
import { citesCountry, type Citation } from "./countries";

export interface MatchInput {
  title: string;
  excerpt: string | null;
  /** Nom de l'éditeur : sert seulement à départager un nom de pays ambigu. */
  source?: string | null;
}

export interface MatchResult {
  matched: boolean;
  score: number;
  reason: string;
  terms: string[];
  theme: ThemeKey;
  /** Pour une publication écartée : « topic » = le sujet sans fait (ou hors-sujet), « uncertain » = pays à confirmer, « other » = autre. */
  rejection?: "topic" | "uncertain" | "other";
}

const ENTITY_WEIGHT = 3;
const KEYWORD_WEIGHT = 2;
const OBJECTIVE_WEIGHT = 1;
const MAX_TERMS_COUNTED = 6;

/** Meilleur verdict parmi les pays de la zone : sûr, sinon à confirmer, sinon aucun. */
export function zoneCitation(item: MatchInput, snapshot: ScopeSnapshot): Citation {
  const zone = snapshot.scope.primaryZone;
  const raw = `${item.title} ${item.excerpt ?? ""}`;
  const verdicts = zone.kind === "countries" ? zone.codes.map((code) => citesCountry(raw, code, countryNames(code)?.names ?? [], item.source ?? null)) : [];
  return verdicts.find((v) => v.verdict === "sure") ?? verdicts.find((v) => v.verdict === "uncertain") ?? verdicts.find((v) => v.verdict === "no" && v.homonym !== null) ?? { verdict: "no", homonym: null };
}

const REJECTION_RANK = { uncertain: 0, topic: 1, other: 2 } as const;

/** Plusieurs objectifs : il suffit qu'un seul retienne la publication ; sinon on garde le refus le plus proche d'une correspondance. */
export function matchItem(item: MatchInput, snapshot: ScopeSnapshot, exclusions: readonly string[] = []): MatchResult {
  const results = objectivesOf(snapshot.scope).map((objective) => matchObjective(item, { ...snapshot, scope: { ...snapshot.scope, objective, objectives: undefined } }, exclusions));
  const matched = results.filter((result) => result.matched).sort((a, b) => b.score - a.score);
  return matched[0] ?? [...results].sort((a, b) => REJECTION_RANK[a.rejection ?? "other"] - REJECTION_RANK[b.rejection ?? "other"])[0];
}

function matchObjective(item: MatchInput, snapshot: ScopeSnapshot, exclusions: readonly string[]): MatchResult {
  const text = fold(`${item.title} ${item.excerpt ?? ""}`);
  const fallback = THEME_OF_OBJECTIVE[snapshot.scope.objective] ?? "securite";
  const reject = (reason: string, terms: string[] = [], rejection: "topic" | "uncertain" | "other" = "other"): MatchResult => ({ matched: false, score: 0, reason, terms, theme: fallback, rejection });

  const excluded = [...exclusions, ...(snapshot.scope.exclusions ?? [])].find((term) => containsTerm(text, term));
  if (excluded) return reject(`Exclu : « ${excluded} »`);

  const citation = zoneCitation(item, snapshot);
  if (citation.verdict === "no") return reject(citation.homonym ? `Homonyme : « ${citation.homonym} » désigne un autre lieu` : "Ne cite aucun pays de la zone");
  const place = citation.word;

  const entityHits = snapshot.scope.entities.filter((term) => containsTerm(text, term));
  const keywordHits = snapshot.scope.keywords.filter((term) => containsTerm(text, term));
  const userTerms = snapshot.scope.entities.length + snapshot.scope.keywords.length > 0;
  // Mots de sujet + (pour un objectif à faits) mots de fait et groupes armés : un titre purement factuel (« gunmen kill… ») compte aussi.
  const factWords = FACT_TERMS[snapshot.scope.objective];
  const factVocabulary = factWords ? [...factWords.fr, ...factWords.en, ...ARMED_GROUPS] : [];
  const topicVocabulary = [...(OBJECTIVE_TERMS[snapshot.scope.objective]?.fr ?? []), ...(OBJECTIVE_TERMS[snapshot.scope.objective]?.en ?? [])];
  const factHits = factVocabulary.filter((term) => containsTerm(text, term));
  const topicHits = topicVocabulary.filter((term) => containsTerm(text, term));
  const objectiveHits = [...new Set([...topicHits, ...factHits])];

  const terms = userTerms ? [...entityHits, ...keywordHits] : objectiveHits;
  if (terms.length === 0) return reject(userTerms ? "Aucun mot-clé ni entité de la Supervision" : "Aucun terme de l'objectif");

  if (!userTerms) {
    const offTopic = (OFFTOPIC_PHRASES[snapshot.scope.objective] ?? []).find((phrase) => containsTerm(text, phrase));
    if (offTopic) return reject(`Hors sujet : « ${offTopic} »`, [], "topic");
    if (factWords && factHits.length === 0) return reject(`Sujet sans fait : cite « ${terms[0]} » mais ne rapporte aucun événement`, terms, "topic");
  }

  // Le doute sur le pays n'est signalé qu'une fois le sujet confirmé : « à confirmer » ne compte que des publications utiles.
  if (citation.verdict === "uncertain") return reject(`Pays à confirmer : « ${place} » seul, sans autre indice`, terms, "uncertain");

  const counted = terms.slice(0, MAX_TERMS_COUNTED);
  const score = userTerms
    ? Math.min(entityHits.length, MAX_TERMS_COUNTED) * ENTITY_WEIGHT + Math.min(keywordHits.length, MAX_TERMS_COUNTED) * KEYWORD_WEIGHT
    : Math.min(objectiveHits.length, MAX_TERMS_COUNTED) * OBJECTIVE_WEIGHT;
  return {
    matched: true,
    score,
    reason: `Cite « ${place} » et : ${counted.map((term) => `« ${term} »`).join(", ")}`,
    terms: counted,
    theme: themeOfText(item.title, item.excerpt, fallback),
  };
}
