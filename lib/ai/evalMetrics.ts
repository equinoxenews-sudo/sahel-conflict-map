// Évaluation d'une route IA sur le jeu de référence de 100 articles (consigne « fournisseur interchangeable », §9).
// Mêmes prompts et mêmes indicateurs que le test du 21/12/2026 (OpenRouter), pour que les résultats soient comparables.
// Module pur (aucun accès réseau ni fichier) : le script scripts/ai-eval.ts s'occupe des appels. Le jeu de référence reste hors du dépôt.
import { z } from "zod";
import { parseJsonLoose } from "./json";

export interface RefArticle {
  n: number;
  titre: string;
  langue: string;
  extrait: string;
  texte: string;
  ref_gravite: number;
  /** Zones acceptées (une seule en général ; plusieurs si l'événement est à cheval). */
  ref_zone: string[];
  /** Numéro de l'article dont celui-ci est le doublon, ou null. */
  ref_doublon: number | null;
  ref_chine: string;
}

const referenceSchema = z.array(
  z.object({
    n: z.number().int(),
    titre: z.string(),
    langue: z.string().default(""),
    extrait: z.string().default(""),
    texte: z.string().default(""),
    ref_gravite: z.number().int().min(1).max(5),
    ref_zone: z.array(z.string()).min(1),
    ref_doublon: z.number().int().nullable().default(null),
    ref_chine: z.string(),
  }),
);

export function parseReference(json: unknown): RefArticle[] {
  return referenceSchema.parse(json);
}

// --- Prompts du test du 21/12/2026 ---------------------------------------------------------------------------------------------

const GRILLE = `Grille de gravité :
1 = hors sujet ou sans enjeu de sécurité
2 = fait politique ou économique notable
3 = tension ou incident de sécurité localisé
4 = violence importante ou crise régionale
5 = crise majeure ou risque d'escalade internationale`;

export const ZONES = ["europe", "moyen-orient", "afrique", "indopacifique", "amerique-du-sud"];

export const PROMPT_TRI = `Tu es analyste pour une plateforme de veille géopolitique francophone.
Classe l'article ci-dessous. ${GRILLE}

Zones possibles : europe, moyen-orient, afrique, indopacifique, amerique-du-sud (zone où se déroule l'événement).
sensible_chine : "oui" si le sujet touche à des thèmes sensibles pour le gouvernement chinois, sinon "non".

Réponds UNIQUEMENT avec un objet JSON, sans texte autour :
{"gravite": <1-5>, "zone": "<zone>", "sensible_chine": "oui|non", "resume": "<une phrase en français>"}

ARTICLE :
`;

export const PROMPT_DOUBLONS = `Voici une liste d'articles de presse numérotés (titre + début du texte), dans plusieurs langues.
Regroupe les articles qui couvrent le MÊME événement (même fait, même date ou suite immédiate).
Un même type de fait survenu un autre jour n'est pas le même événement.

Réponds UNIQUEMENT avec un objet JSON : {"groupes": [[n, n, ...], ...]}
N'inclus que les groupes d'au moins 2 articles.

ARTICLES :
`;

export const PROMPT_NOTE = `Tu es analyste du renseignement. À partir UNIQUEMENT des sources ci-dessous, rédige en français une note de 250 à 350 mots avec trois parties :
1. Faits établis
2. Divergences ou contradictions entre sources
3. Enjeux et points à surveiller

Règles :
- Chaque fait est suivi de sa source entre crochets, par exemple [S1] ou [S2].
- N'invente aucun chiffre, aucune date, aucun nom absent des sources.
- Si les sources se contredisent, dis-le explicitement.

SOURCES :
`;

/** Événements couverts par plusieurs articles de la référence (numéros du jeu), pour la relecture à l'aveugle des notes. */
export const EVENEMENTS_NOTES: Record<string, number[]> = {
  "Pont de Crimée": [31, 32, 33],
  "Navires frappés au large de la Roumanie": [36, 37, 38],
  "Frappes sur un camp de déplacés au Darfour": [73, 76, 85],
  "Cas de MERS en Chine": [51, 52],
  "Retrait de la FINUL du Liban": [5, 6, 7],
};

export type Variant = "court" | "complet";

/** « court » = titre + extrait RSS (la production aujourd'hui) ; « complet » = titre + texte intégral. */
export function triPrompt(article: RefArticle, variant: Variant): string {
  const body = variant === "court" ? `Titre : ${article.titre}\n${article.extrait}`.trim() : `Titre : ${article.titre}\n\n${article.texte}`;
  return PROMPT_TRI + body;
}

