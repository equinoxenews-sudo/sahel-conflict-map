// Supervision V1 : gravité d'une publication de presse d'après son titre. Module PUR, sans IA, sans dépendance serveur.
// Un titre ne prouve rien : la priorité attire l'attention, elle ne confirme jamais un fait (le statut reste « signalement »).
// Règle prudente : un bilan chiffré explicite est nécessaire ; un récapitulatif (« en 3 ans », « since 2020 ») ne compte pas.

import type { Priority } from "../dashboard/fixtures";

/** Seuils, à régler ici. */
export const SEVERITY_RULES = { criticalDeaths: 20, importantDeaths: 5, importantAbducted: 10 };

const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12, dozens: 24, scores: 40, deux: 2, trois: 3, quatre: 4, cinq: 5, six_fr: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douzaine: 12, dizaines: 20 };
const NUM = String.raw`(\d{1,4}(?: \d{3})?|two|three|four|five|six|seven|eight|nine|ten|dozens|dozen|scores|deux|trois|quatre|cinq|sept|huit|neuf|dix|douzaine|dizaines)`;
const FILL = String.raw`(?:(?:at least|more than|over|about|around|nearly|almost|au moins|plus de|pres de) )?`;
const PEOPLE = String.raw`(?:(?:de )?(?:people|persons|residents|civilians|soldiers|villagers|travellers|children|personnes|civils|soldats|villageois|nigerien|nigerian|niger|terrorists|jihadists) )?`;

const DEATH_PATTERNS = [
  new RegExp(String.raw`\b${NUM} ${PEOPLE}(?:(?:are|were|feared|confirmed|reported) )*(?:killed|dead|die|died|morts?|tues?|tuees?)\b`),
  new RegExp(String.raw`\b(?:kills?|killed|killing|tuent|tue) ${FILL}${NUM}\b`),
  new RegExp(String.raw`\b(?:death toll|toll|bilan|deaths|number of victims)\b[^.]{0,60}?\b(?:to|at|hits|claims|a|de|monte a) ${FILL}${NUM}\b`),
  new RegExp(String.raw`\b${NUM} (?:deaths|dead|morts)\b`),
];
const ABDUCTION_PATTERNS = [
  new RegExp(String.raw`\b${NUM} ${PEOPLE}(?:(?:are|were) )?(?:abducted|kidnapped|enleves?|enlevees?)\b`),
  new RegExp(String.raw`\b(?:abducts?|abducted|kidnaps?|kidnapped|enlevent) ${FILL}${NUM}\b`),
];
const RETROSPECTIVE = /\b(since|in \d+ years|over \d+ years|\d+ years|en \d+ ans|depuis|leaked|annual|anniversary|year in review)\b/;

/** Un nombre suivi de ces mots compte des choses, pas des victimes. */
const NOT_PEOPLE = /\b(\d+) (houses|homes|buildings|shops|villages|vehicles|cattle|years|days|maisons|habitations|vehicules|jours|ans)\b/g;

/** Titre comparable : minuscules, sans accents ; la ponctuation sépare les propositions (« killed, 1,000 houses » ne se lit pas d'un trait). */
const plain = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/(\d)[,  ](\d{3})\b/g, "$1$2")
    .replace(/[,;:]/g, " . ")
    .replace(/[^a-z0-9.]+/g, " ")
    .replace(NOT_PEOPLE, "$2")
    .trim();

const toNumber = (raw: string) => NUMBER_WORDS[raw] ?? Number(raw.replace(/ /g, ""));

function highest(text: string, patterns: RegExp[]): number | null {
  const found = patterns.flatMap((pattern) => {
    const match = text.match(pattern);
    const value = match ? toNumber(match[1]) : Number.NaN;
    // Une année n'est pas un bilan.
    return Number.isFinite(value) && !(value >= 1900 && value <= 2100) ? [value] : [];
  });
  return found.length > 0 ? Math.max(...found) : null;
}

export interface Severity {
  priority: Priority;
  /** Morts annoncés par le titre, ou null. */
  deaths: number | null;
  abducted: number | null;
  /** Vrai si le bilan est écrit en chiffres ou en nombre exact, faux pour « des dizaines ». */
  exact: boolean;
}

const APPROXIMATE = /\b(dozens|dozen|scores|douzaine|dizaines)\b/;

export function severityOfTitle(title: string): Severity {
  const text = plain(title);
  if (RETROSPECTIVE.test(text)) return { priority: "information", deaths: null, abducted: null, exact: false };
  const deaths = highest(text, DEATH_PATTERNS);
  const abducted = highest(text, ABDUCTION_PATTERNS);
  const priority: Priority =
    deaths !== null && deaths >= SEVERITY_RULES.criticalDeaths
      ? "critique"
      : (deaths !== null && deaths >= SEVERITY_RULES.importantDeaths) || (abducted !== null && abducted >= SEVERITY_RULES.importantAbducted)
        ? "importante"
        : "information";
  return { priority, deaths, abducted, exact: deaths !== null && !APPROXIMATE.test(text) };
}

const VIOLENCE = /\b(attacks?|attacked|attaques?|kill\w*|dead|deaths?|death toll|massacre|gunmen|bandits?|ambush|raids?|clash\w*|airstrikes?|drone strike|bombing|violence|killings?|morts?|tues?|embuscade|affrontements?|frappes?)\b/;

export const isViolent = (title: string) => VIOLENCE.test(plain(title));

/** Zones nommées dans un titre, pour rapprocher les récits d'un même incident. « centre du Nigeria » et « Plateau » sont liés par les titres qui citent les deux. */
const AREAS: readonly [string, RegExp][] = [
  ["plateau", /\bplateau\b/],
  ["centre-nigeria", /\b(central nigeria|north central|centre du nigeria|middle belt)\b/],
  ["borno", /\b(borno|maiduguri)\b/],
  ["zamfara", /\bzamfara\b/],
  ["kaduna", /\bkaduna\b/],
  ["katsina", /\bkatsina\b/],
  ["benue", /\bbenue\b/],
  ["etat-niger", /\b(niger state|borgu)\b/],
  ["sanam", /\bsanam\b/],
  ["tillaberi", /\btillaberi\b/],
  ["diffa", /\bdiffa\b/],
  ["blue-nile", /\b(blue nile|nil bleu)\b/],
  ["darfur", /\b(darfur|darfour|el fasher)\b/],
  ["kordofan", /\bkordofan\b/],
  ["segou", /\bsegou\b/],
  ["mopti", /\bmopti\b/],
  ["kidal", /\bkidal\b/],
  ["tombouctou", /\b(tombouctou|timbuktu|tonka)\b/],
];

/** Zones trop larges pour distinguer deux incidents à elles seules. */
export const BROAD_AREAS: readonly string[] = ["centre-nigeria"];

export function areasOfTitle(title: string): string[] {
  const text = plain(title);
  return AREAS.flatMap(([key, pattern]) => (pattern.test(text) ? [key] : []));
}
