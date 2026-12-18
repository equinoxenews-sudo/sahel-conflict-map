import { NextResponse } from "next/server";
import { isValidShape } from "@/lib/tracking/geo";
import { trackingFail, trackingGuard } from "@/lib/tracking/guard";
import { addZone, MAX_ZONES, removeZone } from "@/lib/tracking/store";

const UUID = /^[0-9a-f-]{36}$/i;

// Crée une zone à surveiller : { name, shape } (cercle, rectangle, ou lieu = cercle autour d'un aéroport).
export async function POST(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  const body = (await request.json().catch(() => null)) as { name?: unknown; shape?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!body || name.length < 2 || name.length > 60 || !isValidShape(body.shape)) return NextResponse.json({ error: "Zone invalide." }, { status: 400 });
  try {
    const zone = await addZone(owner, name, body.shape);
    if (!zone) return NextResponse.json({ error: `Trop de zones (${MAX_ZONES} au maximum).` }, { status: 409 });
    return NextResponse.json({ zone });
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
    await removeZone(owner, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return trackingFail(error);
  }
}
