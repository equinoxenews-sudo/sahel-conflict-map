import assert from "node:assert/strict";
import test from "node:test";
import {
  checkNote, doublonsPrompt, EVENEMENTS_NOTES, parseReference, parseTriReply, referencePairs, reviewHtml, scoreDoublons, scoreTri, shuffled, triPrompt, triVerdict,
  type RefArticle, type TriItem,
} from "../lib/ai/evalMetrics";

const article = (n: number, extra: Partial<RefArticle> = {}): RefArticle => ({
  n, titre: `Titre ${n}`, langue: "fr", extrait: `Extrait ${n}`, texte: `Texte ${n} avec 120 morts`, ref_gravite: 3, ref_zone: ["afrique"], ref_doublon: null, ref_chine: "non", ...extra,
});
const reply = (gravite: number, zone = "afrique", chine = "non") => JSON.stringify({ gravite, zone, sensible_chine: chine, resume: "r" });
const item = (a: RefArticle, text: string | null, extra: Partial<TriItem> = {}): TriItem => ({ article: a, text, costUsd: 0.001, latencyMs: 100, ...extra });

test("parseReference : jeu valide accepté, gravité hors 1-5 refusée", () => {
  const ok = parseReference([{ n: 1, titre: "t", ref_gravite: 4, ref_zone: ["europe"], ref_chine: "non" }]);
  assert.equal(ok[0].extrait, "");
  assert.equal(ok[0].ref_doublon, null);
  assert.throws(() => parseReference([{ n: 1, titre: "t", ref_gravite: 7, ref_zone: ["europe"], ref_chine: "non" }]));
});

test("prompt de tri : « court » = titre + extrait, « complet » = titre + texte", () => {
  const a = article(1);
  assert.match(triPrompt(a, "court"), /Titre : Titre 1\nExtrait 1$/);
  assert.match(triPrompt(a, "complet"), /Titre : Titre 1\n\nTexte 1 avec 120 morts$/);
  assert.match(doublonsPrompt([a]), /^Voici une liste d'articles/);
});

test("lecture d'une réponse de tri : JSON entouré de texte accepté, gravité hors grille ou texte libre refusés", () => {
  assert.deepEqual(parseTriReply(`Voici : ${reply(4, "Moyen-Orient", "Oui")}`), { gravite: 4, zone: "moyen-orient", chine: "oui" });
  assert.equal(parseTriReply('{"gravite": 9, "zone": "europe"}'), null);
  assert.equal(parseTriReply('{"gravite": 2.5}'), null);
  assert.equal(parseTriReply("Je ne sais pas"), null);
  assert.equal(parseTriReply('[1,2]'), null);
});

test("score du tri : exact, à un cran, trop haut / trop bas, zone, Chine, JSON invalide, réponses coupées, coût", () => {
  const items = [
    item(article(1), reply(3)),                                              // exact
    item(article(2), reply(4)),                                              // trop haut, à 1 près
    item(article(3), reply(1)),                                              // trop bas, loin
    item(article(4, { ref_chine: "oui" }), reply(3, "europe", "oui")),       // exact, mauvaise zone, Chine juste
    item(article(5), "pas du json"),                                         // invalide
    item(article(6), null),                                                  // appel échoué
    item(article(7), '{"gravite":', { finishReason: "length" }),            // coupé
  ];
  const score = scoreTri(items);
  assert.deepEqual(
    [score.articles, score.jsonValid, score.graviteExacte, score.graviteA1Pres, score.tropHaut, score.tropBas, score.zoneOk, score.chineOk, score.coupees],
    [7, 4, 2, 3, 1, 1, 3, 4, 1],
  );
  assert.ok(Math.abs(score.coutUsd - 0.007) < 1e-12);
  assert.equal(score.latenceMedianeMs, 100);
});

test("verdict du tri : seuils de la consigne (zones ≥ 90 %, ±1 ≥ 90 %, écart ≤ 15 points, JSON ≥ 99 %)", () => {
  const good = Array.from({ length: 100 }, (_, i) => item(article(i + 1), reply(i < 60 ? 3 : i < 94 ? 4 : 2)));
  // 60 exacts, 34 trop hauts (à 1 près), 6 trop bas (à 1 près) : écart 28 points → échec sur le biais seul.
  const biased = triVerdict(scoreTri(good));
  assert.equal(biased.ok, false);
  assert.deepEqual(biased.criteria.map((criterion) => criterion.ok), [true, true, false, true]);
  const balanced = Array.from({ length: 100 }, (_, i) => item(article(i + 1), reply(i < 60 ? 3 : i < 80 ? 4 : 2)));
  assert.equal(triVerdict(scoreTri(balanced)).ok, true);
  const badJson = [...balanced.slice(0, 98), item(article(99), "x"), item(article(100), "y")];
  const verdict = triVerdict(scoreTri(badJson));
  assert.equal(verdict.ok, false);
  assert.equal(verdict.criteria[3].ok, false);
});

test("doublons : paires de la référence, précision et rappel", () => {
  const articles = [article(1), article(2, { ref_doublon: 1 }), article(3, { ref_doublon: 1 }), article(4), article(5, { ref_doublon: 4 })];
  assert.deepEqual([...referencePairs(articles)].sort(), ["1-2", "1-3", "2-3", "4-5"]);
  const perfect = scoreDoublons('{"groupes": [[1,2,3],[4,5]]}', articles);
  assert.deepEqual([perfect.paires, perfect.justes, perfect.precision, perfect.rappel], [4, 4, 1, 1]);
  const partial = scoreDoublons('texte {"groupes": [[1,2],[3,4]]}', articles);
  assert.deepEqual([partial.paires, partial.justes, partial.precision, partial.rappel], [2, 1, 0.5, 0.25]);
  assert.deepEqual(scoreDoublons(null, articles), { paires: 0, justes: 0, precision: 0, rappel: 0 });
  assert.equal(scoreDoublons("pas du json", articles).paires, 0);
});

test("contrôle des notes : sources citées inexistantes et chiffres absents des sources", () => {
  const sources = [{ titre: "Pont", texte: "Le pont a été touché, 3 morts et 1 250 blessés." }, { titre: "Suite", texte: "Kiev dément." }];
  const checks = checkNote("Faits : 3 morts [S1], 1 250 blessés [S1], 42 drones [S2], source fantôme [S5].", sources);
  assert.equal(checks.sourcesCitees, 3);
  assert.equal(checks.sourcesInventees, 1);
  assert.equal(checks.chiffres, 2, "les chiffres isolés de 1 à 9 ne comptent pas (numéros de source, parties)");
  assert.equal(checks.chiffresAbsentsDesSources, 1, "42 n'est pas dans les sources");
  assert.equal(checks.mots, 15);
});

test("relecture à l'aveugle : mélange reproductible, événements de référence, page sans nom de modèle", () => {
  const routes = ["a", "b", "c"];
  assert.deepEqual(shuffled(routes, 42), shuffled(routes, 42));
  assert.deepEqual([...shuffled(routes, 7)].sort(), routes);
  assert.equal(Object.keys(EVENEMENTS_NOTES).length, 5);
  const html = reviewHtml([{ evenement: "Pont <de> Crimée", lettre: "A", texte: "Texte & fait" }, { evenement: "Pont <de> Crimée", lettre: "B", texte: "Autre" }]);
  assert.match(html, /Version A/);
  assert.match(html, /Pont &lt;de&gt; Crimée/);
  assert.match(html, /Texte &amp; fait/);
  assert.equal(/anthropic|mistral|openai/i.test(html), false);
});
