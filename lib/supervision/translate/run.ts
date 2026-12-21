// Traduction des publications d'une Supervision, après la collecte. Comptée sur le quota IA du compte, mais NON essentielle : elle
// s'arrête à 70 % du plafond, le reste est gardé pour le tri et la synthèse. Chaque publication n'est traduite qu'une fois (le
// résultat est rangé sur la publication, partagée entre les comptes). Sans les colonnes SQL, rien ne se passe.

import { run, type TextGenerator } from "../../ai";
import { accountAiProfile } from "../core/aiProfile";
import { monthStartUtc } from "../core/budget";
import { callRpc, type Db } from "../core/store";
import type { TriageConfig } from "../triage/run";
import { TRIAGE_MODEL } from "../triage/triage";
import { parseTranslation, TRANSLATE_BATCH, translationPrompt } from "./translate";

const PRICE = { input: 0.1, output: 0.5 };
const MAX_OUTPUT_TOKENS = 3000;
const CEILING_USD = (4000 * PRICE.input + MAX_OUTPUT_TOKENS * PRICE.output) / 1_000_000;
/** Part du plafond que la traduction ne peut pas entamer. */
export const KEPT_FOR_WATCH_SHARE = 0.3;
export const MAX_TRANSLATIONS_PER_RUN = 60;

export interface TranslateOutcome {
  translated: number;
  costUsd: number;
  stopped: string | null;
  /** Il reste des publications à traduire au-delà de ce que ce passage a pris. */
  more: boolean;
}

interface Pending {
  id: string;
  title: string;
  excerpt: string | null;
  important: boolean;
  publishedAt: string;
}

async function pendingItems(db: Db, supervisionId: string): Promise<Pending[]> {
  const columns = "sv_items(id, title, excerpt, title_fr, published_at)";
  const read = (extra: string) => db.from("sv_matches").select(`${extra}${columns}`).eq("supervision_id", supervisionId).is("hidden_at", null).order("matched_at", { ascending: false }).limit(1000);
  let result = await read("ai_important, ");
  if (result.error && /ai_important/.test(result.error.message)) result = await read("");
  if (result.error) return []; // colonne de traduction absente (script SQL non exécuté) ou lecture impossible
  type Row = { ai_important?: boolean | null; sv_items: { id: string; title: string; excerpt: string | null; title_fr?: string | null; published_at: string | null } | null };
  return ((result.data ?? []) as unknown as Row[])
    .flatMap((row) => (row.sv_items && !row.sv_items.title_fr ? [{ id: row.sv_items.id, title: row.sv_items.title, excerpt: row.sv_items.excerpt, important: row.ai_important === true, publishedAt: row.sv_items.published_at ?? "" }] : []))
    .sort((a, b) => Number(b.important) - Number(a.important) || b.publishedAt.localeCompare(a.publishedAt));
}

export async function translatePublications(
  context: { ownerId: string; supervisionId: string; runId: string },
  config: TriageConfig,
  db: Db,
  options: { call?: TextGenerator; now?: Date; deadline?: number; limit?: number } = {},
): Promise<TranslateOutcome> {
  const call = options.call ?? run;
  const profile = await accountAiProfile(db, context.ownerId);
  const now = options.now ?? new Date();
  const outcome: TranslateOutcome = { translated: 0, costUsd: 0, stopped: null, more: false };
  const all = await pendingItems(db, context.supervisionId);
  const pending = all.slice(0, options.limit ?? MAX_TRANSLATIONS_PER_RUN);
  outcome.more = all.length > pending.length;
  for (let start = 0; start < pending.length; start += TRANSLATE_BATCH) {
    const remaining = options.deadline === undefined ? 20_000 : options.deadline - Date.now();
    if (remaining < 4_000) {
      outcome.stopped = "temps imparti : la suite sera traduite à la prochaine collecte";
      break;
    }
    const batch = pending.slice(start, start + TRANSLATE_BATCH);
    const operationId = `translate:${context.runId}:${start}`;
    try {
      const reservation = await callRpc(db, "sv_reserve_ai_budget", {
        p_owner: context.ownerId, p_op: operationId, p_supervision: context.supervisionId, p_job: "supervision-translation", p_model: TRIAGE_MODEL,
        p_estimate: CEILING_USD, p_cap: config.monthlyCapUsd, p_service_reserve: config.monthlyCapUsd * KEPT_FOR_WATCH_SHARE, p_essential: false,
        p_month_start: monthStartUtc(now).toISOString(), p_now: now.toISOString(),
      });
      if (!reservation.ok) {
        outcome.stopped = "part du quota réservée à la veille atteinte : les articles restent dans leur langue";
        break;
      }
      let usage = { inputTokens: 0, outputTokens: 0 };
      let ok = false;
      try {
        const response = await call({ task: "supervision", dataClass: "client_confidential", profile, apiKey: config.apiKey, model: TRIAGE_MODEL, maxOutputTokens: MAX_OUTPUT_TOKENS, reasoning: "off", timeoutMs: Math.min(remaining, 15_000), messages: [{ role: "user", content: translationPrompt(batch) }] });
        usage = response.usage;
        ok = true;
        const results = await Promise.all(parseTranslation(response.text, batch).map((entry) => db.from("sv_items").update({ title_fr: entry.title, excerpt_fr: entry.excerpt }).eq("id", batch[entry.index].id)));
        outcome.translated += results.filter((result) => !result.error).length;
      } finally {
        const cost = (usage.inputTokens * PRICE.input + usage.outputTokens * PRICE.output) / 1_000_000;
        outcome.costUsd += cost;
        await callRpc(db, "sv_settle_ai_budget", { p_owner: context.ownerId, p_op: operationId, p_actual: cost, p_input: usage.inputTokens, p_output: usage.outputTokens, p_ok: ok });
      }
    } catch (error) {
      outcome.stopped = error instanceof Error ? error.message.slice(0, 160) : "erreur";
      break;
    }
  }
  return outcome;
}
