// Accès aux données du Tracking (serveur uniquement, clé de service). Voir supabase/tracking-v1.sql.
// Le propriétaire vient de la session (cloudOwnerOf), jamais de la requête : un compte ne lit que ses données.
import type { CloudOwner } from "@/lib/investigationCloud";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import type { TrackedAircraft } from "./adsb";
import type { EventType, TrackingEventDraft } from "./evaluate";
import { isValidShape, type TrackingZone, type ZoneShape } from "./geo";

/** Même convention que lib/accountPrefs.ts : le fondateur (owner null) a son propre emplacement. */
export const trackingOwner = (owner: CloudOwner): string => owner ?? "_fondateur";

export const MAX_WATCHES = 40;
export const MAX_ZONES = 20;
const MAX_EVENTS = 100;

export interface Watch {
  id: string;
  kind: "aircraft" | "vessel";
  key: string;
  label: string;
  registration: string | null;
  callsign: string | null;
  typeCode: string | null;
  state: "seen" | "unseen" | null;
  lat: number | null;
  lon: number | null;
  alt: number | null;
  speed: number | null;
  heading: number | null;
  squawk: string | null;
  lastSeenAt: string | null;
  lastCheckedAt: string | null;
  zoneIds: string[];
}

export interface TrackingEvent {
  id: string;
  watchId: string | null;
  zoneId: string | null;
  type: EventType;
  message: string;
  lat: number | null;
  lon: number | null;
  createdAt: string;
  read: boolean;
}

interface WatchRow {
  id: string;
  kind: "aircraft" | "vessel";
  key: string;
  label: string;
  registration: string | null;
  callsign: string | null;
  type_code: string | null;
  last_state: "seen" | "unseen" | null;
  last_lat: number | null;
  last_lon: number | null;
  last_alt: number | null;
  last_speed: number | null;
  last_heading: number | null;
  last_squawk: string | null;
  last_seen_at: string | null;
  last_checked_at: string | null;
  last_zone_ids: unknown;
}

const WATCH_COLUMNS = "id, kind, key, label, registration, callsign, type_code, last_state, last_lat, last_lon, last_alt, last_speed, last_heading, last_squawk, last_seen_at, last_checked_at, last_zone_ids";

const toWatch = (row: WatchRow): Watch => ({
  id: row.id,
  kind: row.kind,
  key: row.key,
  label: row.label,
  registration: row.registration,
  callsign: row.callsign,
  typeCode: row.type_code,
  state: row.last_state,
  lat: row.last_lat,
  lon: row.last_lon,
  alt: row.last_alt,
  speed: row.last_speed,
  heading: row.last_heading,
  squawk: row.last_squawk,
  lastSeenAt: row.last_seen_at,
  lastCheckedAt: row.last_checked_at,
  zoneIds: Array.isArray(row.last_zone_ids) ? (row.last_zone_ids as unknown[]).filter((v): v is string => typeof v === "string") : [],
});

const db = () => getSupabaseAdmin();
const fail = (error: { message: string } | null): void => {
  if (error) throw new Error(error.message);
};

export async function listWatches(owner: string): Promise<Watch[]> {
  const { data, error } = await db().from("tr_watch").select(WATCH_COLUMNS).eq("owner", owner).order("created_at", { ascending: true });
  fail(error);
  return ((data ?? []) as unknown as WatchRow[]).map(toWatch);
}

/** Ajoute un avion à la watchlist (sans doublon). Renvoie null si la liste est pleine. */
export async function addAircraftWatch(owner: string, aircraft: TrackedAircraft): Promise<Watch | null> {
  const existing = await listWatches(owner);
  const same = existing.find((w) => w.kind === "aircraft" && w.key === aircraft.hex);
  if (same) return same;
  if (existing.length >= MAX_WATCHES) return null;
  const label = aircraft.registration || aircraft.callsign || aircraft.hex.toUpperCase();
  const { data, error } = await db()
    .from("tr_watch")
    .insert({
      owner,
      kind: "aircraft",
      key: aircraft.hex,
      label,
      registration: aircraft.registration,
      callsign: aircraft.callsign,
      type_code: aircraft.type,
      // Premier relevé : l'avion vient d'être vu, sa position sert de point de départ.
      last_state: "seen",
      last_lat: aircraft.lat,
      last_lon: aircraft.lon,
      last_alt: aircraft.altitude,
      last_speed: aircraft.speed,
      last_heading: aircraft.heading,
      last_squawk: aircraft.squawk,
      last_seen_at: new Date().toISOString(),
      last_checked_at: new Date().toISOString(),
    })
    .select(WATCH_COLUMNS)
    .single();
  fail(error);
  return toWatch(data as unknown as WatchRow);
}

