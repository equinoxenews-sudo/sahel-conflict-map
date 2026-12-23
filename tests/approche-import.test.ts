import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { classifyObservations } from "../lib/approche/complements";
import { AUTOMATIC_SERIES } from "../lib/approche/keys";
import { coverageProfile, longTexts } from "../lib/approche/levels";
import { comparableMeasures, isOtherSourceOf, unitFamily } from "../lib/approche/measures";
import { COUNTRY_FILES } from "../lib/approche/registry.generated";
import { getApprocheData, listApprocheCountries, loadApprocheCountry } from "../lib/approche/repository";
import { CountryDataSchema, type CountryData, type Observation } from "../lib/approche/schema";
import { listCountryFiles } from "../scripts/lib/approcheContract";
import { analyzeCountry, checkBatch, moduleStrings, peerProfile, registeredCountries, urlsOf, type ImportContext } from "../scripts/lib/approcheImport";

// Import par lot : le contrôle d'un fichier ne dépend d'aucun code propre à un pays. Les pays enregistrés (France, Mali, Chine et le lot
// de cinq pays d'Afrique de l'Ouest) passent tous par le même moteur.

const ROOT = process.cwd();
const read = (code: string) => JSON.parse(fs.readFileSync(`data/approche/${code}.json`, "utf8")) as Record<string, unknown> & { observations: Record<string, unknown>[]; sources: Record<string, unknown>[] };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
// Contexte : tous les pays déjà enregistrés sauf celui qu'on contrôle (un pays ne collisionne pas avec lui-même).
const ctx = (): ImportContext => ({ root: ROOT, registered: registeredCountries(ROOT) });

const PILOTS = ["FRA", "MLI", "CHN"];
const BATCH = ["BEN", "NGA", "GHA", "GIN", "BFA"];

test("le registre des pays est généré à partir de data/approche : aucun pays n'est écrit à la main dans repository.ts", () => {
  const files = listCountryFiles(ROOT).map((entry) => entry.code);
  assert.deepEqual(Object.keys(COUNTRY_FILES).sort(), files.sort());
  for (const code of [...PILOTS, ...BATCH]) assert.ok(COUNTRY_FILES[code], `${code} enregistré`);
  const repository = fs.readFileSync("lib/approche/repository.ts", "utf8");
  assert.ok(!/\b(FRA|MLI|CHN|BEN|NGA|GHA|GIN|BFA)\b/.test(repository.replace(/\/\/.*$/gm, "")), "repository.ts ne cite aucun pays");
});

test("les cinq pays du lot sont publiés (validation de Nicolas, 05/11/2026) : l'import seul ne publie rien, le statut est celui du fichier", () => {
  for (const code of BATCH) {
    assert.equal(read(code).publication, "published", code);
    assert.ok(getApprocheData(code), `${code} est servi par le nouveau modèle`);
    assert.ok(loadApprocheCountry(code), `${code} : fiche valide`);
  }
});

test("les clés des séries automatiques réservées correspondent à celles du script de la Banque mondiale", () => {
  const script = fs.readFileSync("scripts/sync-approche-worldbank.ts", "utf8");
  const fromScript = [...script.matchAll(/\{ key: "([^"]+)", code: "[^"]+", unit: "[^"]+"(?:, currency: "[^"]+")?, topic: "([^"]+)"/g)].map((match) => ({ key: match[1], topic: match[2] }));
  assert.deepEqual(AUTOMATIC_SERIES.map((series) => ({ ...series })), fromScript);
});

test("les fiches déjà enregistrées passent le contrôle d'import sans erreur (même moteur pour tous les pays)", () => {
  for (const code of [...PILOTS, ...BATCH]) {
    const report = analyzeCountry(read(code), `${code}.json`, ctx());
    assert.deepEqual(Object.values(report.errors).flat(), [], `${code} : ${JSON.stringify(report.errors)}`);
    assert.equal(report.ok, true);
    assert.deepEqual(
      report.hidden.filter((item) => !item.reason.startsWith("masquée volontairement") && !item.reason.startsWith("statut « ")),
      [],
      `${code} : observation vérifiée sans emplacement`,
    );
  }
  // Une observation non vérifiée n'est jamais présentée comme un chiffre établi : la population 2026 de la Guinée (17,52 M, écart
  // non expliqué avec la série Banque mondiale 2025) est « conflicting » : consultable avec son avertissement, plus masquée
  // (correction d'affichage demandée par Nicolas ; voir tests/approche-affichage.test.ts).
  const guinea = analyzeCountry(read("GIN"), "GIN.json", ctx());
  assert.deepEqual(guinea.hidden.map((item) => item.key), []);
});

