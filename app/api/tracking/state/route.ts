import { NextResponse } from "next/server";
import { trackingFail, trackingGuard } from "@/lib/tracking/guard";
import { listEvents, listWatches, listZones, markEventsRead } from "@/lib/tracking/store";

// « Mon tracking » : la watchlist, les zones et les alertes du compte, en un seul appel.
export async function GET(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  try {
    const [watches, zones, events] = await Promise.all([listWatches(owner), listZones(owner), listEvents(owner)]);
    return NextResponse.json({ watches, zones, events }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return trackingFail(error);
  }
}

// Marque toutes les alertes comme lues.
export async function PUT(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  try {
    await markEventsRead(owner);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return trackingFail(error);
  }
}
