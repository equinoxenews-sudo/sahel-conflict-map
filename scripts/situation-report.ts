// Agent « point de situation » : prépare, pour chaque zone, le brouillon du
// rapport de la semaine écoulée (lundi matin : depuis le précédent point, soit
// du lundi au dimanche) à partir des synthèses Équinoxe.
// Le brouillon n'est PAS publié : il est relu et validé depuis /admin/situation.
// Lancé par .github/workflows/situation-report.yml. Usage local :
//   npx tsx scripts/situation-report.ts [--force] [--zone=afrique]
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

// Un secret collé avec un espace, un retour à la ligne ou des guillemets
// ferait échouer chaque requête : on nettoie les valeurs avant usage.
for (const name of ["ANTHROPIC_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_URL"]) {
  const value = process.env[name];
  if (value) process.env[name] = value.trim().replace(/^["']|["']$/g, "");
}
if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
}

import { checkBudget, recordUsage } from "../lib/aiUsage";
import { getSupabaseAdmin } from "../lib/supabaseAdmin";
import {
  buildSituationPrompt,
  parseSituationReport,
  psitLabel,
  SituationParseError,
  type SituationInputBrief,
} from "../lib/situationReport";
import { isSportsTitle } from "../lib/sportsFilter";
import { callSynthesisModel } from "../lib/zoneSynthesis";
import { SYNTHESIS_ALLOWED_DOMAINS } from "../lib/synthesisSources";

// Modèle des points de situation, distinct de la synthèse quotidienne : Opus par défaut
// (décision de Nicolas, 17/10/2026). Modifiable sans redéploiement : variable PSIT_MODEL.
const PSIT_MODEL = process.env.PSIT_MODEL?.trim() || "claude-opus-5-5";
// Limite de sortie propre aux points de situation : Opus écrit plus long que Haiku, et une réponse
// coupée donne un JSON invalide (le 19/10/2026, trois zones ont échoué à 4 000 jetons).
const PSIT_MAX_TOKENS = 8000;
// Seconde tentative après une réponse inexploitable : on demande plus court et un JSON strict.
const CONCISE_RETRY = `

IMPORTANT : ta réponse précédente était coupée ou n'était pas un JSON valide. Recommence en étant plus concis : 8 événements au maximum, text de 25 mots maximum, conclusion de 50 mots maximum par paragraphe. JSON strictement valide : échappe les guillemets doubles à l'intérieur des textes (ou utilise des guillemets français « »), aucune virgule finale.`;
import { ZONES, getZone } from "../lib/zones";

const DEFAULT_WINDOW_DAYS = 7;
const MAX_WINDOW_DAYS = 9;
const MIN_BRIEFS = 2;
const MAX_BRIEFS = 40;
// Deux lancements rapprochés (relance manuelle, cron en retard puis rattrapé)
// ne doivent pas produire deux brouillons pour la même période.
const DUPLICATE_GUARD_HOURS = 12;

const args = process.argv.slice(2);
const force = args.includes("--force") || process.env.FORCE === "true";
const onlyZone = args.find((a) => a.startsWith("--zone="))?.slice("--zone=".length);

const IMPORTANCE_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

async function draftZone(zoneSlug: string, apiKey: string): Promise<"créé" | "ignoré"> {
  const supabase = getSupabaseAdmin();
  const zoneName = getZone(zoneSlug)?.name ?? zoneSlug;
  const now = new Date();

  const { data: lastRows, error: lastError } = await supabase
    .from("situation_reports")
    .select("period_end, created_at")
    .eq("zone_slug", zoneSlug)
    .order("period_end", { ascending: false })
    .limit(1);
  if (lastError) throw new Error(`Lecture des rapports impossible : ${lastError.message}`);
  const last = lastRows?.[0] as { period_end: string; created_at: string } | undefined;

  if (!force && last && now.getTime() - new Date(last.created_at).getTime() < DUPLICATE_GUARD_HOURS * 3600_000) {
    console.log(`  ${zoneName} : un rapport a déjà été préparé il y a moins de ${DUPLICATE_GUARD_HOURS} h, ignoré.`);
    return "ignoré";
  }

  // La période commence où la précédente s'est arrêtée (aucun trou, aucun
  // chevauchement même si le cron GitHub a pris du retard), bornée à 8 jours.
  const earliest = new Date(now.getTime() - MAX_WINDOW_DAYS * 86400_000);
  const fallbackStart = new Date(now.getTime() - DEFAULT_WINDOW_DAYS * 86400_000);
  const periodStart = last ? new Date(Math.max(new Date(last.period_end).getTime(), earliest.getTime())) : fallbackStart;

  const columns = "id, title, summary, sections, primary_theme, category, importance, veracity, source_domains, published_at, image_url";
  const load = (cols: string) =>
    supabase
      .from("zone_briefs")
      .select(cols)
      .eq("zone_slug", zoneSlug)
      .gte("updated_at", periodStart.toISOString())
      .order("updated_at", { ascending: false })
      .limit(MAX_BRIEFS);
  // Indice de confiance des analystes si la migration V2 est passée, sinon sans.
  let { data, error } = await load(`${columns}, confidence, confidence_label, claimed_by`);
  if (error) ({ data, error } = await load(columns));
  if (error) throw new Error(`Lecture des synthèses impossible : ${error.message}`);

  // Les synthèses de sport ne sont jamais proposées au modèle.
  const briefs = ((data ?? []) as unknown as SituationInputBrief[]).filter((b) => !isSportsTitle(b.title));
  if (briefs.length < MIN_BRIEFS) {
    console.log(`  ${zoneName} : ${briefs.length} synthèse(s) sur la période, pas assez pour un rapport.`);
    return "ignoré";
  }

  const prompt = buildSituationPrompt(zoneName, briefs, periodStart, now);
  let content;
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await callSynthesisModel(
        apiKey,
        attempt === 1 ? prompt : prompt + CONCISE_RETRY,
        false,
        SYNTHESIS_ALLOWED_DOMAINS,
        0,
        PSIT_MODEL,
        PSIT_MAX_TOKENS,
        "psit"
      );
      try {
        content = parseSituationReport(result.text, briefs, zoneSlug);
      } catch (parseError) {
        // De quoi comprendre l'échec dans le journal : réponse coupée (limite de jetons) ou mal formée.
        const detail = `arrêt : ${result.stopReason ?? "inconnu"}, ${result.usage.outputTokens} jetons produits sur ${PSIT_MAX_TOKENS} autorisés`;
        console.warn(`  ${zoneName} : réponse inexploitable (${detail}). Fin de la réponse : …${result.text.slice(-200).replace(/\s+/g, " ")}`);
        await recordUsage({ job: "situation-report", zoneSlug, model: PSIT_MODEL, usage: result.usage, ok: false, note: `réponse inexploitable (${detail})` });
        throw parseError;
      }
      await recordUsage({ job: "situation-report", zoneSlug, model: PSIT_MODEL, usage: result.usage, note: `${briefs.length} synthèses lues` });
      break;
    } catch (err) {
      // Réponse mal formée : le modèle n'est pas déterministe, un second essai suffit souvent.
      if (!(err instanceof SituationParseError) || attempt >= 2) throw err;
      console.warn(`  ${zoneName} : réponse inexploitable (${err.message}), nouvel essai.`);
    }
  }

  // Image « majeure » : celle de la synthèse la plus importante parmi celles
  // retenues, de préférence une vraie photo plutôt que l'illustration de zone.
  const byId = new Map(briefs.map((b) => [b.id, b]));
  const usedIds = [...new Set(content.items.flatMap((i) => (i.brief_id !== null ? [i.brief_id] : [])))];
  const candidates = usedIds
    .map((id) => byId.get(id))
    .filter((b): b is SituationInputBrief => !!b?.image_url)
    .sort((a, b) => {
      const generic = Number(a.image_url?.startsWith("/equinoxe/hero-")) - Number(b.image_url?.startsWith("/equinoxe/hero-"));
      return generic || (IMPORTANCE_RANK[a.importance ?? "medium"] ?? 1) - (IMPORTANCE_RANK[b.importance ?? "medium"] ?? 1);
    });

  const { error: insertError } = await supabase.from("situation_reports").insert({
    zone_slug: zoneSlug,
    status: "draft",
    period_start: periodStart.toISOString(),
    period_end: now.toISOString(),
    title: content.title,
    items: content.items,
    conclusion: content.conclusion,
    image_url: candidates[0]?.image_url ?? null,
    brief_ids: usedIds,
    model: PSIT_MODEL,
  });
  if (insertError) throw new Error(`Enregistrement impossible : ${insertError.message}`);

  console.log(
    `  ${zoneName} : brouillon ${psitLabel(now).short} créé (${briefs.length} synthèses lues, ${content.items.length} événements).`
  );
  return "créé";
}

