import { json, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { summarizeSupervisions } from "@/lib/supervision/summary";

// Résumés (alertes à traiter, dernière actualisation) des veilles DU COMPTE CONNECTÉ, pour les vignettes. Lecture seule, aucune IA.
export const maxDuration = 60;

export async function GET() {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  try {
    return json({ summaries: await summarizeSupervisions(owner.ownerId) });
  } catch (error) {
    return storeProblem(error);
  }
}
