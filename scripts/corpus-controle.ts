// Corpus de CONTRÔLE de la Supervision : titres neufs, jamais utilisés pour régler les règles, et page d'annotation à l'aveugle.
//   npx tsx scripts/corpus-controle.ts <dossier de sortie> [fichiers de titres déjà vus…]
// Aucune base, aucune IA. La page d'annotation ne contient AUCUN verdict du système.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchFeed } from "../lib/rss";
import { matchItem } from "../lib/supervision/collect/match";
import { normalizeFeedItem } from "../lib/supervision/collect/normalize";
import { buildQueries } from "../lib/supervision/collect/queries";
import { initialScope, type ObjectiveKey } from "../lib/supervision/core/scope";
import type { BoardEvent } from "../lib/supervision/dashboard/fixtures";
import { severityOfTitle } from "../lib/supervision/data/severity";
import { groupStories, similarity, titleTokens } from "../lib/supervision/data/stories";

const VEILLES: { name: string; countries: string[]; objective: ObjectiveKey; keywords?: string[]; goal: string }[] = [
  { name: "Niger, sécurité", countries: ["NER"], objective: "securite", goal: "Sécurité et conflits au Niger (le pays)" },
  { name: "Nigeria, sécurité", countries: ["NGA"], objective: "securite", goal: "Sécurité et conflits au Nigeria" },
  { name: "Soudan, humanitaire", countries: ["SDN"], objective: "humanitaire", goal: "Humanitaire et santé au Soudan (pas le Soudan du Sud)" },
  { name: "Côte d'Ivoire, économie", countries: ["CIV"], objective: "economie", goal: "Économie en Côte d'Ivoire" },
  { name: "Taïwan, diplomatie", countries: ["TWN"], objective: "diplomatie", goal: "Diplomatie et géopolitique autour de Taïwan" },
  { name: "Europe, énergie", countries: ["FRA", "DEU", "ITA", "POL"], objective: "economie", keywords: ["gaz", "gas", "électricité", "electricity", "nucléaire", "nuclear", "pétrole", "oil", "énergie", "energy"], goal: "Énergie en France, Allemagne, Italie ou Pologne" },
  { name: "Mali, sécurité", countries: ["MLI"], objective: "securite", goal: "Sécurité et conflits au Mali" },
  // Pays jamais utilisés pour régler les règles.
  { name: "RD Congo, sécurité", countries: ["COD"], objective: "securite", goal: "Sécurité et conflits en RD Congo" },
  { name: "Somalie, sécurité", countries: ["SOM"], objective: "securite", goal: "Sécurité et conflits en Somalie" },
  { name: "Liban, sécurité", countries: ["LBN"], objective: "securite", goal: "Sécurité et conflits au Liban" },
  { name: "Haïti, sécurité", countries: ["HTI"], objective: "securite", goal: "Sécurité et conflits en Haïti" },
  { name: "Sénégal, politique", countries: ["SEN"], objective: "politique", goal: "Politique et gouvernance au Sénégal" },
  { name: "Guinée, politique", countries: ["GIN"], objective: "politique", goal: "Politique en Guinée (Conakry), pas les autres Guinées" },
  { name: "Mozambique, humanitaire", countries: ["MOZ"], objective: "humanitaire", goal: "Humanitaire et santé au Mozambique" },
  { name: "Maroc, diplomatie", countries: ["MAR"], objective: "diplomatie", goal: "Diplomatie du Maroc" },
];
const PER_VEILLE = 40;
const HUMAN_ITEMS = 150;
const HUMAN_PAIRS = 40;

/** Hasard reproductible. */
let seed = 20261207;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const shuffle = <T,>(values: readonly T[]) => values.map((value) => [random(), value] as const).sort((a, b) => a[0] - b[0]).map(([, value]) => value);

const key = (title: string) => titleTokens(title).sort().join(" ");

interface Item {
  id: string;
  veille: string;
  title: string;
  source: string | null;
  at: string;
  system: { verdict: "affiché" | "à confirmer" | "écarté"; reason: string; priority: string };
}

