import assert from "node:assert/strict";
import test from "node:test";
import { classifyObservations, complementPanels } from "../lib/approche/complements";
import { defenseSections, leaderRows } from "../lib/approche/display";
import { FRESHNESS_RULES, periodYear, recentMeasures, staleYear } from "../lib/approche/freshness";
import { DefenseModuleSchema } from "../lib/approche/modules";
import { COUNTRY_FILES } from "../lib/approche/registry.generated";
import { loadApprocheCountry } from "../lib/approche/repository";
import { CountryDataSchema, ObservationSchema, type CountryData, type Observation } from "../lib/approche/schema";
import { conflictViews, metricViews } from "../lib/approche/view";

// Non-régression des quatre corrections d'affichage : fraîcheur des chiffres, Défense et sécurité intérieure, fonctions
// gouvernementales, sources contradictoires. D'abord sur des fiches d'essai, puis sur toutes les fiches publiées du dépôt.

const NOW = 2026;

function observation(overrides: Partial<Observation> = {}): Observation {
  return ObservationSchema.parse({
    id: "o-1",
    countryCode: "FRA",
    key: "economy.inflation_cpi",
    label: "Inflation",
    value: 100,
    unit: "%",
    referencePeriod: "2022",
    geographicScope: "Pays d'essai",
    methodology: "Essai.",
    sourceIds: ["S1"],
    collectedAt: "2026-11-01",
    verifiedAt: "2026-11-01",
    status: "verified",
    dataKind: "observed",
    ...overrides,
  });
}

function country(observations: Observation[]): CountryData {
  const source = (id: string) => ({ id, publisher: `Organisme ${id}`, title: `Source ${id}`, canonicalUrl: `https://example.org/${id}`, accessedAt: "2026-11-01", license: "Licence ouverte", reuse: "allowed" });
  return CountryDataSchema.parse({ schemaVersion: 1, countryCode: "FRA", slug: "france", zoneSlug: "europe", name: "France", publication: "published", lastCheckedAt: "2026-11-01", sources: [source("S1"), source("S2")], observations });
}

const published = Object.keys(COUNTRY_FILES).flatMap((iso3) => {
  const data = loadApprocheCountry(iso3);
  return data && data.publication === "published" ? [data] : [];
});

test("fraîcheur : âge du millésime, seuil plus court pour ce qui bouge vite", () => {
  assert.equal(periodYear("2025-2026"), 2026);
  assert.equal(periodYear("2024/25"), 2024);
  assert.equal(periodYear("2026-07"), 2026);
  assert.equal(staleYear(observation({ referencePeriod: "2023" }), NOW), 2023);
  assert.equal(staleYear(observation({ referencePeriod: "2024" }), NOW), null);
  assert.equal(staleYear(observation({ key: "research.rd_gdp", referencePeriod: "2023" }), NOW), null);
  assert.equal(staleYear(observation({ key: "research.rd_gdp", referencePeriod: "2022" }), NOW), 2022);
  assert.equal(staleYear(observation({ key: "geography.surface_area", referencePeriod: "2011" }), NOW), null);
});

test("fraîcheur : seuils de 3 et 4 ans, modifiables en un seul endroit", () => {
  assert.deepEqual([FRESHNESS_RULES.fastAfterYears, FRESHNESS_RULES.slowAfterYears, FRESHNESS_RULES.recentMaxAgeYears], [3, 4, 2]);
  const old = observation({ referencePeriod: "2023" });
  assert.equal(staleYear(old, NOW, { ...FRESHNESS_RULES, fastAfterYears: 5 }), null);
  assert.equal(staleYear(old, NOW, { ...FRESHNESS_RULES, fastSubjects: [] }), null);
  const recent = observation({ id: "o-2", key: "economy.inflation_local", referencePeriod: "2024", sourceIds: ["S2"] });
  assert.equal(recentMeasures(observation(), [recent], NOW).length, 1);
  assert.equal(recentMeasures(observation(), [recent], NOW, { ...FRESHNESS_RULES, recentMaxAgeYears: 1 }).length, 0);
});

