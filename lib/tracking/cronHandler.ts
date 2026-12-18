// Contrôle programmé de toutes les watchlists. Vercel Cron (GET, « Authorization: Bearer <CRON_SECRET> ») ; sans secret ou avec un
// mauvais secret : refusé. Aucun appel IA.
import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cronAuth";
import { checkAll } from "./run";

export async function scheduledTrackingCheck(request: Request): Promise<NextResponse> {
  if (!isAuthorizedCron(request.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await checkAll()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const missing = /tr_|relation|does not exist|schema cache/i.test(message);
    console.error(`Contrôle Tracking impossible : ${message.slice(0, 200)}`);
    return NextResponse.json({ ok: false, error: missing ? "Tables du Tracking absentes de cette base." : "Contrôle impossible." }, { status: missing ? 503 : 500 });
  }
}
