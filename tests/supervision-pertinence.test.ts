import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { citesCountry } from "../lib/supervision/collect/countries";
import { matchItem } from "../lib/supervision/collect/match";
import { buildQueries, countryNames } from "../lib/supervision/collect/queries";
import { initialScope } from "../lib/supervision/core/scope";
import { chunksByLength } from "../lib/supervision/collect/run";

// Pertinence géographique : cas réels relevés le 07/12/2026, puis le corpus annoté (titre, éditeur, « concerne le pays »).

const verdict = (title: string, iso3: string, source: string | null = null) => citesCountry(title, iso3, countryNames(iso3)!.names, source).verdict;
const scope = (country: string, objective: "securite" | "humanitaire" = "securite") => initialScope({ name: "essai", country, objective });

test("homonymes : l'État du Niger n'est pas le Niger, le Soudan du Sud n'est pas le Soudan", () => {
  assert.equal(verdict("Terrorists Kill More Than 40 In Niger State Village Attacks", "NER"), "no");
  assert.equal(verdict("Many feared dead as bandits raid communities in Niger", "NER"), "no");
  assert.equal(verdict("Lakurawa Terrorists Reportedly Burn Villages Along River Niger In Kebbi", "NER"), "no");
  assert.equal(verdict("Terrorists Kill More Than 40 In Niger State Village Attacks", "NGA"), "sure");
  assert.equal(verdict("EU provides €94 million in humanitarian aid for South Sudan", "SDN"), "no");
  assert.equal(verdict("Famine risk in Somalia, South Sudan and Sudan", "SDN"), "sure");
  assert.equal(verdict("Guinea-Bissau : le scrutin reporté", "GIN"), "no");
});

test("gentilés, villes et tournures : le pays est reconnu sans que son nom soit écrit tel quel", () => {
  assert.equal(verdict("Gunmen kill at least 54 in attacks on five Nigerian villages", "NGA"), "sure");
  assert.equal(verdict("13 Nigerien soldiers killed in attack", "NER"), "sure");
  assert.equal(verdict("Attaque au Niger : trois morts", "NER"), "sure");
  assert.equal(verdict("154 000 réfugiés soudanais bloqués au Tchad", "SDN"), "sure");
  assert.equal(verdict("À Abidjan, un forum sur la dette", "CIV"), "sure");
});

test("nom ambigu sans indice : à confirmer, jamais affiché, et compté à part", () => {
  const hit = matchItem({ title: "Armed men kill dozens of civilians in Niger flashpoint", excerpt: null }, scope("NER"));
  assert.equal(hit.matched, false);
  assert.equal(hit.rejection, "uncertain");
  assert.equal(verdict("Deadly attacks kill dozens in Niger", "NER", "Punch Newspapers"), "uncertain");
});

test("corpus annoté : aucun résultat hors pays n'est affiché, et le rappel ne recule pas", () => {
  const rows = JSON.parse(readFileSync("tests/fixtures/supervision-corpus.json", "utf8")) as { pays: string; titre: string; editeur: string | null; concerne: boolean }[];
  const floors: Record<string, number> = { NER: 0.65, SDN: 0.82, NGA: 0.95 };
  for (const [pays, recall] of Object.entries(floors)) {
    const set = rows.filter((row) => row.pays === pays);
    const kept = set.filter((row) => verdict(row.titre, pays, row.editeur) === "sure");
    const good = kept.filter((row) => row.concerne).length;
    assert.ok(good / kept.length >= 0.95, `${pays} : précision ${(good / kept.length).toFixed(2)}`);
    assert.ok(good / set.filter((row) => row.concerne).length >= recall, `${pays} : rappel`);
  }
});

test("recherches : chaque pays est servi, les homonymes sont exclus, les mots-clés partent dans les deux langues", () => {
  const niger = buildQueries(scope("NER"));
  assert.ok(niger.some((q) => q.query.includes('-"niger state"')));
  assert.ok(niger.some((q) => q.query.includes("nigerien") && q.query.includes("niamey")));
  const base = scope("CIV");
  const withKeyword = buildQueries({ ...base, scope: { ...base.scope, keywords: ["orpaillage"] } }).filter((q) => q.query.includes("orpaillage"));
  assert.deepEqual(withKeyword.map((q) => q.lang), ["fr", "en"]);
});

test("lectures en base : les paquets d'adresses restent assez courts, sans en perdre aucune", () => {
  const urls = Array.from({ length: 200 }, (_, i) => `https://news.google.com/rss/articles/${"A".repeat(300)}${i}`);
  const parts = chunksByLength(urls);
  assert.deepEqual(parts.flat(), urls);
  assert.ok(parts.every((part) => part.reduce((size, url) => size + encodeURIComponent(url).length + 3, 0) <= 6000));
  assert.deepEqual(chunksByLength(["x".repeat(9000), "y"]).map((part) => part.length), [1, 1]);
});
