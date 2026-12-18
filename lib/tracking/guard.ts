// Garde commune des routes du Tracking : compte connecté, bon compte (en-tête de la page), et droit d'ouvrir la rubrique « Tracking »
// (lib/espaceAccess.ts : réservée au fondateur pour l'instant). Renvoie le propriétaire des données, ou la réponse d'erreur à renvoyer.
import { NextResponse } from "next/server";
import { ACCOUNT_HEADER, cloudOwnerOf, requestMatchesAccount } from "@/lib/accountScope";
import { currentAccount } from "@/lib/adminAuth";
import { canOpenSection } from "@/lib/espaceAccess";
import { trackingOwner } from "./store";

export async function trackingGuard(request: Request): Promise<string | NextResponse> {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Connexion requise.", code: "locked" }, { status: 401 });
  if (!requestMatchesAccount(request.headers.get(ACCOUNT_HEADER), account)) {
    return NextResponse.json({ error: "Le compte connecté a changé : recharge la page.", code: "account_changed" }, { status: 409 });
  }
  if (!canOpenSection(account, "tracking")) return NextResponse.json({ error: "Rubrique non ouverte à ce compte." }, { status: 403 });
  return trackingOwner(cloudOwnerOf(account));
}

export const trackingFail = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  // Tables absentes (script SQL pas encore exécuté) : message clair plutôt qu'une erreur technique.
  const missing = /tr_(watch|zone|event)|relation|does not exist|schema cache/i.test(message);
  return NextResponse.json({ error: missing ? "Les tables du Tracking sont absentes de cette base (script supabase/tracking-v1.sql à exécuter)." : "Erreur du serveur." }, { status: missing ? 503 : 500 });
};
