// Règles d'alerte du Tracking : on compare le relevé précédent d'un appareil au relevé du moment. Module pur : pas de réseau,
// pas d'IA, aucun coût. Testé dans tests/tracking.test.ts.
import { distanceKm, zonesContaining, type TrackingZone } from "./geo";

/** Déplacement minimal (km) entre deux relevés pour signaler une « nouvelle position » : en dessous, ce serait du bruit. */
export const MOVE_THRESHOLD_KM = 10;
const EMERGENCY_SQUAWKS: Record<string, string> = { "7500": "détournement", "7600": "panne radio", "7700": "urgence générale" };

export interface Reading {
  lat: number;
  lon: number;
  alt: number | null;
  speed: number | null;
  heading: number | null;
  squawk: string | null;
}

/** Ce qu'on sait du dernier contrôle (null : jamais contrôlé). */
export interface Previous {
  state: "seen" | "unseen" | null;
  reading: Pick<Reading, "lat" | "lon"> | null;
  squawk: string | null;
  zoneIds: string[];
}

export type EventType = "moved" | "enter" | "exit" | "appeared" | "lost" | "emergency";

export interface TrackingEventDraft {
  type: EventType;
  zoneId: string | null;
  message: string;
  lat: number | null;
  lon: number | null;
}

export interface Evaluation {
  events: TrackingEventDraft[];
  state: "seen" | "unseen";
  zoneIds: string[];
}

/**
 * @param label nom affiché de l'appareil (immatriculation ou indicatif).
 * @param now relevé du moment ; null si l'appareil n'émet pas (ou plus) sur le réseau.
 */
export function evaluate(label: string, previous: Previous, now: Reading | null, zones: readonly TrackingZone[]): Evaluation {
  const events: TrackingEventDraft[] = [];
  if (!now) {
    // Premier contrôle sans signal : rien à signaler. Perte de signal seulement si on l'avait vu.
    if (previous.state === "seen") {
      events.push({ type: "lost", zoneId: null, message: `${label} n'émet plus (atterri, transpondeur coupé ou hors de portée des récepteurs).`, lat: previous.reading?.lat ?? null, lon: previous.reading?.lon ?? null });
    }
    // Un appareil qui disparaît garde ses dernières zones : s'il réapparaît dans la même, ce n'est pas une nouvelle entrée.
    return { events, state: "unseen", zoneIds: previous.zoneIds };
  }

  const point: [number, number] = [now.lat, now.lon];
  const zoneIds = zonesContaining(point, zones);
  const zoneName = (id: string) => zones.find((z) => z.id === id)?.name ?? "zone";

  if (previous.state === "unseen") {
    events.push({ type: "appeared", zoneId: null, message: `${label} émet de nouveau.`, lat: now.lat, lon: now.lon });
  } else if (previous.state === "seen" && previous.reading) {
    const moved = distanceKm([previous.reading.lat, previous.reading.lon], point);
    if (moved >= MOVE_THRESHOLD_KM) {
      events.push({ type: "moved", zoneId: null, message: `${label} a changé de position (environ ${Math.round(moved)} km depuis le dernier contrôle).`, lat: now.lat, lon: now.lon });
    }
  }

  // Zones : au tout premier contrôle, un appareil déjà dans une zone est signalé comme « entré » (c'est l'information utile,
  // même si on ignore depuis quand il y est).
  for (const id of zoneIds) if (!previous.zoneIds.includes(id)) events.push({ type: "enter", zoneId: id, message: `${label} est entré dans « ${zoneName(id)} ».`, lat: now.lat, lon: now.lon });
  for (const id of previous.zoneIds) if (!zoneIds.includes(id) && zones.some((z) => z.id === id)) events.push({ type: "exit", zoneId: id, message: `${label} est sorti de « ${zoneName(id)} ».`, lat: now.lat, lon: now.lon });

  const emergency = now.squawk ? EMERGENCY_SQUAWKS[now.squawk] : undefined;
  if (emergency && now.squawk !== previous.squawk) {
    events.push({ type: "emergency", zoneId: null, message: `${label} émet le code d'urgence ${now.squawk} (${emergency}).`, lat: now.lat, lon: now.lon });
  }

  return { events, state: "seen", zoneIds };
}
