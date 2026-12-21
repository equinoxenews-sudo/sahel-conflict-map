// Essai du tri par IA sur le corpus annoté, HORS du produit : rien n'est écrit en base.
//   npx tsx scripts/triage-essai.ts            → à blanc : coût estimé, aucun appel
//   npx tsx scripts/triage-essai.ts --go 1     → appels réels, arrêt au plafond donné en dollars (10 au maximum)
// Clé lue dans .env.local sous ANTHROPIC_API_KEY_SUPERVISION (distincte de celle du site) ; elle n'est jamais affichée.

import { readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { generate } from "../lib/ai";
import { TRIAGE_BATCH, TRIAGE_MODEL, parseTriage, triagePrompt, type TriageVerdict } from "../lib/supervision/triage/triage";

config({ path: ".env.local", quiet: true });

/** Tarifs officiels de Haiku 5.5, en dollars par million de jetons (relevés le 07/12/2026). */
const PRICE = { input: 0.1, output: 0.5 };
const MAX_CAP = 10;

const SCENARIOS: Record<string, { country: string; objective: string }> = {
  NER: { country: "Niger (la République du Niger ; dans la presse nigériane, « Niger » seul avec des bandits ou des villages désigne souvent l'État du Niger, au Nigeria)", objective: "Sécurité et conflits" },
  NGA: { country: "Nigeria", objective: "Sécurité et conflits" },
  SDN: { country: "Soudan", objective: "Humanitaire et santé" },
};

async function main() {
  const rows = JSON.parse(readFileSync("tests/fixtures/supervision-corpus.json", "utf8")) as { pays: string; titre: string; concerne: boolean }[];
  const batches = Object.keys(SCENARIOS).flatMap((pays) => {
    const set = rows.filter((row) => row.pays === pays);
    return Array.from({ length: Math.ceil(set.length / TRIAGE_BATCH) }, (_, i) => ({ pays, rows: set.slice(i * TRIAGE_BATCH, (i + 1) * TRIAGE_BATCH) }));
  });
  const chars = batches.reduce((sum, batch) => sum + triagePrompt({ ...SCENARIOS[batch.pays], titles: batch.rows.map((row) => row.titre) }).length, 0);
  const estimate = ((chars / 3.5) * PRICE.input + rows.length * 35 * PRICE.output) / 1_000_000;
  console.log(`${rows.length} titres en ${batches.length} paquets, modèle ${TRIAGE_MODEL}. Coût estimé : ${estimate.toFixed(4)} $.`);

  const goIndex = process.argv.indexOf("--go");
  if (goIndex < 0) return console.log("Essai à blanc : aucun appel. Ajoute « --go 1 » pour lancer avec un plafond de 1 $.");
  const cap = Number(process.argv[goIndex + 1]);
  if (!(cap > 0 && cap <= MAX_CAP)) return console.error(`Plafond obligatoire, entre 0 et ${MAX_CAP} $.`);
  const apiKey = process.env.ANTHROPIC_API_KEY_SUPERVISION;
  if (!apiKey) return console.error("Clé absente : ajoute ANTHROPIC_API_KEY_SUPERVISION dans .env.local.");

  let spent = 0;
  const results: { pays: string; titre: string; concerne: boolean; verdict: TriageVerdict | null }[] = [];
  for (const batch of batches) {
    // Arrêt AVANT de dépasser : on garde de quoi payer le paquet le plus cher possible.
    const worstCase = (3000 * PRICE.input + 3000 * PRICE.output) / 1_000_000;
    if (spent + worstCase > cap) {
      console.log("Plafond atteint : arrêt.");
      break;
    }
    const { text, usage } = await generate({ task: "essai", dataClass: "public", apiKey, model: TRIAGE_MODEL, maxOutputTokens: 3000, reasoning: "off", messages: [{ role: "user", content: triagePrompt({ ...SCENARIOS[batch.pays], titles: batch.rows.map((row) => row.titre) }) }] });
    spent += (usage.inputTokens * PRICE.input + usage.outputTokens * PRICE.output) / 1_000_000;
    const verdicts = parseTriage(text, batch.rows.length);
    batch.rows.forEach((row, i) => results.push({ ...row, verdict: verdicts.find((v) => v.index === i) ?? null }));
  }

  for (const pays of Object.keys(SCENARIOS)) {
    const set = results.filter((row) => row.pays === pays && row.verdict);
    const kept = set.filter((row) => row.verdict!.country === "oui");
    const good = kept.filter((row) => row.concerne).length;
    const wanted = set.filter((row) => row.concerne).length;
    const doubt = set.filter((row) => row.verdict!.country === "doute").length;
    console.log(`${pays} : ${set.length} triés ; bon pays ${kept.length}, justes ${good} (précision ${kept.length ? Math.round((100 * good) / kept.length) : 0} %, retrouvés ${wanted ? Math.round((100 * good) / wanted) : 0} %) ; doute ${doubt} ; opinions ${set.filter((row) => row.verdict!.nature === "opinion").length} ; hors sujet ${set.filter((row) => row.verdict!.topic === "non").length}`);
  }
  console.log(`Titres sans verdict : ${results.filter((row) => !row.verdict).length} sur ${rows.length}.`);
  writeFileSync("triage-essai-resultats.json", JSON.stringify(results, null, 1));
  console.log(`Dépense : ${spent.toFixed(4)} $. Détail dans triage-essai-resultats.json.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
