import { failure, isUuid, json, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { adminDb, getScopeSnapshot, getSupervision } from "@/lib/supervision/core/store";
import { generateSynthesis, latestSynthesis } from "@/lib/supervision/synthesis/run";
import { triageConfig } from "@/lib/supervision/triage/run";

// Synthèse rédigée d'UNE Supervision du compte connecté.
//  - GET : la dernière synthèse conservée (aucun appel IA).
//  - POST : en rédige une nouvelle (appel IA payant, réservé dans le registre de budget, un toutes les 5 minutes au plus).
export const maxDuration = 60;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const { id } = await params;
  if (!isUuid(id)) return failure("not_found");
  try {
    if (!(await getSupervision(owner.ownerId, id))) return failure("not_found");
    const latest = await latestSynthesis(adminDb(), id);
    return json({ ...latest, available: triageConfig() !== null });
  } catch (error) {
    return storeProblem(error);
  }
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const { id } = await params;
  if (!isUuid(id)) return failure("not_found");
  try {
    const supervision = await getSupervision(owner.ownerId, id);
    if (!supervision) return failure("not_found");
    if (supervision.state === "paused") return failure("paused", { state: supervision.state });
    if (supervision.state === "read_only_grace" || supervision.state === "pending_deletion") return failure("read_only");
    const snapshot = supervision.currentScopeVersionId ? await getScopeSnapshot(owner.ownerId, id, supervision.currentScopeVersionId) : null;
    if (!snapshot) return failure("not_found");
    const config = triageConfig();
    if (!config) return json({ code: "no_ai" }, { status: 409 });
    const outcome = await generateSynthesis({ ownerId: owner.ownerId, supervisionId: id }, snapshot, config, adminDb());
    if (!outcome.ok) return json({ code: outcome.code }, { status: 409 });
    return json({ synthesis: outcome.synthesis });
  } catch (error) {
    return storeProblem(error);
  }
}
