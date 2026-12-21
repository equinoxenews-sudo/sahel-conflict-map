// Essai d'UNE synthèse sur une Supervision de la PRÉPRODUCTION, sans rien enregistrer. Appel IA payant (quelques centimes).
// Usage : npx tsx scripts/synthese-essai.ts "<nom de la supervision>"
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { generate } from "../lib/ai";
import { objectivesOf, type ScopeSnapshot } from "../lib/supervision/core/majorChange";
import { objectiveLabels } from "../lib/supervision/core/scope";
import { getScopeSnapshot, getSupervision } from "../lib/supervision/core/store";
import { loadBoardData } from "../lib/supervision/data/board";
import { SYNTHESIS_MODEL, parseSynthesis, selectSources, synthesisPrompt } from "../lib/supervision/synthesis/synthesis";
import { triageConfig } from "../lib/supervision/triage/run";

async function main() {
  const name = process.argv[2];
  if (!name) throw new Error('Usage : tsx scripts/synthese-essai.ts "<nom>"');
  dotenv.config({ path: ".env.local", quiet: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (new URL(url).host.split(".")[0] !== "upoknwoctatqmlonitzx") throw new Error("Ce n'est PAS la préproduction.");
  const config = triageConfig();
  if (!config) throw new Error("Clé Supervision absente de .env.local.");
  const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const { data: row } = await db.from("sv_supervisions").select("id, owner_id").eq("name", name).neq("state", "deleted").limit(1).maybeSingle();
  if (!row) throw new Error(`Supervision « ${name} » introuvable.`);
  const supervision = await getSupervision(row.owner_id, row.id);
  const snapshot: ScopeSnapshot | null = supervision?.currentScopeVersionId ? await getScopeSnapshot(row.owner_id, row.id, supervision.currentScopeVersionId) : null;
  if (!snapshot) throw new Error("Périmètre introuvable.");
  const now = new Date();
  const board = await loadBoardData(snapshot, now, db, row.id);
  const sources = selectSources(board.events, now);
  const prompt = synthesisPrompt({ countries: board.countries.map((c) => c.name).join(", "), objectives: objectiveLabels(objectivesOf(snapshot.scope)), alertBrief: snapshot.scope.alertBrief, today: now.toISOString().slice(0, 10), sources });
  const start = Date.now();
  const response = await generate({ task: "essai", dataClass: "public", apiKey: config.apiKey, model: SYNTHESIS_MODEL, maxOutputTokens: 6000, messages: [{ role: "user", content: prompt }], timeoutMs: 90_000, reasoning: "off" });
  const cost = (response.usage.inputTokens * 0.1 + response.usage.outputTokens * 0.5) / 1_000_000;
  console.log(`${sources.length} sources · ${((Date.now() - start) / 1000).toFixed(1)} s · ${response.usage.inputTokens} jetons lus, ${response.usage.outputTokens} écrits · ${cost.toFixed(4)} $`);
  const synthesis = parseSynthesis(response.text, sources);
  if (!synthesis) return console.log("ILLISIBLE :", response.text.slice(0, 600));
  console.log(`\n# ${synthesis.title}`);
  for (const [label, list] of [["Situation", synthesis.situation], ["Changements", synthesis.changes], ["À surveiller", synthesis.watch]] as const) {
    console.log(`\n## ${label}`);
    for (const p of list) console.log(`${p.text} [${p.sources.join(", ")}]\n`);
  }
  console.log(`Limites : ${synthesis.limits}\n`);
  for (const s of synthesis.sources) console.log(`[${s.n}] ${s.at.slice(0, 10)} ${s.title}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