test("contradictions : jamais déduites d'un écart, ni rattachées à une autre grandeur, un autre périmètre ou une projection", () => {
  const series = observation({ key: "economy.gdp_growth", value: 3.1, referencePeriod: "2025" });
  const other = (overrides: Partial<Observation>) => observation({ id: "o-2", key: "economy.growth_other", value: -12, referencePeriod: "2025", sourceIds: ["S2"], status: "conflicting", ...overrides });
  const disputesOf = (item: Observation) => metricViews(country([series, item]), NOW).get("economy.gdp_growth")?.disputes;
  // Deux méthodes, deux résultats, aucune divergence signalée par la fiche : « autres sources », jamais une contradiction.
  assert.equal(disputesOf(other({ status: "verified", methodology: "Autre méthode." })), undefined);
  assert.equal(disputesOf(other({ unit: "points" })), undefined);
  assert.equal(disputesOf(other({ geographicScope: "Zone urbaine" })), undefined);
  assert.equal(disputesOf(other({ key: "economy.growth_projection_2025" })), undefined);
  assert.equal(disputesOf(other({}))?.samePeriod, true);
  // Écartée de la tuile, la valeur reste consultable à part.
  assert.equal(conflictViews(country([series, other({ geographicScope: "Zone urbaine" })])).size, 1);
});

test("fraîcheur : la mesure récente est montrée à côté, sans remplacer la série ni calculer d'écart", () => {
  const series = observation();
  const recent = observation({ id: "o-2", key: "economy.inflation_local_2026", label: "Inflation en monnaie locale", value: 3, referencePeriod: "2026-08", sourceIds: ["S2"] });
  const forecast = observation({ id: "o-3", key: "economy.inflation_projection_2026", value: 4, referencePeriod: "2026", sourceIds: ["S2"] });
  const otherUnit = observation({ id: "o-4", key: "economy.inflation_index", value: 140, unit: "points", referencePeriod: "2026", sourceIds: ["S2"] });
  assert.deepEqual(recentMeasures(series, [series, recent, forecast, otherUnit], NOW).map((item) => item.id), ["o-2"]);

  const view = metricViews(country([series, recent, forecast, otherUnit]), NOW).get("economy.inflation_cpi");
  assert.equal(view?.value, "100");
  assert.equal(view?.period, "2022");
  assert.equal(view?.stale?.year, 2022);
  assert.deepEqual(view?.stale?.recent.map((item) => [item.label, item.period, item.gapPercent]), [["Inflation en monnaie locale", "2026-08", null]]);
});

test("défense : la sécurité intérieure seule s'affiche, sans devenir une donnée militaire", () => {
  const item = { id: "i-1", title: "Sûreté des routes", summary: "Essai.", sourceIds: ["S1"] };
  assert.deepEqual(defenseSections(DefenseModuleSchema.parse({})), { military: false, internal: false });
  assert.deepEqual(defenseSections(DefenseModuleSchema.parse({ internalSecurity: [item] })), { military: false, internal: true });
  assert.deepEqual(defenseSections(DefenseModuleSchema.parse({ missions: [item] })), { military: true, internal: false });
});

test("fonctions : aucune ligne de chef du gouvernement sans fonction documentée, intitulé repris de la fiche", () => {
  assert.deepEqual(leaderRows({ label: "Président" }, null, false), { stateLabel: "Chef de l'État", governmentLabel: null });
  assert.deepEqual(leaderRows({ label: "Cheffe de l’État" }, { label: "Première ministre" }, false), { stateLabel: "Cheffe de l’État", governmentLabel: "Première ministre" });
  assert.equal(leaderRows(null, { label: "" }, false).governmentLabel, "Chef du gouvernement");
  assert.equal(leaderRows(null, null, true).governmentLabel, "Chef du gouvernement");
});

