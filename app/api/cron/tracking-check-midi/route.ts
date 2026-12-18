// Contrôle de la watchlist du Tracking, passage de midi.
import { scheduledTrackingCheck } from "@/lib/tracking/cronHandler";

export const maxDuration = 60;
export const GET = (request: Request) => scheduledTrackingCheck(request);
