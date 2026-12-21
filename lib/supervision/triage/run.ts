// Supervision V1 : tri par IA d'un passage de collecte. Éteint si la clé dédiée est absente (c'est le cas en production tant qu'elle
// n'y est pas posée). Chaque appel est RÉSERVÉ dans le registre de budget avant d'être fait ; au moindre problème (plafond, base,
// fournisseur) le tri s'arrête et la collecte continue avec les règles seules.

import { createHash } from "node:crypto";
import { run, type TextGenerator } from "../../ai";
import { accountAiProfile } from "../core/aiProfile";
import { countryName } from "../collect/terms";
import { COUNTRY_CODES } from "../../countryCodes";
import { objectivesOf, type ScopeSnapshot } from "../core/majorChange";
import { OBJECTIVES } from "../core/scope";
import { callRpc, type Db } from "../core/store";
import { monthStartUtc } from "../core/budget";
import { DEFAULT_ALERT_BRIEF, TRIAGE_BATCH, TRIAGE_MODEL, parseTriage, triagePrompt, type TriageVerdict } from "./triage";

/** Dollars par million de jetons (Haiku 5.5, relevé le 07/12/2026). */
const PRICE = { input: 0.1, output: 0.5 };
const MAX_OUTPUT_TOKENS = 3000;
/** Coût maximal d'un paquet : c'est ce montant qui est réservé avant l'appel. */
export const BATCH_CEILING_USD = (5000 * PRICE.input + MAX_OUTPUT_TOKENS * PRICE.output) / 1_000_000;
/** Titres jugés au plus par passage (limite de durée de la tâche). */
export const MAX_TITLES_PER_RUN = 200;
const DEFAULT_MONTHLY_CAP_USD = 5;

export interface TriageConfig {
  apiKey: string;
  monthlyCapUsd: number;
}

export function triageConfig(env: Record<string, string | undefined> = process.env): TriageConfig | null {
  const apiKey = env.ANTHROPIC_API_KEY_SUPERVISION;
  if (!apiKey) return null;
  const cap = Number(env.SUPERVISION_TRIAGE_MONTHLY_CAP_USD);
  return { apiKey, monthlyCapUsd: Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_MONTHLY_CAP_USD };
}

/** Empreinte de ce que l'IA a pris en compte : un verdict n'est valable que pour ce pays, cet objectif et ce critère d'alerte. */
export function triageKey(snapshot: ScopeSnapshot): string {
  const zone = snapshot.scope.primaryZone;
  const codes = zone.kind === "countries" ? [...zone.codes].sort() : [];
  return createHash("sha256").update(JSON.stringify([codes, [...objectivesOf(snapshot.scope)].sort().join("+"), snapshot.scope.alertBrief?.trim() || DEFAULT_ALERT_BRIEF])).digest("hex").slice(0, 16);
}

export const keeps = (verdict: TriageVerdict) => verdict.country === "oui" && verdict.topic === "oui";

export interface TriageOutcome {
  verdicts: Map<string, TriageVerdict>;
  costUsd: number;
  /** Pourquoi le tri s'est arrêté avant la fin, sinon null. */
  stopped: string | null;
}

export interface TriageDeps {
  call?: TextGenerator;
  now?: Date;
  /** Heure limite (ms depuis 1970) : aucun nouveau paquet n'est lancé après elle ; le reste sera trié au passage suivant. */
  deadline?: number;
  /** Paquets envoyés en même temps (3 par défaut). */
  concurrency?: number;
}

/** Pays du périmètre en clair, avec l'avertissement utile pour les noms ambigus. */
function countryLabel(snapshot: ScopeSnapshot): string {
  const zone = snapshot.scope.primaryZone;
  const codes = zone.kind === "countries" ? zone.codes : [];
  return codes
    .map((code) => {
      const entry = COUNTRY_CODES.find((known) => known.iso3 === code);
      const name = entry ? countryName(entry.iso2, "fr") : code;
      if (code === "NER") return `${name} (la République du Niger, pas l'État du Niger au Nigeria)`;
      if (code === "SDN") return `${name} (pas le Soudan du Sud)`;
      return name;
    })
    .join(" ou ");
}

