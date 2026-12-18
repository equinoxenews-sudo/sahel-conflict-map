// Appels du navigateur vers les routes du Tracking. Chaque requête porte l'identifiant du compte de la page (voir lib/accountScope.ts).
import { ACCOUNT_HEADER } from "@/lib/accountScope";
import { getExpectedAccount } from "@/lib/investigation/scope";
import type { TrackedAircraft } from "./adsb";
import type { TrackingZone, ZoneShape } from "./geo";
import type { Watch, TrackingEvent } from "./store";

export interface TrackingState {
  watches: Watch[];
  zones: TrackingZone[];
  events: TrackingEvent[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(path: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const response = await fetch(`/api/tracking/${path}`, {
      ...init,
      headers: { "content-type": "application/json", [ACCOUNT_HEADER]: getExpectedAccount() ?? "" },
      cache: "no-store",
    });
    const body = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok) return { ok: false, error: body.error ?? "Erreur du serveur." };
    return { ok: true, data: body };
  } catch {
    return { ok: false, error: "Le serveur ne répond pas." };
  }
}

export const loadState = () => call<TrackingState>("state");
export const markRead = () => call<{ ok: true }>("state", { method: "PUT" });
export const searchAircraftApi = (q: string) => call<{ aircraft: TrackedAircraft[]; reachable: boolean }>(`search?q=${encodeURIComponent(q)}`);
export const loadMilitary = () => call<{ aircraft: TrackedAircraft[]; time: string }>("military");
export const addWatch = (hex: string) => call<{ watch: Watch }>("watch", { method: "POST", body: JSON.stringify({ hex }) });
export const removeWatchApi = (id: string) => call<{ ok: true }>(`watch?id=${encodeURIComponent(id)}`, { method: "DELETE" });
export const addZoneApi = (name: string, shape: ZoneShape) => call<{ zone: TrackingZone }>("zones", { method: "POST", body: JSON.stringify({ name, shape }) });
export const removeZoneApi = (id: string) => call<{ ok: true }>(`zones?id=${encodeURIComponent(id)}`, { method: "DELETE" });
export const checkNow = () => call<{ checked: number; events: number; skipped: number }>("check", { method: "POST" });
