import { NextResponse } from "next/server";
import { searchAircraft } from "@/lib/tracking/adsb";
import { trackingGuard } from "@/lib/tracking/guard";

// Recherche d'un avion par code OACI, immatriculation ou indicatif d'appel. Seuls les appareils qui émettent en ce moment sont trouvés.
export async function GET(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (q.length < 2 || q.length > 12) return NextResponse.json({ error: "Saisis 2 à 12 caractères." }, { status: 400 });
  const { aircraft, reachable } = await searchAircraft(q);
  return NextResponse.json({ aircraft, reachable }, { headers: { "Cache-Control": "no-store" } });
}