test("le contrôle refuse chaque famille d'anomalie, avec un message par pays", () => {
  const base = () => clone(read("BEN"));
  const run = (raw: unknown, name = "BEN.json") => analyzeCountry(raw, name, ctx());

  // Schéma
  const noPeriod = base();
  delete noPeriod.observations[0].referencePeriod;
  assert.ok(run(noPeriod).errors.schema.some((message) => message.includes("referencePeriod")), "période obligatoire");
  assert.equal(run({ countryCode: "XXX" }).ok, false);

  // Références : une observation cite une source qui n'existe pas
  const orphan = base();
  orphan.observations[0].sourceIds = ["S-INEXISTANTE"];
  assert.ok(run(orphan).errors.publication.some((message) => message.includes("S-INEXISTANTE")), "référence cassée");

  // Licences : une source de SIPRI est refusée, même relayée
  const sipri = base();
  sipri.sources[0].publisher = "SIPRI";
  assert.ok(run(sipri).errors.publication.length > 0, "source exclue");

  // Collisions : doublon de clé, clé réservée aux séries automatiques
  const duplicate = base();
  duplicate.observations.push({ ...clone(duplicate.observations[0]), id: "ben-duplicate" });
  assert.ok(run(duplicate).errors.collisions.some((message) => message.includes("identity.capital")));
  const reserved = base();
  reserved.observations[0].key = "economy.gdp_growth";
  assert.ok(run(reserved).errors.collisions.some((message) => message.includes("réservée aux séries automatiques")));

  // Enregistrement : nom de fichier, zone, adresse prise par un autre pays, fiche inconnue
  assert.ok(run(base(), "XXX.json").errors.registry.some((message) => message.includes("nom de fichier")));
  const zone = base();
  zone.zoneSlug = "atlantide";
  assert.ok(run(zone).errors.registry.some((message) => message.includes("zone inconnue")));
  const taken = base();
  taken.slug = "mali";
  assert.ok(run(taken).errors.registry.some((message) => message.includes("déjà prise par MLI")));
  const unknown = base();
  unknown.slug = "pays-imaginaire";
  assert.ok(run(unknown).errors.registry.some((message) => message.includes("aucune fiche pays connue")));
  assert.equal(run(unknown).ok, false);
});

test("un lot est refusé pays par pays : deux fichiers ne portent ni le même code ni la même adresse", () => {
  const one = analyzeCountry(read("BEN"), "BEN.json", ctx());
  const two = analyzeCountry(read("BEN"), "BEN-bis.json", ctx());
  checkBatch([
    { report: one, slug: "benin" },
    { report: two, slug: "benin" },
  ]);
  assert.equal(one.ok, false);
  assert.ok(one.errors.registry.some((message) => message.includes("plusieurs fichiers du lot")));
});

test("les adresses des sources et des licences sont extraites pour le contrôle réseau", () => {
  const urls = urlsOf({ sources: [{ canonicalUrl: "https://a.example/x", licenseUrl: "https://a.example/licence" }, { canonicalUrl: "https://b.example/y", licenseUrl: null }] });
  assert.deepEqual(urls, ["https://a.example/x", "https://a.example/licence", "https://b.example/y"]);
});

test("les textes identiques entre pays et les textes répétés sont signalés, sans bloquer (gabarit non personnalisé)", () => {
  assert.deepEqual(moduleStrings({ a: { summary: "Un texte suffisamment long pour compter comme contenu éditorial répété." }, id: "x" }), ["Un texte suffisamment long pour compter comme contenu éditorial répété."]);
  // Gabarit : un autre pays reprend à l'identique les modules du Bénin.
  const benin = read("BEN");
  const twin = peerProfile("XXX", { observations: [], modules: benin.modules });
  const copied = analyzeCountry(benin, "BEN.json", { ...ctx(), peers: [twin] });
  assert.ok(copied.warnings.some((warning) => warning.startsWith("[textes identiques entre pays]") && warning.includes("XXX")));
  assert.equal(copied.ok, true, "un avertissement documentaire ne bloque pas l'enregistrement");
  // Répétition : le même texte dans trois rubriques de la fiche.
  const repeated = clone(benin) as typeof benin & { modules: { overview: { strengths: { summary: string }[] } } };
  const text = "Un même texte de plus de cinquante caractères repris dans plusieurs rubriques de la fiche.";
  repeated.modules.overview.strengths.forEach((item) => (item.summary = text));
  repeated.modules.overview.strengths.push({ ...repeated.modules.overview.strengths[0] });
  assert.ok(analyzeCountry(repeated, "BEN.json", ctx()).warnings.some((warning) => warning.startsWith("[textes répétés]")));
  // Les cinq fiches corrigées n'ont plus de texte commun avec les autres pays.
  for (const code of BATCH) {
    const report = analyzeCountry(read(code), `${code}.json`, ctx());
    assert.ok(!report.warnings.some((warning) => warning.startsWith("[textes identiques entre pays]")), `${code} : plus de gabarit commun`);
    assert.ok(!report.warnings.some((warning) => warning.startsWith("[textes répétés]")), `${code} : plus de texte répété`);
  }
});