test("contradictions : consultables à part, jamais parmi les valeurs vérifiées ni dans les calculs", () => {
  const series = observation({ key: "economy.gdp_growth", value: 3.1, referencePeriod: "2025" });
  const disputed = observation({ id: "o-2", key: "economy.growth_estimate_2025", value: -12, referencePeriod: "2025", sourceIds: ["S2"], status: "conflicting" });
  const data = country([series, disputed]);
  const metrics = metricViews(data, NOW);
  assert.equal(metrics.has("economy.growth_estimate_2025"), false);
  assert.equal(metrics.get("economy.gdp_growth")?.disputes?.samePeriod, true);
  assert.equal(metrics.get("economy.gdp_growth")?.disputes?.measures[0].gapPercent, null);
  const view = conflictViews(data).get("economy.growth_estimate_2025");
  assert.equal(view?.conflicting, true);
  assert.equal(view?.raw, null);
  assert.equal(view?.sources[0].id, "S2");
  const placement = classifyObservations(data).get("o-2");
  assert.equal(placement?.kind, "panel");
  assert.equal(complementPanels(data, metrics).flatMap((panel) => panel.rows).find((row) => row.id === "o-2")?.metric?.conflicting, true);
});

test("fiches publiées : chaque valeur contradictoire est consultable, aucune n'est présentée comme vérifiée", () => {
  assert.ok(published.length >= 38);
  let seen = 0;
  for (const data of published) {
    const conflicts = conflictViews(data);
    const metrics = metricViews(data, NOW);
    for (const item of data.observations.filter((entry) => entry.status === "conflicting" && entry.value !== null)) {
      seen++;
      assert.equal(conflicts.get(item.key)?.conflicting, true, `${data.countryCode} ${item.key}`);
      assert.equal(metrics.has(item.key), false, `${data.countryCode} ${item.key}`);
      const kind = classifyObservations(data).get(item.id)?.kind;
      assert.ok(kind === "tile" || kind === "panel", `${data.countryCode} ${item.key} : sans emplacement (${kind})`);
    }
  }
  assert.ok(seen >= 4);
});

test("fiches publiées : la croissance contestée du Soudan garde son signalement, sans devenir une valeur vérifiée", () => {
  const sudan = published.find((data) => data.countryCode === "SDN") as CountryData;
  const growth = metricViews(sudan, NOW).get("economy.gdp_growth");
  assert.equal(growth?.disputes?.samePeriod, true);
  assert.equal(growth?.disputes?.measures[0].gapPercent, null);
});

test("fiches publiées : toute sécurité intérieure documentée a sa section", () => {
  for (const data of published) {
    const defense = data.modules.defense;
    if (!defense || (defense.internalSecurity.length === 0 && !defense.threatPosture)) continue;
    assert.equal(defenseSections(defense).internal, true, data.countryCode);
  }
});

test("fiches publiées : l'intitulé du chef du gouvernement n'est jamais supposé", () => {
  for (const data of published) {
    const metrics = metricViews(data, NOW);
    const conflicts = conflictViews(data);
    const find = (key: string) => metrics.get(key) ?? conflicts.get(key) ?? null;
    const documented = data.observations.find((item) => item.key === "politics.head_of_government");
    const { governmentLabel } = leaderRows(find("politics.head_of_state"), find("politics.head_of_government"), documented?.status === "pending");
    if (!documented) assert.equal(governmentLabel, null, data.countryCode);
    // Valeur en attente (Libye, Moldavie) : la ligne garde l'intitulé générique et affiche « À vérifier ».
    else if (documented.status === "pending") assert.equal(governmentLabel, "Chef du gouvernement", data.countryCode);
    else assert.equal(governmentLabel, documented.label || "Chef du gouvernement", data.countryCode);
  }
});

test("fiches publiées : toute valeur ancienne est signalée, avec son millésime", () => {
  let flagged = 0;
  for (const data of published) {
    for (const view of metricViews(data, NOW).values()) {
      if (view.raw === null || !/^(economy\.(gdp_nominal_usd|gdp_per_capita_usd|gdp_growth|inflation_cpi)|labour\.unemployment_ilo)$/.test(view.key)) continue;
      const year = periodYear(view.period) as number;
      if (NOW - year >= FRESHNESS_RULES.fastAfterYears) {
        flagged++;
        assert.equal(view.stale?.year, year, `${data.countryCode} ${view.key}`);
      } else assert.equal(view.stale, undefined, `${data.countryCode} ${view.key}`);
    }
  }
  assert.ok(flagged > 0);
});