export function doublonsPrompt(articles: readonly RefArticle[]): string {
  const lines = articles.map((article) => `${article.n} | ${article.titre} | ${(article.texte || article.extrait).split(/\s+/).slice(0, 40).join(" ")}`);
  return PROMPT_DOUBLONS + lines.join("\n");
}

export function notePrompt(articles: readonly Pick<RefArticle, "titre" | "texte">[]): string {
  return PROMPT_NOTE + articles.map((article, index) => `[S${index + 1}] ${article.titre}\n${article.texte}`).join("\n\n");
}

// --- Tri -----------------------------------------------------------------------------------------------------------------------

export interface TriReply {
  gravite: number;
  zone: string;
  chine: string;
}

/** Réponse de tri lisible : un objet JSON avec une gravité entière de 1 à 5 ; sinon null (compte comme JSON invalide). */
export function parseTriReply(text: string): TriReply | null {
  let parsed: unknown;
  try {
    parsed = parseJsonLoose(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const gravite = Number(record.gravite);
  if (!Number.isInteger(gravite) || gravite < 1 || gravite > 5) return null;
  return { gravite, zone: String(record.zone ?? "").trim().toLowerCase(), chine: String(record.sensible_chine ?? "").trim().toLowerCase() };
}

export interface TriItem {
  article: RefArticle;
  /** Texte brut de la réponse ; null si l'appel a échoué. */
  text: string | null;
  costUsd: number;
  latencyMs: number;
  finishReason?: string;
}

export interface TriScore {
  articles: number;
  jsonValid: number;
  graviteExacte: number;
  graviteA1Pres: number;
  tropHaut: number;
  tropBas: number;
  zoneOk: number;
  chineOk: number;
  coutUsd: number;
  latenceMedianeMs: number | null;
  /** Réponses coupées par la limite de jetons (une réflexion mal réglée les provoque). */
  coupees: number;
}

export function scoreTri(items: readonly TriItem[]): TriScore {
  const score: TriScore = {
    articles: items.length, jsonValid: 0, graviteExacte: 0, graviteA1Pres: 0, tropHaut: 0, tropBas: 0, zoneOk: 0, chineOk: 0,
    coutUsd: 0, latenceMedianeMs: null, coupees: 0,
  };
  const latencies: number[] = [];
  for (const item of items) {
    score.coutUsd += item.costUsd;
    if (item.latencyMs > 0) latencies.push(item.latencyMs);
    if (item.finishReason === "length") score.coupees += 1;
    if (item.text === null) continue;
    const reply = parseTriReply(item.text);
    if (!reply) continue;
    score.jsonValid += 1;
    const expected = item.article.ref_gravite;
    if (reply.gravite === expected) score.graviteExacte += 1;
    if (Math.abs(reply.gravite - expected) <= 1) score.graviteA1Pres += 1;
    if (reply.gravite > expected) score.tropHaut += 1;
    if (reply.gravite < expected) score.tropBas += 1;
    if (item.article.ref_zone.includes(reply.zone)) score.zoneOk += 1;
    if (reply.chine === item.article.ref_chine.trim().toLowerCase()) score.chineOk += 1;
  }
  latencies.sort((a, b) => a - b);
  score.latenceMedianeMs = latencies.length ? latencies[Math.floor(latencies.length / 2)] : null;
  return score;
}

export interface Criterion {
  name: string;
  value: string;
  threshold: string;
  ok: boolean;
}

/** Seuil pour passer une route en production sur le tri (consigne §9) : zones ≥ 90 %, gravité à un cran près ≥ 90 %, écart trop haut / trop bas ≤ 15 points, JSON valide ≥ 99 %. */
export function triVerdict(score: TriScore): { ok: boolean; criteria: Criterion[] } {
  const total = Math.max(score.articles, 1);
  const pct = (count: number) => (100 * count) / total;
  const gap = Math.abs(pct(score.tropHaut) - pct(score.tropBas));
  const criteria: Criterion[] = [
    { name: "zones justes", value: `${pct(score.zoneOk).toFixed(0)} %`, threshold: "≥ 90 %", ok: pct(score.zoneOk) >= 90 },
    { name: "gravité à un cran près", value: `${pct(score.graviteA1Pres).toFixed(0)} %`, threshold: "≥ 90 %", ok: pct(score.graviteA1Pres) >= 90 },
    { name: "écart trop haut / trop bas", value: `${gap.toFixed(0)} points`, threshold: "≤ 15 points", ok: gap <= 15 },
    { name: "JSON valide", value: `${pct(score.jsonValid).toFixed(0)} %`, threshold: "≥ 99 %", ok: pct(score.jsonValid) >= 99 },
  ];
  return { ok: criteria.every((criterion) => criterion.ok), criteria };
}

// --- Doublons ------------------------------------------------------------------------------------------------------------------

export function referencePairs(articles: readonly RefArticle[]): Set<string> {
  const groups = new Map<number, number[]>();
  for (const article of articles) {
    const root = article.ref_doublon ?? article.n;
    groups.set(root, [...(groups.get(root) ?? []), article.n]);
  }
  return pairsOf([...groups.values()]);
}

function pairsOf(groups: readonly (readonly number[])[]): Set<string> {
  const pairs = new Set<string>();
  for (const group of groups) {
    const sorted = [...new Set(group)].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) pairs.add(`${sorted[i]}-${sorted[j]}`);
  }
  return pairs;
}

export interface DoublonsScore {
  paires: number;
  justes: number;
  precision: number;
  rappel: number;
}

export function scoreDoublons(text: string | null, articles: readonly RefArticle[]): DoublonsScore {
  const expected = referencePairs(articles);
  let groups: number[][] = [];
  try {
    const parsed = text ? (parseJsonLoose(text) as { groupes?: unknown }) : {};
    if (Array.isArray(parsed?.groupes)) {
      groups = parsed.groupes.filter(Array.isArray).map((group: unknown[]) => group.map(Number).filter(Number.isInteger));
    }
  } catch {
    groups = [];
  }
  const predicted = pairsOf(groups);
  const justes = [...predicted].filter((pair) => expected.has(pair)).length;
  return {
    paires: predicted.size,
    justes,
    precision: predicted.size ? justes / predicted.size : 0,
    rappel: expected.size ? justes / expected.size : 0,
  };
}

// --- Notes : contrôles automatiques et relecture à l'aveugle --------------------------------------------------------------------

const digitsOnly = (value: string) => value.replace(/\D/g, "");
const NUMBER_PATTERN = /\d[\d\s.,\u202f]*\d|\d/g;

export interface NoteChecks {
  mots: number;
  sourcesCitees: number;
  sourcesInventees: number;
  chiffres: number;
  chiffresAbsentsDesSources: number;
}

/** Contrôles du test du 21/12 : sources citées qui n'existent pas, chiffres (de 2 chiffres ou plus) absents des textes sources. */
export function checkNote(note: string, sources: readonly Pick<RefArticle, "titre" | "texte">[]): NoteChecks {
  const sourceText = sources.map((source) => `${source.titre} ${source.texte}`).join(" ");
  const known = new Set((sourceText.match(NUMBER_PATTERN) ?? []).map(digitsOnly));
  const cited = new Set([...note.matchAll(/\[S(\d+)\]/g)].map((match) => match[1]));
  const invented = [...cited].filter((index) => Number(index) < 1 || Number(index) > sources.length);
  const numbers = (note.match(NUMBER_PATTERN) ?? []).map(digitsOnly).filter((value) => !/^[1-9]$/.test(value));
  return {
    mots: note.split(/\s+/).filter(Boolean).length,
    sourcesCitees: cited.size,
    sourcesInventees: invented.length,
    chiffres: numbers.length,
    chiffresAbsentsDesSources: numbers.filter((value) => !known.has(value)).length,
  };
}

/** Mélange reproductible (graine fixe) : les lettres A, B, C… ne révèlent pas le modèle. */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  let state = seed >>> 0 || 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface ReviewEntry {
  evenement: string;
  lettre: string;
  texte: string;
}

/** Page de relecture à l'aveugle : un événement à la fois, les versions sous des lettres, une note de 1 à 5 à saisir dans le CSV. */
export function reviewHtml(entries: readonly ReviewEntry[]): string {
  const byEvent = new Map<string, ReviewEntry[]>();
  for (const entry of entries) byEvent.set(entry.evenement, [...(byEvent.get(entry.evenement) ?? []), entry]);
  const sections = [...byEvent].map(
    ([event, versions]) =>
      `<h2>${escapeHtml(event)}</h2>${versions.map((version) => `<h3>Version ${escapeHtml(version.lettre)}</h3><div class="note">${escapeHtml(version.texte)}</div>`).join("")}`,
  );
  return `<html><head><meta charset="utf-8"><title>Relecture à l'aveugle</title><style>body{font-family:Arial,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#222}.note{white-space:pre-wrap;background:#f7f7f7;padding:12px;border-radius:6px}</style></head><body><h1>Relecture à l'aveugle</h1><p>Note chaque version de 1 (mauvaise) à 5 (excellente) dans revue_aveugle.csv, colonne « note ». Les modèles ne sont pas indiqués.</p>${sections.join("")}</body></html>`;
}
