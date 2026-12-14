import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutCountries } from "../lib/supervision/data/board";
import { matchCountry } from "../lib/supervision/data/mapping";
import { emphasis } from "../lib/supervision/synthesis/synthesis";
import { addCheckbox, bracketSegments, cleanSelection, noteLines, toggleLine } from "../lib/supervision/workspace/links";
import { summarizeUsage } from "../lib/supervision/workspace/usage";

test("notes : cases à cocher, sans toucher au reste", () => {
  const body = "Suivi\n- [ ] appeler\n[x] vérifier";
  assert.deepEqual(noteLines(body).map((line) => line.checked), [null, false, true]);
  assert.equal(toggleLine(body, 1), "Suivi\n- [x] appeler\n[x] vérifier");
  assert.equal(toggleLine(body, 2), "Suivi\n- [ ] appeler\n- [ ] vérifier");
  assert.equal(toggleLine(body, 0), body);
  assert.equal(addCheckbox("a"), "a\n- [ ] ");
  assert.equal(addCheckbox(""), "- [ ] ");
});

test("notes : [terme] devient une entité possible ; ni les cases ni les liens [[…]]", () => {
  assert.deepEqual(bracketSegments("Voir [Pascal Tigri] et [[Fiche]] [ ]"), [
    { term: false, text: "Voir " },
    { term: true, text: "Pascal Tigri" },
    { term: false, text: " et [[Fiche]] [ ]" },
  ]);
  assert.equal(cleanSelection(" « Romuald Wadagni », "), "Romuald Wadagni");
  assert.equal(cleanSelection(" . "), "");
});

test("utilisation IA : le réel des appels réglés, la réservation des appels en cours, rien pour les annulés", () => {
  const usage = summarizeUsage(
    [
      { job: "supervision-triage", status: "settled", reserved_usd: "0.02", actual_usd: "0.01" },
      { job: "supervision-synthesis", status: "reserved", reserved_usd: 0.05, actual_usd: null },
      { job: "supervision-synthesis", status: "released", reserved_usd: 9, actual_usd: null },
    ],
    5,
  );
  assert.equal(usage.spentUsd.toFixed(2), "0.06");
  assert.equal(usage.percent, 1);
  assert.deepEqual(usage.items.map((item) => [item.label, item.calls]), [["Synthèses rédigées", 1], ["Tri des titres", 1]]);
});

test("veille d'un pays : un article multi-pays n'entre que s'il s'y passe ou si son titre le cite", () => {
  const benin = [matchCountry("BEN")!];
  assert.equal(aboutCountries({ title: "Mali : les médecins du public interdits de privé", place_country: "Mali" }, benin), false);
  assert.equal(aboutCountries({ title: "Indice des visas : le Tchad en tête", place_country: null }, benin), false);
  assert.equal(aboutCountries({ title: "Le Bénin valide son budget", place_country: null }, benin), true);
  assert.equal(aboutCountries({ title: "Accord frontalier signé", place_country: "Bénin" }, benin), true);
});

test("synthèse : mots saillants découpés ; marque isolée ou passage trop long sans effet", () => {
  assert.deepEqual(emphasis("Le **JNIM** avance"), [{ strong: false, text: "Le " }, { strong: true, text: "JNIM" }, { strong: false, text: " avance" }]);
  assert.deepEqual(emphasis("Bloqué ** depuis"), [{ strong: false, text: "Bloqué  depuis" }]);
  assert.equal(emphasis(`**${"a".repeat(120)}**`)[0].strong, false);
});
