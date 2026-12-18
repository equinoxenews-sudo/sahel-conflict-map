import { NextResponse } from "next/server";
import { lookupAircraft } from "@/lib/tracking/adsb";
import { trackingFail, trackingGuard } from "@/lib/tracking/guard";
import { addAircraftWatch, MAX_WATCHES, removeWatch } from "@/lib/tracking/store";

const UUID = /^[0-9a-f-]{36}$/i;

// Met un avion en watchlist : { hex }. Le serveur relit l'avion lui-même (jamais de coordonnées fournies par le navigateur).
export async function POST(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  const body = (await request.json().catch(() => null)) as { hex?: unknown } | null;
  if (!body || typeof body.hex !== "string") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const { aircraft, reachable } = await lookupAircraft("hex", body.hex.trim());
  if (!reachable) return NextResponse.json({ error: "Les réseaux de suivi ne répondent pas : réessaie dans un moment." }, { status: 502 });
  if (aircraft.length === 0) return NextResponse.json({ error: "Cet avion n'émet pas en ce moment : impossible de l'ajouter." }, { status: 404 });
  try {
    const watch = await addAircraftWatch(owner, aircraft[0]);
    if (!watch) return NextResponse.json({ error: `Watchlist pleine (${MAX_WATCHES} appareils au maximum).` }, { status: 409 });
    return NextResponse.json({ watch });
  } catch (error) {
    return trackingFail(error);
  }
}

export async function DELETE(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  try {
    await removeWatch(owner, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return trackingFail(error);
  }
}
