import { failure, ok, problem, shareActor } from "@/lib/sharingHttp";
import { createShare, listShares } from "@/lib/sharing";

export const dynamic = "force-dynamic";

// Partage d'un dossier à un autre compte (copie, après acceptation). GET : mes envois et ceux qui m'attendent. POST : ouvre un envoi.
export async function GET() {
  const actor = await shareActor();
  if (!actor.ok) return actor.response;
  try {
    return ok(await listShares(actor.db, actor.id));
  } catch (error) {
    return problem(error);
  }
}

export async function POST(request: Request) {
  const actor = await shareActor();
  if (!actor.ok) return actor.response;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return failure("invalid_input");
  }
  try {
    const result = await createShare(actor.db, { id: actor.id, name: actor.name }, { pseudo: body.pseudo, code: body.code, dossierName: body.dossierName, totalChunks: body.totalChunks, sizeBytes: body.sizeBytes }, actor.founderId);
    return result.ok ? ok({ id: result.id }) : failure(result.code);
  } catch (error) {
    return problem(error);
  }
}
