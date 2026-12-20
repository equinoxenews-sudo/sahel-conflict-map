import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { activationMessage, collectMessage } from "../lib/supervision/collect/messages";

test("une collecte en échec n'est jamais présentée comme terminée", () => {
  const text = collectMessage({ status: "failed", stats: { queries: 4, failedQueries: 4, newMatches: 0 } });
  assert.doesNotMatch(text, /terminée/);
  assert.match(text, /Aucune recherche/);
});

test("une collecte réussie sans nouveauté le dit", () => {
  assert.equal(collectMessage({ status: "ok", stats: { queries: 4, failedQueries: 0, newMatches: 0 } }), "Collecte terminée : Aucune nouvelle publication.");
  assert.match(collectMessage({ status: "ok", stats: { queries: 4, failedQueries: 0, newMatches: 3 } }), /3 nouvelles publications ajoutées/);
});

test("une collecte partielle donne le dénominateur, et les sources ajoutées sans résultat sont signalées", () => {
  const text = collectMessage({ status: "partial", stats: { queries: 6, failedQueries: 2, failedSources: 1, newMatches: 1 } });
  assert.match(text, /partielle/);
  assert.match(text, /2 recherches sur 6/);
  assert.match(text, /1 source ajoutée en panne/);
  assert.match(text, /incomplet/);
});

test("l'activation ne prétend pas que le tableau est rempli quand il est vide", () => {
  assert.match(activationMessage({ newMatches: 5 }), /ajouté 5 publications/);
  const empty = activationMessage({ newMatches: 0 });
  assert.doesNotMatch(empty, /rempli le tableau/);
  assert.match(empty, /vide/);
  assert.match(activationMessage(undefined), /vide/);
});

test("la collecte programmée ne peut pas appeler le tri par IA, même si la clé d'API existe", () => {
  const source = readFileSync("lib/supervision/collect/schedule.ts", "utf8");
  assert.match(source, /trigger: "scheduled"[^\n]*triage: null/);
});

test("la page de connexion s'adapte à la largeur du téléphone", () => {
  const source = readFileSync("app/acces/page.tsx", "utf8");
  assert.match(source, /viewport: Viewport = \{ width: "device-width"/);
});