test("le rapport signale, en avertissements, les sources jamais référencées, les topics sans regroupement d'indicateurs, les libellés incohérents et les données invisibles", () => {
  const raw = clone(read("BFA"));
  raw.sources.push({ id: "S-BFA-ORPHELINE", publisher: "Organisme", title: "Source jamais citée", canonicalUrl: "https://example.org/orpheline", accessedAt: "2026-11-02", license: null, reuse: "citation_only", language: "fr" });
  // Topic de domaine : « politics » ne regroupe pas d'indicateurs comparables.
  raw.observations[1].topic = "politics";
  raw.observations[2].topic = "politics";
  // Libellé incohérent : une année absente de la période ; même libellé pour deux clés.
  raw.observations[0].label = "Capitale en 2031";
  raw.observations.push({ ...clone(raw.observations[1]), id: "bfa-double", key: "politics.head_of_state_bis", label: String(raw.observations[1].label) });
  // Clé institutionnelle différente de celle du Mali pour le même libellé (« Membre de l'UEMOA »).
  const uemoa = raw.observations.find((item) => item.key === "institutions.uemoa");
  assert.ok(uemoa);
  uemoa.key = "institutions.waemu";
  // Observation sans label ni rubrique connue : visible nulle part.
  raw.observations.push({ ...clone(raw.observations[1]), id: "bfa-invisible", key: "mystere.sans_rubrique", label: null, topic: null });
  const report = analyzeCountry(raw, "BFA.json", ctx());
  assert.equal(report.ok, true, "ce sont des avertissements : aucune décision éditoriale n'est bloquée par le moteur");
  const has = (prefix: string, text: string) => report.warnings.some((warning) => warning.startsWith(prefix) && warning.includes(text));
  assert.ok(has("[sources jamais référencées]", "S-BFA-ORPHELINE"));
  assert.ok(has("[topic]", "« politics »"), "un mot de domaine ne regroupe pas d'indicateurs");
  assert.ok(has("[libellés]", "identity.capital"), "année du libellé absente de la période");
  assert.ok(has("[libellés]", "même libellé pour plusieurs clés"));
  assert.ok(has("[libellés]", "clé institutions.waemu"), "clé à harmoniser entre pays");
  assert.ok(has("[données invisibles]", "mystere.sans_rubrique"));
});

test("les cinq fiches corrigées n'ont plus d'avertissement sur les sources, les topics, les clés institutionnelles ni les données invisibles", () => {
  for (const code of BATCH) {
    const report = analyzeCountry(read(code), `${code}.json`, ctx());
    for (const prefix of ["[sources jamais référencées]", "[topic]", "[données invisibles]"]) assert.ok(!report.warnings.some((warning) => warning.startsWith(prefix)), `${code} : ${prefix}`);
    assert.ok(!report.warnings.some((warning) => warning.includes("institutions.waemu")), `${code} : clé UEMOA harmonisée avec le Mali`);
  }
});

test("un topic qui regroupe des mesures comparables de sources différentes, ou rejoint une tuile, n'est pas signalé", () => {
  const raw = clone(read("MLI"));
  const report = analyzeCountry(raw, "MLI.json", ctx());
  assert.ok(!report.warnings.some((warning) => warning.startsWith("[topic]") && warning.includes("« growth »")), "growth rejoint la tuile de croissance");
});

