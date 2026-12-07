// Supervision V1 : reconnaître qu'un texte parle bien d'UN pays. Module PUR et DÉTERMINISTE (aucun appel IA).
// Trois verdicts : « sure » (le pays est cité sans ambiguïté), « uncertain » (nom partagé avec un autre lieu et aucun indice) et
// « no ». Les cas incertains ne sont pas affichés ; ils sont comptés et pourront être qualifiés plus tard.
// Les listes sont courtes, lisibles et se corrigent à la main. Un pays sans profil est reconnu par son nom, comme avant.

import { containsTerm, fold } from "./terms";

export interface CountryProfile {
  /** Autres noms du pays. */
  aliases?: readonly string[];
  /** Gentilés, capitale, principales villes et régions : à eux seuls ils désignent le pays. */
  markers?: readonly string[];
  /** Expressions qui contiennent le nom du pays mais désignent AUTRE CHOSE : retirées du texte avant la recherche. */
  masks?: readonly string[];
  /** Nom partagé avec un lieu étranger (« Niger » : le pays et un État du Nigeria). */
  ambiguous?: {
    /** Indices que le texte parle de l'autre lieu. */
    foreign: readonly string[];
    /** Indices qu'il parle bien du pays (valent seulement si le nom est cité). */
    local: readonly string[];
    /** Tournures françaises qui ne désignent que le pays. */
    phrases: readonly string[];
    /** Éditeurs qui, sans autre indice, parlent le plus souvent de l'autre lieu. */
    foreignPublishers: readonly string[];
  };
}

const NIGERIAN_PUBLISHERS = ["punch", "daily trust", "vanguard", "the nation newspaper", "premium times", "daily post", "guardian nigeria", "leadership", "tribune online", "channels television", "thisday", "the sun nigeria", "blueprint", "thecable", "naija news", "pulse nigeria", "daily nigerian", "sahara reporters"];

export const COUNTRY_PROFILES: Record<string, CountryProfile> = {
  NER: {
    markers: ["nigerien", "nigerienne", "nigeriens", "nigeriennes", "niamey", "agadez", "tillaberi", "tillabery", "diffa", "tahoua", "dosso", "maradi", "zinder", "tchiani", "tiani"],
    masks: ["niger state", "niger states", "niger delta", "river niger", "niger river", "etat du niger", "delta du niger", "fleuve niger"],
    ambiguous: {
      foreign: ["niger state", "niger states", "bandits", "bandit", "tinubu", "borgu", "minna", "kontagora", "shiroro", "kebbi", "jigawa", "zamfara", "kaduna", "benue", "plateau", "lga", "fulani", "kambari"],
      local: ["junta", "junte", "jihadists", "jihadistes", "islamic state", "etat islamique", "national guard", "garde nationale", "defense ministry", "defence ministry", "ministere de la defense", "soldiers", "soldats", "sahel", "burkina", "mali", "chad", "tchad", "niger republic", "military government", "algeria", "algerian", "france", "french", "chinese", "western niger", "southwest niger", "southeast niger", "southwestern niger", "southeastern niger"],
      phrases: ["au niger", "du niger", "le niger"],
      foreignPublishers: NIGERIAN_PUBLISHERS,
    },
  },
  NGA: {
    markers: ["nigerian", "nigerians", "nigeriane", "nigerianes", "nigerians", "abuja", "lagos", "kano", "maiduguri", "borno", "zamfara", "kaduna", "katsina", "sokoto", "benue", "yobe", "adamawa", "plateau state", "niger state", "borgu", "tinubu"],
  },
  SDN: {
    markers: ["sudanese", "soudanais", "soudanaise", "khartoum", "darfur", "darfour", "kordofan", "port sudan", "port soudan", "omdurman", "el fasher", "al fashir", "blue nile", "nil bleu", "rapid support forces", "forces de soutien rapide"],
    masks: ["south sudan", "south sudanese", "soudan du sud", "sud soudan", "sud soudanais", "sud soudanaise"],
  },
  SSD: { markers: ["juba", "djouba", "south sudanese", "sud soudanais", "sud soudanaise"] },
  CIV: { aliases: ["ivory coast"], markers: ["ivorian", "ivorians", "ivoirien", "ivoirienne", "ivoiriens", "ivoiriennes", "abidjan", "yamoussoukro", "bouake"] },
  TWN: { markers: ["taiwanese", "taiwanais", "taiwanaise", "taipei", "kaohsiung"] },
  MLI: { markers: ["malian", "malians", "malien", "malienne", "maliens", "bamako", "mopti", "gao", "tombouctou", "timbuktu", "kidal", "segou"] },
  BFA: { markers: ["burkina", "burkinabe", "ouagadougou", "bobo dioulasso", "djibo"] },
  TCD: { markers: ["chadian", "chadians", "tchadien", "tchadienne", "tchadiens", "n djamena", "ndjamena"] },
  SEN: { markers: ["senegalese", "senegalais", "senegalaise", "dakar", "casamance"] },
  BEN: { markers: ["beninese", "beninois", "beninoise", "cotonou", "porto novo"] },
  CMR: { markers: ["cameroonian", "camerounais", "camerounaise", "yaounde", "douala"] },
  GIN: {
    markers: ["guinean", "guineen", "guineenne", "guineens", "conakry"],
    masks: ["guinea bissau", "bissau guinean", "equatorial guinea", "papua new guinea", "gulf of guinea", "golfe de guinee", "guinee bissau", "guinee equatoriale", "nouvelle guinee"],
  },
  COG: { aliases: ["congo", "congo brazzaville"], markers: ["brazzaville", "pointe noire"], masks: ["dr congo", "democratic republic of congo", "democratic republic of the congo", "rd congo", "republique democratique du congo"] },
  COD: { aliases: ["dr congo", "drc", "rd congo", "rdc", "democratic republic of congo", "democratic republic of the congo"], markers: ["kinshasa", "goma", "bukavu", "kivu", "ituri", "lubumbashi"] },
  DMA: { masks: ["dominican republic", "republique dominicaine"] },
};

