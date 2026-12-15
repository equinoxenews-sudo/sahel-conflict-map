import { failure, ok, problem, shareActor } from "@/lib/sharingHttp";
import { putChunk, readChunk } from "@/lib/sharing";

export const dynamic = "force-dynamic";

// Un morceau du dossier : l'expéditeur le dépose (PUT), le destinataire le lit (GET) tant que l'envoi attend sa réponse.
export async function PUT(request: Request, { params }: { params: Promise<{ id: string; seq: string }> }) {
  const actor = await shareActor();
  if (!actor.ok) return actor.response;
  const { id, seq } = await params;
  try {
    const result = await putChunk(actor.db, actor.id, id, Number(seq), await request.text());
    return result.ok ? ok() : failure(result.code);
  } catch (error) {
    return problem(error);
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; seq: string }> }) {
  const actor = await shareActor();
  if (!actor.ok) return actor.response;
  const { id, seq } = await params;
  try {
    const result = await readChunk(actor.db, actor.id, id, Number(seq));
    return result.ok ? new Response(result.data, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } }) : failure(result.code);
  } catch (error) {
    return problem(error);
  }
}
