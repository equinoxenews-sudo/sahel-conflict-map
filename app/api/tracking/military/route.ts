import { NextResponse } from "next/server";
import { fetchMilitaryAircraft } from "@/lib/layers/aircraft";
import { trackingGuard } from "@/lib/tracking/guard";

// Flux des avions militaires du moment pour la carte du Tracking (une centaine d'appareils qui émettent). Court cache : plusieurs
// ouvertures de la page partagent le même appel aux réseaux.
export async function GET(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  const aircraft = await fetchMilitaryAircraft();
  return NextResponse.json({ aircraft, time: new Date().toISOString() }, { headers: { "Cache-Control": "private, max-age=20" } });
}
