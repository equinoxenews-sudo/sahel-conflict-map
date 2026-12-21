// Supervision V1 : rédaction et conservation d'une synthèse. Mêmes garde-fous que le tri : éteinte sans clé dédiée, budget réservé
// avant l'appel et réglé après, et rien n'est dépensé si la table de conservation n'existe pas.

import { run, type TextGenerator } from "../../ai";
import { accountAiProfile } from "../core/aiProfile";
import { monthStartUtc } from "../core/budget";
import { objectivesOf, type ScopeSnapshot } from "../core/majorChange";
import { objectiveLabels } from "../core/scope";
import { callRpc, type Db } from "../core/store";
import { loadBoardData } from "../data/board";
import type { TriageConfig } from "../triage/run";
import { SYNTHESIS_MODEL, parseSynthesis, selectSources, synthesisPrompt, type Synthesis } from "./synthesis";

/** Dollars par million de jetons (Haiku 5.5, même grille que lib/aiBudget.ts). */
const PRICE = { input: 0.1, output: 0.5 };
const MAX_OUTPUT_TOKENS = 6000;
/** Montant réservé avant l'appel. */
const CEILING_USD = (20_000 * PRICE.input + MAX_OUTPUT_TOKENS * PRICE.output) / 1_000_000;
/** Délai minimal entre deux rédactions d'une même Supervision. */
export const MIN_INTERVAL_MS = 5 * 60_000;

export interface StoredSynthesis {
  createdAt: string;
  costUsd: number;
  content: Synthesis;
}

const missingTable = (error: { code?: string; message?: string }) => error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");

export async function latestSynthesis(db: Db, supervisionId: string): Promise<{ installed: boolean; synthesis: StoredSynthesis | null }> {
  const { data, error } = await db.from("sv_syntheses").select("created_at, cost_usd, content").eq("supervision_id", supervisionId).order("created_at", { ascending: false }).limit(1);
  if (error) {
    if (missingTable(error)) return { installed: false, synthesis: null };
    throw error;
  }
  const row = (data ?? [])[0] as { created_at: string; cost_usd: number; content: Synthesis } | undefined;
  return { installed: true, synthesis: row ? { createdAt: row.created_at, costUsd: Number(row.cost_usd), content: row.content } : null };
}

export type SynthesisOutcome = { ok: true; synthesis: StoredSynthesis } | { ok: false; code: "not_installed" | "too_soon" | "nothing" | "budget" | "unreadable" | "failed" };

export async function generateSynthesis(
  context: { ownerId: string; supervisionId: string },
  snapshot: ScopeSnapshot,
  config: TriageConfig,
  db: Db,
  deps: { call?: TextGenerator; now?: Date } = {},
): Promise<SynthesisOutcome> {
  const call = deps.call ?? run;
  const profile = await accountAiProfile(db, context.ownerId);
  const now = deps.now ?? new Date();
  const previous = await latestSynthesis(db, context.supervisionId);
  if (!previous.installed) return { ok: false, code: "not_installed" };
  if (previous.synthesis && now.getTime() - Date.parse(previous.synthesis.createdAt) < MIN_INTERVAL_MS) return { ok: false, code: "too_soon" };

  const board = await loadBoardData(snapshot, now, db, context.supervisionId);
  const sources = selectSources(board.events, now);
  if (sources.length === 0) return { ok: false, code: "nothing" };
  const prompt = synthesisPrompt({
    countries: board.countries.map((country) => country.name).join(", "),
    objectives: objectiveLabels(objectivesOf(snapshot.scope)),
    alertBrief: snapshot.scope.alertBrief,
    today: now.toISOString().slice(0, 10),
    sources,
  });

  const operationId = `synthesis:${context.supervisionId}:${now.getTime()}`;
  const reservation = await callRpc(db, "sv_reserve_ai_budget", {
    p_owner: context.ownerId, p_op: operationId, p_supervision: context.supervisionId, p_job: "supervision-synthesis", p_model: SYNTHESIS_MODEL,
    p_estimate: CEILING_USD, p_cap: config.monthlyCapUsd, p_service_reserve: 0, p_essential: false,
    p_month_start: monthStartUtc(now).toISOString(), p_now: now.toISOString(),
  });
  if (!reservation.ok) return { ok: false, code: "budget" };

  let usage = { inputTokens: 0, outputTokens: 0 };
  let ok = false;
  let content: Synthesis | null = null;
  let failed = false;
  try {
    const response = await call({ task: "supervision", dataClass: "client_confidential", profile, apiKey: config.apiKey, model: SYNTHESIS_MODEL, maxOutputTokens: MAX_OUTPUT_TOKENS, messages: [{ role: "user", content: prompt }], timeoutMs: 55_000, reasoning: "off" });
    usage = response.usage;
    ok = true;
    content = parseSynthesis(response.text, sources);
  } catch (error) {
    failed = true;
    console.error("synthèse Supervision :", error instanceof Error ? error.message.slice(0, 200) : error);
  }
  const cost = (usage.inputTokens * PRICE.input + usage.outputTokens * PRICE.output) / 1_000_000;
  await callRpc(db, "sv_settle_ai_budget", { p_owner: context.ownerId, p_op: operationId, p_actual: cost, p_input: usage.inputTokens, p_output: usage.outputTokens, p_ok: ok });
  if (failed) return { ok: false, code: "failed" };
  if (!content) return { ok: false, code: "unreadable" };

  const { error } = await db.from("sv_syntheses").insert({ supervision_id: context.supervisionId, created_at: now.toISOString(), model: SYNTHESIS_MODEL, cost_usd: cost, content });
  if (error) throw error;
  return { ok: true, synthesis: { createdAt: now.toISOString(), costUsd: cost, content } };
}
