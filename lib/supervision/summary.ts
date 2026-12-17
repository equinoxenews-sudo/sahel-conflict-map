// Supervision : résumé d'une veille pour sa vignette (liste et menu de « Mon espace »). Serveur seulement, lecture seule, aucune IA, aucun coût.
//  - « à traiter » = les alertes (critiques et importantes) sans décision de l'utilisateur, les mêmes que dans le panneau Alertes du tableau de bord ;
//  - « actualisée » = fin du dernier passage de collecte réussi (complet ou partiel).
// Le propriétaire est TOUJOURS le premier argument : une veille d'un autre compte n'apparaît pas.

import { buildAlerts, countAlerts, type StoredDecision } from "./alerts/rules";
import { listAlertStates } from "./alerts/store";
import { adminDb, getScopeSnapshot, listSupervisions, type Db } from "./core/store";
import { countriesOf, loadBoardData } from "./data/board";
import { COUNTRY_CODES } from "../countryCodes";

export interface SupervisionSummary {
  iso2: string | null;
  /** Alertes à traiter (importantes + critiques). */
  toProcess: number;
  important: number;
  critical: number;
  /** Fin du dernier passage de collecte réussi (ISO) ; null s'il n'y en a pas encore. */
  updatedAt: string | null;
}

const CONCURRENCY = 3;
const missingTable = (error: unknown) => /sv_|relation|does not exist|schema cache|function/i.test(error instanceof Error ? error.message : String(error));

/** Dernier passage réussi de chaque veille, en une seule lecture. */
export async function lastUpdates(ids: string[], client: Db = adminDb()): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (ids.length === 0) return result;
  const { data, error } = await client.from("sv_collection_runs").select("supervision_id, started_at, finished_at").in("supervision_id", ids).in("status", ["ok", "partial"]).order("started_at", { ascending: false }).limit(500);
  if (error) return result;
  for (const row of (data ?? []) as { supervision_id: string; started_at: string; finished_at: string | null }[]) {
    if (!result.has(row.supervision_id)) result.set(row.supervision_id, row.finished_at ?? row.started_at);
  }
  return result;
}

export async function summarizeSupervisions(ownerId: string, now: Date = new Date(), client: Db = adminDb()): Promise<Record<string, SupervisionSummary>> {
  const list = (await listSupervisions(ownerId, client)).filter((entry) => entry.state !== "deleted");
  const updates = await lastUpdates(list.map((entry) => entry.id), client);
  const summaries: Record<string, SupervisionSummary> = {};
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const entry = list[next++];
      try {
        const snapshot = entry.currentScopeVersionId ? await getScopeSnapshot(ownerId, entry.id, entry.currentScopeVersionId, client) : null;
        if (!snapshot) continue;
        const iso3 = countriesOf(snapshot)[0]?.iso3 ?? null;
        const iso2 = COUNTRY_CODES.find((code) => code.iso3 === iso3)?.iso2 ?? null;
        let toProcess = 0;
        let important = 0;
        let critical = 0;
        if (entry.state !== "draft" && entry.state !== "initializing") {
          const data = await loadBoardData(snapshot, now, client, entry.id);
          const decisions = new Map<string, StoredDecision>();
          try {
            for (const row of (await listAlertStates(ownerId, entry.id, client)) ?? []) decisions.set(row.eventRef, { status: row.status, level: row.level });
          } catch (error) {
            if (!missingTable(error)) throw error;
          }
          const counts = countAlerts(buildAlerts(data.events, { state: entry.state, pausedAt: entry.pausedAt }), decisions);
          toProcess = counts.new;
          important = counts.newImportant;
          critical = counts.newCritical;
        }
        summaries[entry.id] = { iso2, toProcess, important, critical, updatedAt: updates.get(entry.id) ?? null };
      } catch {
        // Une veille dont le résumé échoue est simplement affichée sans chiffres : les autres ne sont pas touchées.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker));
  return summaries;
}
