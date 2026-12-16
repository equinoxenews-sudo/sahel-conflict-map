// Collecte programmée des Supervisions, passage du matin, tâche 3 sur 3 (voir lib/supervision/collect/schedule.ts). Un chemin par tâche :
// Vercel exige un chemin propre à chaque entrée de vercel.json.
import { scheduledCollect } from "@/lib/supervision/collect/cronHandler";

export const maxDuration = 60;
export const GET = (request: Request) => scheduledCollect(request, 2);