export type Citation = { verdict: "sure" | "uncertain"; word: string } | { verdict: "no"; homonym: string | null };

/** Retire les expressions homonymes d'un texte déjà normalisé (les plus longues d'abord). */
function mask(folded: string, masks: readonly string[]): { text: string; hit: string | null } {
  let text = folded;
  let hit: string | null = null;
  for (const phrase of [...masks].sort((a, b) => b.length - a.length)) {
    const needle = ` ${fold(phrase).trim()} `;
    while (text.includes(needle)) {
      text = text.replace(needle, " | ");
      hit ??= phrase;
    }
  }
  return { text, hit };
}

/** `names` : noms officiels du pays (français et anglais). `source` : nom de l'éditeur, s'il est connu. */
export function citesCountry(rawText: string, iso3: string, names: readonly string[], source: string | null = null): Citation {
  const folded = fold(rawText);
  const profile = COUNTRY_PROFILES[iso3] ?? {};
  const masked = mask(folded, profile.masks ?? []);
  const marker = (profile.markers ?? []).find((word) => containsTerm(masked.text, word));
  const named = [...names, ...(profile.aliases ?? [])].find((word) => containsTerm(masked.text, word));
  const ambiguous = profile.ambiguous;

  if (!ambiguous) {
    // Un indice du pays peut contenir une expression masquée ailleurs (« niger state » désigne le Nigeria) : relu sur le texte entier.
    const found = named ?? marker ?? (profile.markers ?? []).find((word) => containsTerm(folded, word) && !(profile.masks ?? []).includes(word));
    return found ? { verdict: "sure", word: found } : { verdict: "no", homonym: masked.hit };
  }

  if (marker) return { verdict: "sure", word: marker };
  if (!named) return { verdict: "no", homonym: masked.hit };
  const foreign = ambiguous.foreign.find((word) => containsTerm(folded, word));
  if (foreign) return { verdict: "no", homonym: foreign };
  if (ambiguous.phrases.some((phrase) => containsTerm(masked.text, phrase))) return { verdict: "sure", word: named };
  const publisher = fold(source ?? "");
  if (ambiguous.foreignPublishers.some((entry) => containsTerm(publisher, entry))) return { verdict: "uncertain", word: named };
  const local = ambiguous.local.find((word) => containsTerm(folded, word));
  return local ? { verdict: "sure", word: named } : { verdict: "uncertain", word: named };
}
