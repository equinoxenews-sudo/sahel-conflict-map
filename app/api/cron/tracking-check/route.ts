// Contrôle de la watchlist du Tracking, passage du matin (un chemin par entrée de vercel.json).
import { scheduledTrackingCheck } from "@/lib/tracking/cronHandler";

export const maxDuration = 60;
export const GET = (request: Request) => scheduledTrackingCheck(request);
