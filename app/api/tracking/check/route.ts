import { NextResponse } from "next/server";
import { trackingFail, trackingGuard } from "@/lib/tracking/guard";
import { checkOwner } from "@/lib/tracking/run";

export const maxDuration = 60;

// « Vérifier maintenant » : un contrôle immédiat de la watchlist du compte (le contrôle programmé fait la même chose 3 fois par jour).
export async function POST(request: Request) {
  const owner = await trackingGuard(request);
  if (owner instanceof NextResponse) return owner;
  try {
    return NextResponse.json(await checkOwner(owner), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return trackingFail(error);
  }
}
