// Évaluation d'une route IA sur le jeu de référence (consigne « fournisseur interchangeable », §9).
//   npm run ai:eval -- --task tri --route mistral:mistral-small-2603 --reference "C:\chemin\reference-eval.json"
//        → à blanc : nombre d'appels et coût estimé, AUCUN appel (aucune clé nécessaire)
//   npm run ai:eval -- --task tri --route mistral:mistral-small-2603 --reference "..." --go 0.5
//        → appels réels, arrêt automatique au plafond donné en dollars (5 au maximum)
// Tâches : tri (indicateurs et verdict sur le seuil de mise en production), doublons (précision et rappel),
//          review (export de notes d'analyse pour relecture humaine à l'aveugle : brèves et points de situation ne se jugent pas automatiquement).
// Options : --variant court|complet (tri, « court » par défaut = titre + extrait RSS, comme la production), --limit N, --parallel N (4),
//           --out DOSSIER (par défaut « resultats-eval » à côté du fichier de référence), --route répétable pour review.
// Le jeu de référence (textes d'articles et étiquettes) reste HORS du dépôt : son chemin est passé en argument, jamais commité.
// Clés lues dans .env.local ou l'environnement (ANTHROPIC_API_KEY_SUPERVISION ou ANTHROPIC_API_KEY, OPENAI_API_KEY, MISTRAL_API_KEY,
// AI_COMPATIBLE_BASE_URL) ; elles ne sont jamais affichées.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import { estimateCostUsd, pricingFromEnv } from "../lib/aiBudget";
import { generate, parseModelSpec, type GenerateResult, type Provider } from "../lib/ai";
import {
  checkNote, doublonsPrompt, EVENEMENTS_NOTES, notePrompt, parseReference, reviewHtml, scoreDoublons, scoreTri, shuffled, triPrompt, triVerdict,
  type RefArticle, type ReviewEntry, type TriItem, type Variant,
} from "../lib/ai/evalMetrics";

config({ path: ".env.local", quiet: true });

const MAX_CAP_USD = 5;
const TRI_MAX_TOKENS = 400;
const DOUBLONS_MAX_TOKENS = 1500;
const NOTE_MAX_TOKENS = 2000;

function args(argv: string[]) {
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const name = argv[i].slice(2);
    const value = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
    flags.set(name, [...(flags.get(name) ?? []), value]);
  }
  return {
    one: (name: string) => flags.get(name)?.[0],
    all: (name: string) => flags.get(name) ?? [],
  };
}

function credentialsFor(provider: Provider): { apiKey: string; baseUrl?: string } | null {
  const env = process.env;
  switch (provider) {
    case "anthropic": {
      const key = env.ANTHROPIC_API_KEY_SUPERVISION || env.ANTHROPIC_API_KEY;
      return key ? { apiKey: key } : null;
    }
    case "openai":
      return env.OPENAI_API_KEY ? { apiKey: env.OPENAI_API_KEY } : null;
    case "mistral":
      return env.MISTRAL_API_KEY ? { apiKey: env.MISTRAL_API_KEY } : null;
    case "openai-compatible":
      return env.AI_COMPATIBLE_BASE_URL ? { apiKey: env.AI_COMPATIBLE_API_KEY ?? "", baseUrl: env.AI_COMPATIBLE_BASE_URL } : null;
  }
}

interface CallResult {
  result: GenerateResult | null;
  error: string | null;
}

/** Pilote des appels : plafond de dépense, arrêt après des échecs de suite (clé ou modèle faux), parallélisme limité. */
class Runner {
  spent = 0;
  stopped: string | null = null;
  private consecutiveFailures = 0;
  constructor(private readonly route: string, private readonly cap: number, private readonly parallel: number) {}

