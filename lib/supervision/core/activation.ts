import { collectForSupervision, type CollectDeps, type CollectStats } from "../collect/run";
import type { AccessProfile } from "./entitlements";
import { activate, adminDb, cancelOperation, confirmOperation, type Db, type FailureCode } from "./store";

// Supervision V1, Lot 6a : ACTIVATION d'une Supervision (brouillon -> initialisation -> active). Enchaînement testable, sans IA.
//
//  1. activate : réserve les droits (place active libre, crédit) ; la Supervision passe en « initializing ». Rejouable avec la même clé.
//  2. initialisation : une première collecte de presse (premier remplissage du tableau).
//  3. succès -> confirmOperation : la Supervision devient « active » (collecte programmée, alertes et IA ne la concernent qu'à partir de là) ;
//     échec -> cancelOperation : retour en brouillon, le crédit est rendu, RIEN n'est consommé.
//
// Les crédits restent en place mais INVISIBLES pour le fondateur (crédits illimités) : ils seront remplacés par la barre de consommation
// mensuelle (décision du 10/11/2026).

export type ActivationFailure = FailureCode | "activation_failed";

export type ActivationResult =
  | { ok: true; state: "active"; replay: boolean; collection: CollectStats | null }
  | { ok: false; code: ActivationFailure; detail: Record<string, unknown> };

export interface ActivationOptions {
  now?: Date;
  /** Pour les tests : flux simulés, base, horloge. */
  deps?: CollectDeps;
  client?: Db;
}

/** Une initialisation qui dure plus que cela a été interrompue (la fonction est limitée à 60 s) : on la considère morte. */
export const STALE_INITIALIZATION_MINUTES = 3;

/**
 * Débloque une Supervision restée « en initialisation » parce que la tentative d'activation a été interrompue (fonction arrêtée par
 * l'hébergeur, réseau coupé) : l'opération en attente est annulée (le crédit est rendu, la Supervision revient en brouillon) et un passage
 * de collecte resté « en cours » est clos. Sans effet si l'initialisation est récente (elle tourne peut-être encore).
 */
export async function recoverStaleInitialization(ownerId: string, supervisionId: string, now: Date = new Date(), client: Db = adminDb()): Promise<boolean> {
  const { data: supervision } = await client.from("sv_supervisions").select("state").eq("id", supervisionId).eq("owner_id", ownerId).maybeSingle();
  if ((supervision as { state: string } | null)?.state !== "initializing") return false;
  const cutoff = now.getTime() - STALE_INITIALIZATION_MINUTES * 60_000;
  const { data: rows } = await client.from("sv_operation_ledger").select("idempotency_key, created_at").eq("owner_id", ownerId).eq("supervision_id", supervisionId).eq("op_type", "activate_new").eq("status", "pending");
  let recovered = false;
  for (const row of (rows ?? []) as { idempotency_key: string; created_at: string }[]) {
    if (Date.parse(row.created_at) >= cutoff) continue;
    await cancelOperation(ownerId, row.idempotency_key, "interrupted", now, client);
    recovered = true;
  }
  if (recovered) await client.from("sv_collection_runs").update({ status: "failed", finished_at: now.toISOString(), error: "Passage interrompu." }).eq("supervision_id", supervisionId).eq("status", "running").lt("started_at", new Date(cutoff).toISOString());
  return recovered;
}

export async function activateSupervision(ownerId: string, supervisionId: string, key: string, access: AccessProfile, options: ActivationOptions = {}): Promise<ActivationResult> {
  // Une tentative précédente interrompue ne doit jamais bloquer la suivante.
  await recoverStaleInitialization(ownerId, supervisionId, options.now ?? new Date(), options.client).catch(() => false);
  const started = await activate(ownerId, supervisionId, key, access, options.now, undefined, options.client);
  if (!started.ok) return { ok: false, code: started.code, detail: started.detail };

  if (started.replay) {
    // Même clé rejouée : double clic ou relance. Déjà confirmée : rien à refaire ; annulée : c'est fini ; en attente : on reprend l'initialisation.
    if (started.status === "committed") return { ok: true, state: "active", replay: true, collection: null };
    if (started.status === "cancelled") return { ok: false, code: "cancelled", detail: {} };
  }

  let reason = "initialization_failed";
  try {
    const first = await collectForSupervision(ownerId, supervisionId, { trigger: "manual", minIntervalMinutes: 0, deps: { ...options.deps, triage: options.deps?.triage ?? null, db: options.client ?? options.deps?.db, now: options.now ?? options.deps?.now } });
    if (first.ok && first.status !== "failed") {
      const confirmed = await confirmOperation(ownerId, key, options.now, options.client);
      if (!confirmed.ok) return { ok: false, code: confirmed.code, detail: confirmed.detail };
      return { ok: true, state: "active", replay: started.replay, collection: first.stats };
    }
    // Une autre collecte tourne déjà : on ne l'interrompt pas et on n'annule rien, l'activation peut être rejouée avec la même clé.
    if (!first.ok && first.code === "already_running") return { ok: false, code: "already_running", detail: first.detail };
    reason = first.ok ? "Aucune recherche n'a répondu." : String(first.detail.message ?? first.code);
  } catch (error) {
    reason = error instanceof Error ? error.message.slice(0, 200) : "Erreur inconnue.";
  }
  // Échec technique de l'initialisation : le crédit est rendu et la Supervision revient en brouillon.
  await cancelOperation(ownerId, key, "initialization_failed", options.now, options.client).catch(() => undefined);
  return { ok: false, code: "activation_failed", detail: { reason } };
}
