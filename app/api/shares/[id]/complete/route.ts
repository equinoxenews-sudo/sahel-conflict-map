import { failure, ok, problem, shareActor } from "@/lib/sharingHttp";
import { completeShare } from "@/lib/sharing";

export const dynamic = "force-dynamic";

// L'expéditeur a déposé tous les morceaux : l'envoi attend la réponse du destinataire.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await shareActor();
  if (!actor.ok) return actor.response;
  const { id } = await params;
  try {
    const result = await completeShare(actor.db, actor.id, id);
    return result.ok ? ok() : failure(result.code);
  } catch (error) {
    return problem(error);
  }
}
