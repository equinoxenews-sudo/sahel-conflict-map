import { failure, ok, problem, shareActor } from "@/lib/sharingHttp";
import { answerShare } from "@/lib/sharing";

export const dynamic = "force-dynamic";

// Le destinataire accepte ou refuse ({"action": "accept" | "decline"}) ; l'expéditeur peut annuler ({"action": "cancel"}).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await shareActor();
  if (!actor.ok) return actor.response;
  const { id } = await params;
  let action: unknown;
  try {
    action = ((await request.json()) as { action?: unknown }).action;
  } catch {
    return failure("invalid_input");
  }
  try {
    const result = await answerShare(actor.db, actor.id, id, action);
    return result.ok ? ok() : failure(result.code);
  } catch (error) {
    return problem(error);
  }
}
