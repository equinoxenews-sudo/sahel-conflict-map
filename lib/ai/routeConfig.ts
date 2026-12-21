// Lecture de la table ai_routes (supabase/add-ai-routes.sql), mise en cache 60 s : un changement en base s'applique sans redéploiement.
// Table absente, base inaccessible ou clé de service manquante : liste vide, donc variables d'environnement puis route par défaut du code.
import { getSupabaseAdmin } from "../supabaseAdmin";
import { rulesFromRows, type RouteRule } from "./routes";

export const ROUTE_CACHE_MS = 60_000;

export type RouteLoader = () => Promise<RouteRule[]>;

async function loadFromDatabase(): Promise<RouteRule[]> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
  try {
    const { data, error } = await getSupabaseAdmin().from("ai_routes").select("task, profile, chain, enabled, timeout_ms").limit(200);
    if (error) return [];
    return rulesFromRows(data);
  } catch {
    return [];
  }
}

let cache: { at: number; rules: RouteRule[] } | null = null;

export async function loadRouteRules(now: number = Date.now(), loader: RouteLoader = loadFromDatabase): Promise<RouteRule[]> {
  if (cache && now - cache.at < ROUTE_CACHE_MS) return cache.rules;
  const rules = await loader();
  cache = { at: now, rules };
  return rules;
}

export function resetRouteCache(): void {
  cache = null;
}