  private async one(prompt: string, maxTokens: number, json: boolean): Promise<CallResult> {
    if (this.stopped) return { result: null, error: this.stopped };
    const ref = parseModelSpec(this.route);
    const credentials = credentialsFor(ref.provider);
    if (!credentials) {
      this.stopped = `clé ou adresse absente pour ${ref.provider}`;
      return { result: null, error: this.stopped };
    }
    try {
      const result = await generate({
        task: "essai", dataClass: "public", model: this.route, maxOutputTokens: maxTokens, reasoning: "off",
        ...(json ? { output: { kind: "json" as const } } : {}), messages: [{ role: "user", content: prompt }], ...credentials,
      });
      this.spent += result.costUsd;
      this.consecutiveFailures = 0;
      if (this.spent >= this.cap) this.stopped = `plafond de ${this.cap} $ atteint`;
      return { result, error: null };
    } catch (error) {
      this.consecutiveFailures += 1;
      if (this.consecutiveFailures >= 5) this.stopped = "5 échecs de suite : clé, modèle ou compte à vérifier";
      return { result: null, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async map<T, R>(items: readonly T[], work: (item: T, call: Runner["one"]) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const call = this.one.bind(this);
    await Promise.all(
      Array.from({ length: Math.min(this.parallel, items.length) }, async () => {
        while (next < items.length) {
          const index = next++;
          results[index] = await work(items[index], call);
        }
      }),
    );
    return results;
  }
}

function estimate(route: string, prompts: readonly string[], outputTokensPerCall: number): number {
  const model = parseModelSpec(route).model;
  const usage = {
    inputTokens: prompts.reduce((sum, prompt) => sum + Math.ceil(prompt.length / 3.5), 0),
    outputTokens: prompts.length * outputTokensPerCall,
    webSearches: 0,
  };
  return estimateCostUsd(usage, pricingFromEnv(process.env, model));
}

const safeName = (value: string) => value.replace(/[^a-zA-Z0-9.-]+/g, "_");
const pct = (count: number, total: number) => (total ? `${((100 * count) / total).toFixed(0)} %` : "—");

async function main() {
  const a = args(process.argv.slice(2));
  const task = a.one("task") ?? "tri";
  const referencePath = a.one("reference");
  if (!referencePath) return console.error("Chemin du jeu de référence manquant : --reference \"C:\\...\\reference-eval.json\" (fichier hors du dépôt).");
  const routes = a.all("route");
  if (routes.length === 0) return console.error("Route manquante : --route fournisseur:modèle (exemple : mistral:mistral-small-2603).");
  if (task !== "review" && routes.length > 1) return console.error("Une seule --route pour cette tâche ; plusieurs routes servent à la tâche review.");
  const variant: Variant = a.one("variant") === "complet" ? "complet" : "court";
  const parallel = Math.max(1, Math.min(8, Number(a.one("parallel")) || 4));
  const outDir = a.one("out") ?? path.join(path.dirname(referencePath), "resultats-eval");

  const all = parseReference(JSON.parse(readFileSync(referencePath, "utf8")));
  const limit = Number(a.one("limit")) > 0 ? Number(a.one("limit")) : all.length;
  const articles: RefArticle[] = all.slice(0, limit);

  const goValue = a.one("go");
  const cap = goValue === undefined ? 0 : Number(goValue);
  if (goValue !== undefined && !(cap > 0 && cap <= MAX_CAP_USD)) return console.error(`Plafond obligatoire après --go, entre 0 et ${MAX_CAP_USD} $.`);

  // Prompts et estimation (à blanc).
  let plan: { label: string; prompts: string[]; outputTokens: number }[];
  if (task === "tri") plan = [{ label: `tri ${variant}`, prompts: articles.map((article) => triPrompt(article, variant)), outputTokens: 80 }];
  else if (task === "doublons") plan = [{ label: "doublons", prompts: [doublonsPrompt(articles)], outputTokens: 300 }];
  else if (task === "review") {
    const events = Object.entries(EVENEMENTS_NOTES).map(([name, numbers]) => ({ name, sources: numbers.map((n) => all.find((article) => article.n === n)).filter((article): article is RefArticle => !!article) }));
    plan = [{ label: "notes", prompts: events.flatMap((event) => routes.map(() => notePrompt(event.sources))), outputTokens: 500 }];
  } else return console.error(`Tâche inconnue : ${task} (tri, doublons ou review).`);

  const calls = plan.reduce((sum, step) => sum + step.prompts.length, 0);
  const estimated = routes.reduce((sum, route) => sum + plan.reduce((inner, step) => inner + estimate(route, task === "review" ? step.prompts.slice(0, step.prompts.length / routes.length) : step.prompts, step.outputTokens), 0), 0);
  console.log(`Tâche ${task} — route(s) ${routes.join(", ")} — ${articles.length} articles — ${task === "review" ? calls : calls * 1} appels — coût estimé ${estimated.toFixed(4)} $.`);
  if (cap === 0) return console.log("Essai à blanc : aucun appel. Ajoute « --go 0.5 » pour lancer avec un plafond de 0,5 $.");

  mkdirSync(outDir, { recursive: true });

  if (task === "tri") {
    const route = routes[0];
    const runner = new Runner(route, cap, parallel);
    const items = await runner.map<RefArticle, TriItem>(articles, async (article, call) => {
      const { result, error } = await call(triPrompt(article, variant), TRI_MAX_TOKENS, true);
      return { article, text: result?.text ?? null, costUsd: result?.costUsd ?? 0, latencyMs: result?.latencyMs ?? 0, finishReason: result?.finishReason, ...(error ? { error } : {}) } as TriItem;
    });
    const score = scoreTri(items);
    const verdict = triVerdict(score);
    console.log(`\n${route} (${variant}) — ${score.articles} articles`);
    console.log(`  JSON valide ${pct(score.jsonValid, score.articles)} · gravité exacte ${pct(score.graviteExacte, score.articles)} · à un cran près ${pct(score.graviteA1Pres, score.articles)}`);
    console.log(`  trop haut ${score.tropHaut} · trop bas ${score.tropBas} · zones justes ${pct(score.zoneOk, score.articles)} · Chine ${pct(score.chineOk, score.articles)}`);
    console.log(`  coût ${score.coutUsd.toFixed(4)} $ · latence médiane ${score.latenceMedianeMs ?? "—"} ms · réponses coupées ${score.coupees}`);
    for (const criterion of verdict.criteria) console.log(`  ${criterion.ok ? "OK    " : "ÉCHEC "} ${criterion.name} : ${criterion.value} (seuil ${criterion.threshold})`);
    console.log(verdict.ok ? "\nVERDICT : seuil atteint pour le tri." : "\nVERDICT : seuil NON atteint, ne pas passer cette route en production sur le tri.");
    if (runner.stopped) console.log(`Arrêt anticipé : ${runner.stopped}.`);
    const file = path.join(outDir, `eval-tri-${safeName(route)}-${variant}.json`);
    writeFileSync(file, JSON.stringify({ route, variant, score, verdict, items: items.map((item) => ({ n: item.article.n, text: item.text, finishReason: item.finishReason })) }, null, 2));
    console.log(`Détail : ${file}`);
    return;
  }

  if (task === "doublons") {
    const route = routes[0];
    const runner = new Runner(route, cap, parallel);
    const { result, error } = await runner.map([articles], async (list, call) => call(doublonsPrompt(list), DOUBLONS_MAX_TOKENS, true)).then((r) => r[0]);
    const score = scoreDoublons(result?.text ?? null, articles);
    console.log(`\n${route} — paires trouvées ${score.paires}, justes ${score.justes}, précision ${score.precision.toFixed(2)}, rappel ${score.rappel.toFixed(2)}${error ? ` (erreur : ${error})` : ""}`);
    const file = path.join(outDir, `eval-doublons-${safeName(route)}.json`);
    writeFileSync(file, JSON.stringify({ route, score, reponse: result?.text ?? null }, null, 2));
    console.log(`Détail : ${file}`);
    return;
  }

  // review : les notes de chaque route pour chaque événement, sous des lettres mélangées.
  const events = Object.entries(EVENEMENTS_NOTES).map(([name, numbers]) => ({ name, sources: numbers.map((n) => all.find((article) => article.n === n)).filter((article): article is RefArticle => !!article) }));
  const entries: ReviewEntry[] = [];
  const key: Record<string, string> = {};
  const checks: Record<string, unknown> = {};
  let spent = 0;
  const letters = "ABCDEFGH";
  for (const [eventIndex, event] of events.entries()) {
    if (event.sources.length === 0) continue;
    const order = shuffled(routes, 42 + eventIndex);
    for (const [index, route] of order.entries()) {
      const runner = new Runner(route, Math.max(cap - spent, 0.0001), 1);
      const { result, error } = (await runner.map([event], async (item, call) => call(notePrompt(item.sources), NOTE_MAX_TOKENS, false)))[0];
      spent += runner.spent;
      const letter = letters[index];
      const text = result?.text ?? `(aucune réponse : ${error})`;
      entries.push({ evenement: event.name, lettre: letter, texte: text });
      key[`${event.name}|${letter}`] = route;
      checks[`${event.name}|${letter}`] = { route, ...checkNote(text, event.sources), finishReason: result?.finishReason };
    }
  }
  writeFileSync(path.join(outDir, "revue_aveugle.html"), reviewHtml(entries));
  writeFileSync(path.join(outDir, "revue_aveugle.csv"), `\uFEFFevenement,lettre,note\r\n${entries.map((entry) => `"${entry.evenement}",${entry.lettre},`).join("\r\n")}\r\n`);
  writeFileSync(path.join(outDir, "correspondance_lettres_modeles.json"), JSON.stringify({ correspondance: key, controles_automatiques: checks }, null, 2));
  console.log(`\nRelecture à l'aveugle prête dans ${outDir} : revue_aveugle.html à lire, notes à saisir dans revue_aveugle.csv.`);
  console.log("Ne pas ouvrir correspondance_lettres_modeles.json avant d'avoir noté. Dépense estimée : " + spent.toFixed(4) + " $.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
