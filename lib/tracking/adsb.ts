// Recherche et relevé d'avions par code OACI, immatriculation ou indicatif d'appel (ADS-B, sans clé). Deux réseaux de récepteurs
// bénévoles interrogés l'un après l'autre : si le premier refuse ou tarde, le second suffit (voir lib/layers/aircraft.ts).
// Les flux gratuits ne donnent que la position du moment, pas l'historique : un avion qui n'émet pas n'apparaît pas.
import { LAYER_FETCH_HEADERS } from "@/lib/layers/fetchHeaders";

const SOURCES = ["https://api.adsb.lol/v2", "https://opendata.adsb.fi/api/v2"];
const FETCH_TIMEOUT_MS = 8000;

export interface TrackedAircraft {
  hex: string;
  callsign: string | null;
  registration: string | null;
  /** Code de type OACI (« C17 »). */
  type: string | null;
  description: string | null;
  operator: string | null;
  lat: number;
  lon: number;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  squawk: string | null;
}

interface RawAircraft {
  hex?: string;
  flight?: string;
  r?: string;
  t?: string;
  desc?: string;
  ownOp?: string;
  lat?: number;
  lon?: number;
  alt_baro?: number | "ground";
  gs?: number;
  track?: number;
  squawk?: string;
}

export type LookupKind = "hex" | "callsign" | "reg";

/** Saisies acceptées dans l'adresse demandée au réseau : jamais de caractère libre. */
const VALID: Record<LookupKind, RegExp> = { hex: /^[0-9a-f]{6}$/i, callsign: /^[A-Za-z0-9]{2,8}$/, reg: /^[A-Za-z0-9-]{2,10}$/ };
export const isValidLookup = (kind: LookupKind, value: string) => VALID[kind].test(value);

export function toAircraft(raw: RawAircraft): TrackedAircraft | null {
  if (typeof raw.hex !== "string" || typeof raw.lat !== "number" || typeof raw.lon !== "number") return null;
  return {
    hex: raw.hex.toLowerCase(),
    callsign: raw.flight?.trim() || null,
    registration: raw.r ?? null,
    type: raw.t ?? null,
    description: raw.desc ?? null,
    operator: raw.ownOp ?? null,
    lat: raw.lat,
    lon: raw.lon,
    altitude: typeof raw.alt_baro === "number" ? raw.alt_baro : null,
    speed: typeof raw.gs === "number" ? Math.round(raw.gs) : null,
    heading: typeof raw.track === "number" ? Math.round(raw.track) : null,
    squawk: raw.squawk ?? null,
  };
}

async function load(url: string): Promise<RawAircraft[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: LAYER_FETCH_HEADERS, cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { ac?: RawAircraft[] };
    return data.ac ?? [];
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cherche un ou plusieurs appareils. reachable = false quand AUCUN réseau n'a répondu : on ne confond pas
 * « l'appareil n'émet pas » avec « on n'a pas pu regarder » (une panne ne doit jamais déclencher « n'émet plus »).
 */
export async function lookupAircraft(kind: LookupKind, value: string): Promise<{ aircraft: TrackedAircraft[]; reachable: boolean }> {
  if (!isValidLookup(kind, value)) return { aircraft: [], reachable: true };
  for (const base of SOURCES) {
    const raw = await load(`${base}/${kind}/${encodeURIComponent(value)}`);
    if (raw === null) continue;
    const aircraft = raw.map(toAircraft).filter((a): a is TrackedAircraft => a !== null);
    // Réponse vide : on essaie quand même l'autre réseau (couverture différente) avant de conclure.
    if (aircraft.length > 0) return { aircraft, reachable: true };
    const second = SOURCES.find((s) => s !== base);
    if (!second) return { aircraft, reachable: true };
    const rawSecond = await load(`${second}/${kind}/${encodeURIComponent(value)}`);
    // Un réseau a répondu « rien », l'autre n'a pas répondu : on ne peut pas conclure que l'appareil n'émet pas.
    if (rawSecond === null) return { aircraft: [], reachable: false };
    return { aircraft: rawSecond.map(toAircraft).filter((a): a is TrackedAircraft => a !== null), reachable: true };
  }
  return { aircraft: [], reachable: false };
}

/** Recherche libre : code OACI (6 caractères hexadécimaux), immatriculation ou indicatif d'appel. Dédoublonné par code OACI. */
export async function searchAircraft(query: string): Promise<{ aircraft: TrackedAircraft[]; reachable: boolean }> {
  const q = query.trim();
  const kinds: LookupKind[] = isValidLookup("hex", q) ? ["hex", "callsign"] : ["reg", "callsign"];
  const found = new Map<string, TrackedAircraft>();
  let reachable = false;
  for (const kind of kinds) {
    const result = await lookupAircraft(kind, q);
    reachable ||= result.reachable;
    for (const a of result.aircraft) found.set(a.hex, a);
  }
  return { aircraft: [...found.values()].slice(0, 20), reachable };
}
