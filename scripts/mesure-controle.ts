// Mesure de la Supervision sur le corpus de contrôle annoté (par un humain ou par un autre modèle : le dire dans le compte rendu).
//   npx tsx scripts/mesure-controle.ts <reponses.json>            → règles seules, gratuit
//   npx tsx scripts/mesure-controle.ts <reponses.json> --go 1     → + tri IA sélectif et exhaustif, plafond en dollars
// Aucune base. L'échantillon est stratifié (deux tiers de titres affichés) : le rappel vaut POUR CET ÉCHANTILLON.

import { readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { generate } from "../lib/ai";
import { citesCountry } from "../lib/supervision/collect/countries";
import { countryNames } from "../lib/supervision/collect/queries";
import { TRIAGE_BATCH, TRIAGE_MODEL, parseTriage, triagePrompt, type TriageVerdict } from "../lib/supervision/triage/triage";

config({ path: ".env.local", quiet: true });
const PRICE = { input: 0.1, output: 0.5 };

interface Item { id: string; veille: string; title: string; source: string | null; system: { verdict: string; reason: string; priority: string } }
type Answer = { pays?: string; sujet?: string; important?: string; meme?: string };

const GOALS: Record<string, string> = {
  "Niger, sécurité": "Niger (le pays, pas l'État du Niger au Nigeria)", "Nigeria, sécurité": "Nigeria", "Soudan, humanitaire": "Soudan (pas le Soudan du Sud)", "Côte d'Ivoire, économie": "Côte d'Ivoire",
  "Taïwan, diplomatie": "Taïwan", "Europe, énergie": "France, Allemagne, Italie ou Pologne", "Mali, sécurité": "Mali", "RD Congo, sécurité": "République démocratique du Congo", "Somalie, sécurité": "Somalie",
  "Liban, sécurité": "Liban", "Haïti, sécurité": "Haïti", "Sénégal, politique": "Sénégal", "Guinée, politique": "Guinée (Conakry)", "Mozambique, humanitaire": "Mozambique", "Maroc, diplomatie": "Maroc",
};
const OBJECTIVES: Record<string, string> = { sécurité: "Sécurité et conflits", humanitaire: "Humanitaire et santé", économie: "Économie et sanctions", diplomatie: "Diplomatie et relations internationales", politique: "Politique et gouvernance", énergie: "Énergie (gaz, électricité, nucléaire, pétrole)" };

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} % (${a}/${b})` : "—");

async function main() {
  const corpus = JSON.parse(readFileSync("corpus-controle/corpus-controle.json", "utf8")) as { items: Item[]; pairs: { id: string; veille: string; a: string; b: string; merged: boolean }[] };
  const answers = JSON.parse(readFileSync(process.argv[2], "utf8")) as Record<string, Answer>;
  const items = corpus.items.filter((item) => answers[item.id]);
  const truth = (item: Item) => answers[item.id];
  /** Pertinent / non pertinent / indécis (un « ? » sur le pays ou le sujet). */
  const relevant = (item: Item) => (truth(item).pays === "non" || truth(item).sujet === "non" ? false : truth(item).pays === "oui" && truth(item).sujet === "oui" ? true : null);
  const judged = items.filter((item) => relevant(item) !== null);

  const report = (label: string, kept: (item: Item) => boolean) => {
    const shown = judged.filter(kept);
    console.log(`  ${label.padEnd(26)} précision ${pct(shown.filter((i) => relevant(i)).length, shown.length)} | rappel ${pct(shown.filter((i) => relevant(i)).length, judged.filter((i) => relevant(i)).length)} | graves manqués ${judged.filter((i) => relevant(i) && truth(i).important === "oui" && !kept(i)).length}`);
  };

  console.log(`Titres annotés : ${items.length} ; tranchés : ${judged.length} (pertinents ${judged.filter((i) => relevant(i)).length}) ; à signaler : ${items.filter((i) => truth(i).important === "oui").length}`);
  console.log("\nRègles seules");
  report("affichage", (item) => item.system.verdict === "affiché");
  const shownAll = items.filter((i) => i.system.verdict === "affiché");
  console.log(`  parmi les affichés : bon pays ${pct(shownAll.filter((i) => truth(i).pays === "oui").length, shownAll.filter((i) => truth(i).pays !== "?").length)} ; bon sujet ${pct(shownAll.filter((i) => truth(i).sujet === "oui").length, shownAll.filter((i) => truth(i).sujet !== "?").length)}`);

  const important = items.filter((i) => truth(i).important === "oui" && relevant(i));
  const alerted = shownAll.filter((i) => i.system.priority !== "information");
  console.log("\nPriorité");
  console.log(`  alertes justes ${pct(alerted.filter((i) => truth(i).important === "oui").length, alerted.filter((i) => truth(i).important !== "?").length)} ; faits à signaler effectivement en alerte ${pct(important.filter((i) => alerted.includes(i)).length, important.length)}`);

  const pairs = corpus.pairs.filter((pair) => answers[pair.id]?.meme && answers[pair.id].meme !== "?");
  const merged = pairs.filter((pair) => pair.merged);
  const same = pairs.filter((pair) => answers[pair.id].meme === "oui");
  console.log("\nRegroupement");
  console.log(`  paires tranchées ${pairs.length} ; fusions justes ${pct(merged.filter((p) => answers[p.id].meme === "oui").length, merged.length)} ; mêmes événements réunis ${pct(same.filter((p) => p.merged).length, same.length)}`);
  for (const pair of merged.filter((p) => answers[p.id].meme === "non")) console.log(`  fusion abusive [${pair.veille}]\n     ${pair.a}\n     ${pair.b}`);

  const goIndex = process.argv.indexOf("--go");
  if (goIndex < 0) return;
  const cap = Number(process.argv[goIndex + 1]);
  const apiKey = process.env.ANTHROPIC_API_KEY_SUPERVISION;
  if (!(cap > 0 && cap <= 10) || !apiKey) return console.error("Plafond (entre 0 et 10 $) et clé obligatoires.");

  let spent = 0;
  let selectiveSpent = 0;
  const verdicts = new Map<string, TriageVerdict>();
  const triage = async (set: Item[]) => {
    let cost = 0;
    for (const veille of [...new Set(set.map((i) => i.veille))]) {
      const mine = set.filter((i) => i.veille === veille);
      for (let start = 0; start < mine.length; start += TRIAGE_BATCH) {
        if (spent + 0.002 > cap) throw new Error("Plafond atteint.");
        const batch = mine.slice(start, start + TRIAGE_BATCH);
        const { text, usage } = await generate({ task: "essai", dataClass: "public", apiKey, model: TRIAGE_MODEL, maxOutputTokens: 3000, reasoning: "off", messages: [{ role: "user", content: triagePrompt({ country: GOALS[veille], objective: OBJECTIVES[veille.split(", ")[1]], titles: batch.map((i) => i.title) }) }] });
        const one = (usage.inputTokens * PRICE.input + usage.outputTokens * PRICE.output) / 1_000_000;
        spent += one;
        cost += one;
        for (const verdict of parseTriage(text, batch.length)) verdicts.set(batch[verdict.index].id, verdict);
      }
    }
    return cost;
  };

  const uncertain = items.filter((i) => i.system.verdict === "à confirmer");
  selectiveSpent = uncertain.length ? await triage(uncertain) : 0;
  const selective = new Set(uncertain.filter((i) => verdicts.get(i.id)?.country === "oui" && verdicts.get(i.id)?.topic === "oui").map((i) => i.id));
  verdicts.clear();
  const exhaustiveSpent = await triage(items);
  const ai = (item: Item) => verdicts.get(item.id);

  console.log("\nTri IA");
  report("sélectif (doutes seuls)", (item) => item.system.verdict === "affiché" || selective.has(item.id));
  report("exhaustif (IA décide)", (item) => ai(item)?.country === "oui" && ai(item)?.topic === "oui");
  report("règles puis veto IA", (item) => item.system.verdict === "affiché" && ai(item)?.country !== "non" && ai(item)?.topic !== "non");
  report("règles ou IA", (item) => item.system.verdict === "affiché" || (ai(item)?.country === "oui" && ai(item)?.topic === "oui"));
  console.log(`  titres soumis : sélectif ${uncertain.length}, exhaustif ${items.length} ; sans verdict ${items.filter((i) => !ai(i)).length}`);
  console.log(`  coût : sélectif ${selectiveSpent.toFixed(4)} $, exhaustif ${exhaustiveSpent.toFixed(4)} $`);
  const flagged = items.filter((i) => ai(i)?.important && ai(i)?.country === "oui" && ai(i)?.topic === "oui");
  console.log("\nPriorité jugée par l'IA");
  console.log(`  alertes justes ${pct(flagged.filter((i) => truth(i).important === "oui").length, flagged.filter((i) => truth(i).important !== "?").length)} ; faits à signaler effectivement en alerte ${pct(important.filter((i) => flagged.includes(i)).length, important.length)}`);
  const either = items.filter((i) => flagged.includes(i) || alerted.includes(i));
  console.log(`  avec la règle du bilan en plus : alertes justes ${pct(either.filter((i) => truth(i).important === "oui").length, either.filter((i) => truth(i).important !== "?").length)} ; faits couverts ${pct(important.filter((i) => either.includes(i)).length, important.length)}`);
  writeFileSync("corpus-controle/mesure-ia.json", JSON.stringify(Object.fromEntries(verdicts), null, 1));
}

/** Utilisé pour vérifier que le verdict « pays » du corpus vient bien des règles actuelles. */
export const ruleCountry = (title: string, iso3: string, source: string | null) => citesCountry(title, iso3, countryNames(iso3)?.names ?? [], source).verdict;

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
