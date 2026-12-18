// Presse en arabe (Sky News Arabia, BBC Arabic) : reconnaissance des pays dans un titre arabe.
//
// L'arabe colle de petits mots au nom (« في » reste séparé, mais « ب », « ل », « و », « ف » se collent :
// « بمالي » = « au Mali »). Une simple recherche de texte (title.includes) est donc à la fois trop large
// (« المالي » = « financier » contient « مالي ») et trop étroite. On compare mot entier, après retrait des
// petits mots collés. « مالي » seul est ambigu (« دعم مالي » = « soutien financier ») : il n'est retenu que
// précédé d'un mot de lieu (« في مالي », « شمال مالي »…), collé à un petit mot, ou en tête de titre.

const ARABIC_LETTERS = /[\u0600-\u06FF]/;
const CLITICS = ["وب", "ول", "وف", "و", "ب", "ل", "ف"];
const PLACE_WORDS = new Set(["في", "شمال", "جنوب", "وسط", "شرق", "غرب", "جمهورية", "جيش", "حكومة", "رئيس", "باماكو"]);

/** Mots-clés arabes par zone. Même périmètre que lib/zoneKeywords.ts (pays et villes-clés du Sahel). */
export const ARABIC_ZONE_KEYWORDS: Record<string, { keywords: string[]; ambiguous?: string[] }> = {
  afrique: {
    keywords: [
      "غاو", "باماكو", "تمبكتو", "كيدال", "بوركينا", "النيجر", "السودان", "الصومال", "نيجيريا", "الساحل",
      "الكونغو", "موزمبيق", "بوركينا فاسو", "إفريقيا الوسطى", "تشاد",
    ],
    ambiguous: ["مالي"],
  },
  "moyen-orient": {
    keywords: ["إسرائيل", "غزة", "سوريا", "اليمن", "لبنان", "إيران", "العراق", "فلسطين", "الضفة الغربية"],
  },
};

export function containsArabic(text: string): boolean {
  return ARABIC_LETTERS.test(text);
}

function tokens(title: string): string[] {
  return title.split(/[^\u0600-\u06FFA-Za-z0-9]+/).filter(Boolean);
}

/** Formes possibles d'un mot sans ses petits mots collés (« بمالي » → « مالي », « بالنيجر » → « النيجر »). */
function variants(token: string): string[] {
  const out = new Set([token]);
  for (const clitic of CLITICS) {
    if (token.startsWith(clitic) && token.length > clitic.length + 1) out.add(token.slice(clitic.length));
  }
  if (/^(وب|ب|ول|ل|ف|و)ال/.test(token)) out.add(token.replace(/^(وب|ب|ول|ل|ف|و)ال/, "ال"));
  if (token.startsWith("لل")) out.add(`ال${token.slice(2)}`);
  return [...out];
}

function matchesKeyword(words: string[], keyword: string, ambiguous: boolean): boolean {
  const parts = keyword.split(" ");
  for (let i = 0; i + parts.length <= words.length; i++) {
    const slice = words.slice(i, i + parts.length);
    const first = variants(slice[0]);
    const rest = slice.slice(1);
    const sameRest = rest.every((w, j) => w === parts[j + 1]);
    if (!sameRest || !first.includes(parts[0])) continue;
    if (!ambiguous) return true;
    // « مالي » : mot de lieu avant, petit mot collé, ou premier mot du titre.
    const attached = slice[0] !== parts[0];
    if (attached || i === 0 || PLACE_WORDS.has(words[i - 1])) return true;
  }
  return false;
}

/** Vrai si le titre arabe parle d'un pays ou d'un lieu suivi par la zone. Faux pour tout titre sans arabe. */
export function matchesArabicZone(title: string, zoneSlug: string): boolean {
  const config = ARABIC_ZONE_KEYWORDS[zoneSlug];
  if (!config || !containsArabic(title)) return false;
  const words = tokens(title);
  return config.keywords.some((k) => matchesKeyword(words, k, false)) || (config.ambiguous ?? []).some((k) => matchesKeyword(words, k, true));
}