test("les niveaux ne sont ni calculés ni affichés automatiquement : ils sont déclarés, et le profil de couverture éclaire la décision", () => {
  const page = fs.readFileSync("components/approche/ApprocheCountryPage.tsx", "utf8");
  assert.match(page, /data\.documentationLevel \? \(/, "le niveau n'est affiché que s'il est déclaré");
  assert.ok(!page.includes("assessLevel"));
  for (const code of [...PILOTS, ...BATCH]) assert.equal(read(code).documentationLevel, undefined, `${code} : aucun niveau déclaré`);

  const ben = loadApprocheCountry("BEN") as CountryData;
  const peers = new Set([...PILOTS, ...BATCH].filter((other) => other !== "BEN").flatMap((other) => [...longTexts((loadApprocheCountry(other) as CountryData).modules)]));
  const profile = coverageProfile(ben, peers);
  assert.ok(profile.coverage.score >= 0 && profile.coverage.score <= 1 && profile.sources.score >= 0 && profile.sources.score <= 1);
  assert.ok(profile.coverage.blocks.length >= 15, "couverture mesurée bloc par bloc");
  // Le caractère spécifique baisse quand les textes sont ceux d'autres pays, et n'est pas évalué sans autre pays.
  const copied = coverageProfile(ben, new Set(longTexts(ben.modules)));
  assert.equal(copied.specific.parts[0].value, 0);
  assert.ok((copied.specific.score ?? 1) < (profile.specific.score ?? 0));
  assert.equal(coverageProfile(ben, null).specific.parts[0].value, null);

  // Le niveau déclaré n'est qu'une information : le même fichier, avec ou sans niveau, est classé à l'identique par le moteur.
  const withLevel = CountryDataSchema.parse({ ...ben, documentationLevel: "extended" });
  assert.deepEqual([...classifyObservations(withLevel)], [...classifyObservations(ben)]);
});

test("même grandeur seulement : un chef d'État et une durée de mandat ne sont pas « d'autres sources » l'un de l'autre", () => {
  const make = (overrides: Partial<Observation>): Observation => ({ ...(read("BEN").observations[0] as unknown as Observation), ...overrides });
  const head = make({ id: "a", key: "politics.head_of_state", topic: "politics", value: "Nom", unit: null, sourceIds: ["S1"] });
  const term = make({ id: "b", key: "politics.term_years", topic: "politics", value: 5, unit: "ans", sourceIds: ["S2"] });
  assert.equal(isOtherSourceOf(head, term), false, "texte et nombre ne se comparent pas");
  const populationA = make({ id: "c", topic: "population", value: 100, unit: "habitants", sourceIds: ["S1"] });
  const populationB = make({ id: "d", topic: "population", value: 101, unit: "personnes", sourceIds: ["S2"] });
  assert.equal(isOtherSourceOf(populationA, populationB), true, "habitants et personnes : même famille d'unités");
  assert.equal(isOtherSourceOf(populationA, { ...populationB, sourceIds: ["S1"] }), false, "même source : deux mesures d'un même document");
  assert.equal(unitFamily("milliards EUR"), unitFamily("USD"));
  assert.equal(comparableMeasures(populationA, make({ id: "e", value: 3, unit: "%" })), false);
});

const BATCH2 = ["TGO", "CIV", "SEN", "NER", "MRT", "GMB", "GNB", "SLE", "LBR", "CPV"];

test("le second lot (Afrique de l'Ouest, dix pays) est enregistré, publié et sans erreur", () => {
  for (const code of BATCH2) {
    assert.ok(COUNTRY_FILES[code], `${code} enregistré`);
    assert.equal(read(code).publication, "published", code);
    assert.ok(getApprocheData(code), `${code} est servi par le nouveau modèle`);
    const report = analyzeCountry(read(code), `${code}.json`, ctx());
    assert.deepEqual(Object.values(report.errors).flat(), [], `${code} : ${JSON.stringify(report.errors)}`);
  }
  assert.ok(listApprocheCountries().length >= 18, "au moins les dix-huit premières fiches validées sont servies");
});

test("une observation en attente n'affiche aucune valeur : elle est signalée « à vérifier », jamais présentée comme vérifiée", () => {
  const pending: [string, string][] = [
    ["TGO", "demography.rural_poverty_wb"],
    ["TGO", "demography.urban_poverty_wb"],
    ["GNB", "economy.cashew_exports_share_fd"],
  ];
  for (const [code, key] of pending) {
    const data = loadApprocheCountry(code) as CountryData;
    const observation = data.observations.find((item) => item.key === key);
    assert.ok(observation, `${code} ${key}`);
    assert.equal(observation.status, "pending");
    const placement = classifyObservations(data).get(observation.id);
    assert.ok(placement && placement.kind === "panel" && placement.pending, `${code} ${key} : panneau « en attente de vérification »`);
  }
});

test("le Cap-Vert a de quoi s'afficher : fiche de l'ancien modèle, configuration de carte et contour dans le fond de carte du site", () => {
  const world = JSON.parse(fs.readFileSync("public/data/world-countries.geo.json", "utf8")) as { features: { id: string; geometry: { type: string } }[] };
  const cpv = world.features.find((feature) => feature.id === "CPV");
  assert.ok(cpv && cpv.geometry.type === "MultiPolygon", "contour des îles (Natural Earth, domaine public)");
  const zones = fs.readFileSync("lib/zoneCountries.ts", "utf8");
  assert.ok(zones.includes('"slug":"cap-vert","name":"Cap-Vert","iso3":"CPV"'), "listé dans la zone Afrique");
  const geo = fs.readFileSync("lib/countryGeoConfig.ts", "utf8");
  assert.ok(geo.includes('"cap-vert": { mainIso3: "CPV"'), "configuration de carte");
});

const BATCH_AC = ["CMR", "TCD", "CAF", "COG", "COD", "GAB", "GNQ", "AGO", "BDI", "STP"];

test("le lot Afrique centrale (dix pays) est enregistré, publié (validation de Nicolas, 05/11/2026) et sans erreur", () => {
  for (const code of BATCH_AC) {
    assert.ok(COUNTRY_FILES[code], `${code} enregistré`);
    assert.equal(read(code).publication, "published", code);
    assert.ok(getApprocheData(code), `${code} est servi par le nouveau modèle`);
    const report = analyzeCountry(read(code), `${code}.json`, ctx());
    assert.deepEqual(Object.values(report.errors).flat(), [], `${code} : ${JSON.stringify(report.errors)}`);
  }
  assert.equal(listApprocheCountries().length, 88, "les quatre-vingt-huit fiches validées sont servies");
});

const BATCH_EA = ["DJI", "ERI", "ETH", "KEN", "RWA", "SDN", "SOM", "SSD", "TZA", "UGA"];

test("le lot Afrique de l'Est (dix pays) est enregistré, publié (ordre de Nicolas, 12/11/2026) et sans erreur", () => {
  for (const code of BATCH_EA) {
    assert.ok(COUNTRY_FILES[code], `${code} enregistré`);
    assert.equal(read(code).publication, "published", code);
    assert.ok(getApprocheData(code), `${code} est servi par le nouveau modèle`);
    const report = analyzeCountry(read(code), `${code}.json`, ctx());
    assert.deepEqual(Object.values(report.errors).flat(), [], `${code} : ${JSON.stringify(report.errors)}`);
  }
  // Somalie : les deux dirigeants sont en « conflicting » ; le moteur ne les présente pas comme des faits vérifiés.
  const somalia = read("SOM");
  assert.deepEqual(somalia.observations.filter((o) => o.status === "conflicting").map((o) => o.key).sort(), ["politics.head_of_government", "politics.head_of_state"]);
  // Rwanda : l'observation en attente n'a pas de valeur.
  assert.deepEqual(read("RWA").observations.filter((o) => o.status === "pending").map((o) => o.value), [null]);
});

test("São Tomé-et-Príncipe a de quoi s'afficher : fiche de l'ancien modèle, configuration de carte, liste de la zone Afrique et contour dans le fond de carte du site", () => {
  const world = JSON.parse(fs.readFileSync("public/data/world-countries.geo.json", "utf8")) as { features: { id: string; geometry: { type: string } }[] };
  assert.equal(world.features.find((feature) => feature.id === "STP")?.geometry.type, "MultiPolygon", "contour des deux îles (Natural Earth, domaine public)");
  assert.ok(fs.readFileSync("lib/zoneCountries.ts", "utf8").includes('"slug":"sao-tome-et-principe","name":"São Tomé-et-Príncipe","iso3":"STP"'), "listé dans la zone Afrique");
  assert.ok(fs.readFileSync("lib/countryGeoConfig.ts", "utf8").includes('"sao-tome-et-principe": { mainIso3: "STP"'), "configuration de carte");
});

test("Bahreïn et le Kazakhstan ont de quoi s'afficher : fiche de l'ancien modèle, configuration de carte, liste de leur zone et contour dans le fond de carte du site", () => {
  const world = JSON.parse(fs.readFileSync("public/data/world-countries.geo.json", "utf8")) as { features: { id: string; geometry: { type: string } }[] };
  assert.equal(world.features.find((feature) => feature.id === "BHR")?.geometry.type, "Polygon", "contour de Bahreïn (Natural Earth 50 m, domaine public)");
  assert.ok(world.features.find((feature) => feature.id === "KAZ"), "contour du Kazakhstan");
  const zones = fs.readFileSync("lib/zoneCountries.ts", "utf8");
  assert.ok(zones.includes('"slug":"bahrein","name":"Bahreïn","iso3":"BHR"'), "Bahreïn listé dans la zone Moyen-Orient");
  assert.ok(zones.includes('"slug":"kazakhstan","name":"Kazakhstan","iso3":"KAZ"'), "Kazakhstan listé dans la zone Indo-Pacifique");
  const geo = fs.readFileSync("lib/countryGeoConfig.ts", "utf8");
  assert.ok(geo.includes('bahrein: { mainIso3: "BHR"'), "configuration de carte de Bahreïn");
  assert.ok(geo.includes('kazakhstan: { mainIso3: "KAZ"'), "configuration de carte du Kazakhstan");
  for (const code of ["BHR", "KAZ"]) {
    assert.ok(COUNTRY_FILES[code], `${code} enregistré`);
    assert.equal(read(code).publication, "published", `${code} est publié (ordre de Nicolas, 23/12/2026)`);
  }
});

test("Sri Lanka et Maldives ont de quoi s'afficher : fiche de l'ancien modèle, configuration de carte, liste de la zone Indo-Pacifique et contour dans le fond de carte du site", () => {
  const world = JSON.parse(fs.readFileSync("public/data/world-countries.geo.json", "utf8")) as { features: { id: string; geometry: { type: string; coordinates: unknown[] } }[] };
  const maldives = world.features.find((feature) => feature.id === "MDV");
  assert.equal(maldives?.geometry.type, "MultiPolygon", "contour des Maldives (Natural Earth 10 m, domaine public)");
  assert.ok((maldives?.geometry.coordinates.length ?? 0) > 100, "les atolls des Maldives, pas seulement Malé");
  assert.ok(world.features.find((feature) => feature.id === "LKA"), "contour du Sri Lanka");
  const zones = fs.readFileSync("lib/zoneCountries.ts", "utf8");
  assert.ok(zones.includes('"slug":"sri-lanka","name":"Sri Lanka","iso3":"LKA"'), "Sri Lanka listé dans la zone Indo-Pacifique");
  assert.ok(zones.includes('"slug":"maldives","name":"Maldives","iso3":"MDV"'), "Maldives listées dans la zone Indo-Pacifique");
  const geo = fs.readFileSync("lib/countryGeoConfig.ts", "utf8");
  assert.ok(geo.includes('"sri-lanka": { mainIso3: "LKA"'), "configuration de carte du Sri Lanka");
  assert.ok(geo.includes('maldives: { mainIso3: "MDV"'), "configuration de carte des Maldives");
  for (const code of ["LKA", "MDV"]) {
    assert.ok(COUNTRY_FILES[code], `${code} enregistré`);
    assert.equal(read(code).publication, "published", `${code} est publié (ordre de Nicolas, 23/12/2026)`);
  }
});

test("lot 05 V1.1 : la tuile « Dette publique » lit une seule observation economy.public_debt_gdp par pays ; les autres mesures s'ouvrent dans « Autres sources »", () => {
  for (const code of ["KOR", "MNG", "LAO", "MMR", "THA", "DEU", "GBR", "KHM", "LKA", "MDV"]) {
    const data = loadApprocheCountry(code);
    assert.ok(data, `${code} : fiche valide`);
    const anchors = data.observations.filter((item) => item.key === "economy.public_debt_gdp");
    assert.equal(anchors.length, 1, `${code} : une seule observation de dette pour la tuile`);
    for (const other of data.observations.filter((item) => item.key !== "economy.public_debt_gdp" && item.topic === anchors[0].topic && typeof item.value === "number" && item.unit === anchors[0].unit)) {
      assert.ok(isOtherSourceOf(anchors[0], other), `${code} : ${other.key} s'ouvre dans le volet « Autres sources » de la tuile`);
    }
  }
  // Allemagne et Royaume-Uni : les anciennes clés qui laissaient la tuile vide (V1) ont disparu.
  assert.ok(!read("GBR").observations.some((item) => item.key === "economy.debt_gdp_imf_2026"));
});