/** Dernières alertes que le lecteur a jugées, avec leur titre. Une lecture impossible n'empêche pas le tri. */
export async function loadFeedback(db: Db, supervisionId: string): Promise<{ wanted: string[]; unwanted: string[] }> {
  const empty = { wanted: [], unwanted: [] };
  const { data, error } = await db.from("sv_alert_states").select("event_ref, status").eq("supervision_id", supervisionId).in("status", ["kept", "hidden"]).order("updated_at", { ascending: false }).limit(40);
  if (error) return empty;
  const rows = ((data ?? []) as { event_ref: string; status: string }[]).filter((row) => row.event_ref.startsWith("p-"));
  if (rows.length === 0) return empty;
  const items = await db.from("sv_items").select("id, title").in("id", rows.map((row) => row.event_ref.slice(2)));
  if (items.error) return empty;
  const titles = new Map(((items.data ?? []) as { id: string; title: string }[]).map((item) => [item.id, item.title]));
  const of = (status: string) => rows.filter((row) => row.status === status).flatMap((row) => titles.get(row.event_ref.slice(2)) ?? []);
  return { wanted: of("kept"), unwanted: of("hidden") };
}

export async function triageTitles(
  items: readonly { id: string; title: string }[],
  snapshot: ScopeSnapshot,
  context: { ownerId: string; supervisionId: string; runId: string; feedback?: { wanted: string[]; unwanted: string[] } },
  config: TriageConfig,
  db: Db,
  deps: TriageDeps = {},
): Promise<TriageOutcome> {
  const call = deps.call ?? run;
  const profile = await accountAiProfile(db, context.ownerId);
  const now = deps.now ?? new Date();
  const verdicts = new Map<string, TriageVerdict>();
  let costUsd = 0;
  const list = items.slice(0, MAX_TITLES_PER_RUN);
  const objective = objectivesOf(snapshot.scope)
    .map((key) => {
      const label = OBJECTIVES.find((entry) => entry.key === key)?.label ?? key;
      return key === "securite" ? `${label} (violences, opérations, forces armées, armement et coopération militaire ; pas les cérémonies ni l'informatique)` : label;
    })
    .join(" ; ou ");

  // Les paquets partent trois par trois : un passage de collecte doit tenir dans la limite de temps de l'hébergeur (60 s), et dix
  // paquets l'un après l'autre (200 titres) la dépassaient. Le budget est toujours réservé AVANT chaque appel et réglé après.
  const batches = Array.from({ length: Math.ceil(list.length / TRIAGE_BATCH) }, (_, index) => ({ start: index * TRIAGE_BATCH, items: list.slice(index * TRIAGE_BATCH, (index + 1) * TRIAGE_BATCH) }));
  let stopped: string | null = null;
  let next = 0;
  const worker = async () => {
    while (next < batches.length && stopped === null) {
      const { start, items: batch } = batches[next++];
      if (deps.deadline !== undefined && Date.now() > deps.deadline) {
        stopped = "temps imparti : la suite sera triée à la prochaine collecte";
        return;
      }
      const operationId = `triage:${context.runId}:${start}`;
      try {
        const reservation = await callRpc(db, "sv_reserve_ai_budget", {
          p_owner: context.ownerId, p_op: operationId, p_supervision: context.supervisionId, p_job: "supervision-triage", p_model: TRIAGE_MODEL,
          p_estimate: BATCH_CEILING_USD, p_cap: config.monthlyCapUsd, p_service_reserve: 0, p_essential: false,
          p_month_start: monthStartUtc(now).toISOString(), p_now: now.toISOString(),
        });
        if (!reservation.ok) {
          stopped ??= "plafond de dépense atteint";
          return;
        }
        let usage = { inputTokens: 0, outputTokens: 0 };
        let ok = false;
        try {
          const response = await call({ task: "tri", dataClass: "client_confidential", profile, apiKey: config.apiKey, model: TRIAGE_MODEL, maxOutputTokens: MAX_OUTPUT_TOKENS, reasoning: "off", timeoutMs: 30_000, messages: [{ role: "user", content: triagePrompt({ country: countryLabel(snapshot), objective, alertBrief: snapshot.scope.alertBrief, feedback: context.feedback, titles: batch.map((item) => item.title) }) }] });
          usage = response.usage;
          ok = true;
          for (const verdict of parseTriage(response.text, batch.length)) verdicts.set(batch[verdict.index].id, verdict);
        } finally {
          const cost = (usage.inputTokens * PRICE.input + usage.outputTokens * PRICE.output) / 1_000_000;
          costUsd += cost;
          await callRpc(db, "sv_settle_ai_budget", { p_owner: context.ownerId, p_op: operationId, p_actual: cost, p_input: usage.inputTokens, p_output: usage.outputTokens, p_ok: ok });
        }
      } catch (error) {
        stopped ??= error instanceof Error ? error.message.slice(0, 160) : "erreur";
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(deps.concurrency ?? 3, batches.length)) }, worker));
  if (stopped !== null) return { verdicts, costUsd, stopped };
  return { verdicts, costUsd, stopped: null };
}
