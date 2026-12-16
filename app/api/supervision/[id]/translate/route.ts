import { failure, isUuid, json, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { adminDb, getSupervision } from "@/lib/supervision/core/store";
import { translatePublications } from "@/lib/supervision/translate/run";
import { triageConfig } from "@/lib/supervision/triage/run";

// Traduction à part, avec sa propre minute : dans la collecte, elle n'avait que le temps restant (un seul paquet). Appelée par la
// page à l'ouverture de la veille et après une collecte. Ne traduit que ce qui ne l'est pas encore, dans la limite du quota IA.
export const maxDuration = 60;

const PER_CALL = 150;
const BUDGET_MS = 45_000;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const { id } = await params;
  if (!isUuid(id)) return failure("not_found");
  try {
    const supervision = await getSupervision(owner.ownerId, id);
    if (!supervision) return failure("not_found");
    // En pause ou en erreur : aucune dépense.
    if (supervision.state === "paused" || supervision.state === "error") return failure("paused", { state: supervision.state });
    if (supervision.state === "read_only_grace" || supervision.state === "pending_deletion" || supervision.state === "deleted") return failure("read_only", { state: supervision.state });
    const config = triageConfig();
    if (!config) return json({ translated: 0, more: false, stopped: null });
    const outcome = await translatePublications(
      { ownerId: owner.ownerId, supervisionId: id, runId: `page-${crypto.randomUUID()}` },
      config,
      adminDb(),
      { deadline: Date.now() + BUDGET_MS, limit: PER_CALL },
    );
    return json({ translated: outcome.translated, more: outcome.more, stopped: outcome.stopped });
  } catch (error) {
    return storeProblem(error);
  }
}