// Dans GitHub Actions, une annotation d'erreur est lisible sur la page de
// l'exécution (et via l'API) sans ouvrir les journaux.
function reportFailure(label: string, message: string) {
  console.error(`  ${label} : ÉCHEC — ${message}`);
  if (process.env.GITHUB_ACTIONS) {
    const safe = message.slice(0, 400).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
    console.log(`::error title=Point de situation ${label}::${safe}`);
  }
}

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY absent.");

  const zoneSlugs = ZONES.filter((z) => z.active && z.countries.length > 0 && z.slug !== "tracking").map((z) => z.slug);
  const targets = onlyZone ? zoneSlugs.filter((s) => s === onlyZone) : zoneSlugs;
  if (targets.length === 0) throw new Error(`Zone inconnue : ${onlyZone}`);

  const budget = await checkBudget("situation-report", { force });
  if (budget.mode !== "normal" || !budget.allowed) {
    console.log(budget.message);
    if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Budget IA::${budget.message}`);
  } else console.log(budget.message);
  if (!budget.allowed) return;

  console.log(`Points de situation, brouillons (modèle ${PSIT_MODEL}${force ? ", forcé" : ""}) :`);
  let failed = 0;
  for (const zoneSlug of targets) {
    try {
      await draftZone(zoneSlug, apiKey);
    } catch (err) {
      failed++;
      reportFailure(zoneSlug, err instanceof Error ? err.message : String(err));
    }
  }
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