export async function removeWatch(owner: string, id: string): Promise<void> {
  const { error } = await db().from("tr_watch").delete().eq("owner", owner).eq("id", id);
  fail(error);
}

export async function listZones(owner: string): Promise<TrackingZone[]> {
  const { data, error } = await db().from("tr_zone").select("id, name, shape_kind, shape").eq("owner", owner).order("created_at", { ascending: true });
  fail(error);
  return ((data ?? []) as { id: string; name: string; shape_kind: string; shape: unknown }[])
    .map((row) => ({ id: row.id, name: row.name, shape: { ...(row.shape as object), kind: row.shape_kind } as unknown }))
    .filter((zone): zone is TrackingZone => isValidShape(zone.shape));
}

/** Ajoute une zone. Renvoie null si la liste est pleine. */
export async function addZone(owner: string, name: string, shape: ZoneShape): Promise<TrackingZone | null> {
  if ((await listZones(owner)).length >= MAX_ZONES) return null;
  const { kind, ...rest } = shape;
  const { data, error } = await db().from("tr_zone").insert({ owner, name, shape_kind: kind, shape: rest }).select("id").single();
  fail(error);
  return { id: (data as { id: string }).id, name, shape };
}

export async function removeZone(owner: string, id: string): Promise<void> {
  const { error } = await db().from("tr_zone").delete().eq("owner", owner).eq("id", id);
  fail(error);
}

export async function listEvents(owner: string): Promise<TrackingEvent[]> {
  const { data, error } = await db().from("tr_event").select("id, watch_id, zone_id, type, message, lat, lon, created_at, read_at").eq("owner", owner).order("created_at", { ascending: false }).limit(MAX_EVENTS);
  fail(error);
  return ((data ?? []) as { id: string; watch_id: string | null; zone_id: string | null; type: EventType; message: string; lat: number | null; lon: number | null; created_at: string; read_at: string | null }[]).map((row) => ({
    id: row.id,
    watchId: row.watch_id,
    zoneId: row.zone_id,
    type: row.type,
    message: row.message,
    lat: row.lat,
    lon: row.lon,
    createdAt: row.created_at,
    read: row.read_at !== null,
  }));
}

export async function markEventsRead(owner: string): Promise<void> {
  const { error } = await db().from("tr_event").update({ read_at: new Date().toISOString() }).eq("owner", owner).is("read_at", null);
  fail(error);
}

export async function insertEvents(owner: string, watchId: string, drafts: readonly TrackingEventDraft[]): Promise<void> {
  if (drafts.length === 0) return;
  const { error } = await db().from("tr_event").insert(drafts.map((d) => ({ owner, watch_id: watchId, zone_id: d.zoneId, type: d.type, message: d.message, lat: d.lat, lon: d.lon })));
  fail(error);
}

/** Enregistre le résultat d'un contrôle. Sans relevé (avion muet), la dernière position connue est conservée. */
export async function saveCheck(
  watchId: string,
  result: { state: "seen" | "unseen"; zoneIds: string[]; reading: { lat: number; lon: number; alt: number | null; speed: number | null; heading: number | null; squawk: string | null } | null },
): Promise<void> {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { last_state: result.state, last_zone_ids: result.zoneIds, last_checked_at: now };
  if (result.reading) {
    Object.assign(patch, { last_lat: result.reading.lat, last_lon: result.reading.lon, last_alt: result.reading.alt, last_speed: result.reading.speed, last_heading: result.reading.heading, last_squawk: result.reading.squawk, last_seen_at: now });
  }
  const { error } = await db().from("tr_watch").update(patch).eq("id", watchId);
  fail(error);
}

/** Les propriétaires qui ont au moins un appareil à surveiller (pour le contrôle programmé). */
export async function listWatchOwners(): Promise<string[]> {
  const { data, error } = await db().from("tr_watch").select("owner");
  fail(error);
  return [...new Set(((data ?? []) as { owner: string }[]).map((row) => row.owner))];
}
