import assert from "node:assert/strict";
import { test } from "node:test";
import { COMMON_LABELS, commonLabel } from "../lib/approche/labels";
import { COUNTRY_FILES } from "../lib/approche/registry.generated";
import { loadApprocheCountry } from "../lib/approche/repository";
import { gapUnit, comparableGap, metricViews } from "../lib/approche/view";

const load = (code: string) => {
  const data = loadApprocheCountry(code);
  assert.ok(data, `${code} : fiche valide`);
  return data;
};

test("libellés communs : les variantes connues sont ramenées à un libellé, le reste est gardé", () => {
  assert.equal(commonLabel("institutions.nato", "Membre de l'OTAN"), "OTAN", "apostrophe droite ou courbe");
  assert.equal(commonLabel("politics.head_of_government", "Premier ministre"), "Premier ministre", "le Premier ministre ne dirige pas toujours le gouvernement");
  assert.equal(commonLabel("identity.capital", "Capitale administrative"), "Capitale administrative");
  assert.equal(commonLabel("x", null), null);
  for (const [key, { label }] of Object.entries(COMMON_LABELS)) assert.equal(commonLabel(key, label), label, `${key} : stable`);
});

test("libellés communs : aucune variante connue ne subsiste sur une fiche servie", () => {
  for (const code of Object.keys(COUNTRY_FILES)) {
    for (const { key, label } of load(code).observations) assert.ok(!label || !COMMON_LABELS[key]?.variants.includes(label), `${code} ${key} : ${label}`);
  }
});

test("projections FMI : deux années, deux libellés", () => {
  const labels = new Set(load("ARM").observations.filter((item) => /^economy\.imf_growth_202[67]$/.test(item.key)).map((item) => item.label));
  assert.equal(labels.size, 2);
});

test("écart entre deux pourcentages : en points ; rien entre deux périmètres de dette", () => {
  const germany = load("DEU").observations;
  const anchor = germany.find((item) => item.key === "economy.public_debt_gdp");
  const other = germany.find((item) => item.key === "economy.debt_gdp_ec_2026");
  assert.ok(anchor && other);
  assert.equal(gapUnit(anchor), "point(s)");
  assert.equal(comparableGap(anchor, other), "-0,3");
  assert.equal(gapUnit({ ...anchor, unit: "habitants" }), "%");
  for (const code of ["LAO", "LKA"]) {
    const debt = metricViews(load(code)).get("economy.public_debt_gdp");
    assert.equal(debt?.others.length, 1, `${code} : l'autre mesure reste dans « Autres sources »`);
    assert.equal(debt?.others[0].gapPercent, null, `${code} : notions de dette différentes, aucun écart chiffré`);
  }
});

test("Moldavie : Premier ministre en fonction, plus de vacance annoncée", () => {
  const data = load("MDA");
  assert.equal(data.observations.find((item) => item.key === "politics.head_of_government")?.value, "Vasile Tofan");
  assert.doesNotMatch(JSON.stringify(data.modules), /désignation d’un candidat|transition gouvernementale/i);
});
