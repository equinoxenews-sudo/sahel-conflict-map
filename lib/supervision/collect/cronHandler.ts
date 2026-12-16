// Réponse commune aux tâches planifiées de collecte. Appelée par Vercel Cron (GET, en-tête « Authorization: Bearer <CRON_SECRET> ») ;
// sans secret configuré ou avec un mauvais secret : refusé. Chaque créneau a plusieurs tâches, chacune avec SA part des veilles et
// sa propre exécution (donc sa propre minute) : une veille lente ou en panne ne prend pas le temps des autres.
import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cronAuth";
import { collectScheduled, SCHEDULED_SLOTS } from "./schedule";

export async function scheduledCollect(request: Request, slot: number): Promise<NextResponse> {
  if (!isAuthorizedCron(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const report = await collectScheduled({ slot: { index: slot, count: SCHEDULED_SLOTS } });
    // Les échecs sont journalisés (raison seulement, jamais de contenu) ; la réponse reste 200 : le planificateur n'a rien à rejouer.
    if (report.failed.length > 0) console.error(`Collecte programmée : ${report.failed.length} échec(s) : ${report.failed.map((entry) => `${entry.id} (${entry.reason})`).join("; ")}`);
    return NextResponse.json({ ok: true, ...report }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const missing = /sv_|relation|does not exist|schema cache/i.test(message);
    console.error(`Collecte programmée impossible : ${message.slice(0, 200)}`);
    return NextResponse.json({ ok: false, error: missing ? "Tables de la Supervision absentes de cette base." : "Collecte programmée impossible." }, { status: missing ? 503 : 500, headers: { "Cache-Control": "no-store" } });
  }
}