async function main() {
  const [out, ...seenFiles] = process.argv.slice(2);
  if (!out) throw new Error("Indique le dossier de sortie.");
  mkdirSync(out, { recursive: true });
  const seen = new Set<string>();
  for (const file of seenFiles) {
    const data = JSON.parse(readFileSync(file, "utf8"));
    const rows: { title?: string; titre?: string }[] = Array.isArray(data) ? data : Object.values(data).flatMap((entry: any) => (Array.isArray(entry) ? entry : [...entry.kept, ...entry.rejected]));
    for (const row of rows) seen.add(key(row.title ?? row.titre ?? ""));
  }

  const corpus: Item[] = [];
  const pairs: { veille: string; a: string; b: string; merged: boolean }[] = [];
  for (const veille of VEILLES) {
    const base = initialScope({ name: veille.name, country: veille.countries[0], objective: veille.objective });
    const snapshot = { ...base, scope: { ...base.scope, primaryZone: { kind: "countries" as const, codes: veille.countries }, countries: veille.countries, keywords: veille.keywords ?? [] } };
    const found = new Map<string, Item>();
    for (const query of buildQueries(snapshot)) {
      for (const raw of await fetchFeed(query.url)) {
        const normalized = normalizeFeedItem(raw, { kind: "gnews", now: new Date(), maxAgeDays: 30 });
        if (!normalized.ok) continue;
        const { title, source_name, published_at } = normalized.row;
        const id = key(title);
        if (!id || seen.has(id) || found.has(id)) continue;
        const verdict = matchItem({ title, excerpt: normalized.row.excerpt, source: source_name }, snapshot);
        found.set(id, { id: "", veille: veille.name, title, source: source_name, at: published_at, system: { verdict: verdict.matched ? "affiché" : verdict.rejection === "uncertain" ? "à confirmer" : "écarté", reason: verdict.reason, priority: severityOfTitle(title).priority } });
      }
    }
    const all = [...found.values()];
    // Échantillon : deux tiers d'affichés (précision), le reste parmi les écartés et les doutes (rappel).
    const shown = shuffle(all.filter((item) => item.system.verdict === "affiché"));
    const others = shuffle(all.filter((item) => item.system.verdict !== "affiché"));
    const picked = [...shown.slice(0, Math.round((PER_VEILLE * 2) / 3))];
    picked.push(...others.slice(0, PER_VEILLE - picked.length));
    picked.forEach((item, i) => (item.id = `${veille.countries[0]}-${corpus.length + i}`));
    corpus.push(...picked);

    // Paires pour juger le regroupement : réunies par le système, ou proches mais laissées séparées.
    const events: BoardEvent[] = shown.map((item, i) => ({ id: `p-${i}`, kind: "publication", title: item.title, at: item.at, place: "", theme: "securite", priority: severityOfTitle(item.title).priority, verification: "signalement", publications: 1, domains: [] }));
    const grouped = groupStories(events).events;
    const storyOf = new Map<string, string>();
    for (const event of grouped) for (const member of [event.id, ...(event.story?.members.map((m) => m.id) ?? [])]) storyOf.set(member, event.id);
    const merged: [number, number][] = [];
    const apart: [number, number][] = [];
    for (let i = 0; i < events.length; i++) {
      for (let j = i + 1; j < events.length; j++) {
        if (Math.abs(Date.parse(events[i].at) - Date.parse(events[j].at)) > 72 * 3_600_000) continue;
        const same = storyOf.get(events[i].id) === storyOf.get(events[j].id);
        const close = similarity(titleTokens(events[i].title), titleTokens(events[j].title)).shared >= 2;
        if (same) merged.push([i, j]);
        else if (close) apart.push([i, j]);
      }
    }
    for (const [list, isMerged] of [[merged, true], [apart, false]] as const) for (const [i, j] of shuffle(list).slice(0, 8)) pairs.push({ veille: veille.name, a: events[i].title, b: events[j].title, merged: isMerged });
    console.log(`${veille.name} : ${all.length} titres neufs, ${picked.length} dans le corpus (${shown.length} affichables), paires réunies ${merged.length}, séparées proches ${apart.length}`);
  }

  const goals = Object.fromEntries(VEILLES.map((v) => [v.name, v.goal]));
  const human = shuffle(corpus).slice(0, HUMAN_ITEMS).map((item) => ({ id: item.id, veille: item.veille, goal: goals[item.veille], title: item.title, source: item.source }));
  const mergedPairs = shuffle(pairs.filter((p) => p.merged)).slice(0, HUMAN_PAIRS / 2);
  const apartPairs = shuffle(pairs.filter((p) => !p.merged)).slice(0, HUMAN_PAIRS - mergedPairs.length);
  const humanPairs = shuffle([...mergedPairs, ...apartPairs]).map((pair, i) => ({ ...pair, id: `paire-${i}` }));

  writeFileSync(join(out, "corpus-controle.json"), JSON.stringify({ createdAt: new Date().toISOString(), items: corpus, pairs: humanPairs }, null, 1));
  const page = readFileSync("scripts/lib/annotation.html", "utf8").replace("__DATA__", () => JSON.stringify({ items: human, pairs: humanPairs.map(({ id, veille, a, b }) => ({ id, veille, a, b })) }).replace(/</g, "\\u003c"));
  writeFileSync(join(out, "annotation.html"), page);
  console.log(`Corpus : ${corpus.length} titres. À annoter : ${human.length} titres et ${humanPairs.length} paires.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
