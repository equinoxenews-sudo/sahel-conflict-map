import { monthStartUtc } from "@/lib/supervision/core/budget";
import { json, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { adminDb } from "@/lib/supervision/core/store";
import { triageConfig } from "@/lib/supervision/triage/run";
import { summarizeUsage, type LedgerRow } from "@/lib/supervision/workspace/usage";

// Utilisation IA du mois pour le compte connecté (toutes ses Supervisions). Lecture seule, aucun appel IA.
export async function GET() {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  try {
    const since = monthStartUtc(new Date());
    const { data, error } = await adminDb().from("sv_ai_ledger").select("job, status, reserved_usd, actual_usd").eq("owner_id", owner.ownerId).gte("created_at", since.toISOString()).limit(5000);
    if (error) throw new Error(error.message);
    const config = triageConfig();
    return json({ usage: summarizeUsage((data ?? []) as LedgerRow[], config?.monthlyCapUsd ?? 0), available: config !== null, since: since.toISOString() });
  } catch (error) {
    return storeProblem(error);
  }
}
