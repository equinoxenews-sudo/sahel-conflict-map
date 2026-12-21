// Profil d'IA d'un compte (colonne accounts.ai_profile, supabase/add-ai-routes.sql) : « standard » ou « souverain » (Mistral seul).
// Réglé par Nicolas dans la base, jamais par le client. Colonne absente, compte introuvable ou base illisible : « standard »
// (le comportement d'avant), pour que cette lecture ne bloque jamais une collecte.
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAiProfile } from "../../ai/routes";
import type { AiProfile } from "../../ai";

export async function accountAiProfile(db: Pick<SupabaseClient, "from">, ownerId: string): Promise<AiProfile> {
  try {
    const { data, error } = await db.from("accounts").select("ai_profile").eq("identifier", ownerId).maybeSingle();
    if (error) return "standard";
    const value = (data as { ai_profile?: unknown } | null)?.ai_profile;
    return isAiProfile(value) ? value : "standard";
  } catch {
    return "standard";
  }
}
