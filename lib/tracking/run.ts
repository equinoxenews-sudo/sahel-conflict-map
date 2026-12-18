// Contrôle de la watchlist : un relevé par appareil, comparé au précédent (lib/tracking/evaluate.ts), alertes enregistrées.
// Aucun appel IA. Appelé par le contrôle programmé (3 fois par jour) et par le bouton « Vérifier maintenant ».
import { lookupAircraft } from "./adsb";
import { evaluate } from "./evaluate";
import { insertEvents, listWatchOwners, listWatches, listZones, saveCheck } from "./store";

/** Pause entre deux appareils : les réseaux gratuits limitent le rythme (adsb.fi : environ 1 requête par seconde). */
const PAUSE_MS = 600;
/** Le temps d'une exécution est borné (maxDuration des routes) : au-delà, le reste attend le prochain passage. */
const BUDGET_MS = 45_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface CheckReport {
  checked: number;
  events: number;
  /** Appareils laissés pour le prochain passage (temps écoulé) ou non relevés (réseaux injoignables). */
  skipped: number;
}

export async function checkOwner(owner: string): Promise<CheckReport> {
  const started = Date.now();
  const [watches, zones] = await Promise.all([listWatches(owner), listZones(owner)]);
  const report: CheckReport = { checked: 0, events: 0, skipped: 0 };
  for (const watch of watches) {
    if (watch.kind !== "aircraft") continue;
    if (Date.now() - started > BUDGET_MS) {
      report.skipped++;
      continue;
    }
    const { aircraft, reachable } = await lookupAircraft("hex", watch.key);
    // Réseaux injoignables : on ne conclut rien (jamais de fausse alerte « n'émet plus »).
    if (!reachable) {
      report.skipped++;
      continue;
    }
    const now = aircraft[0] ?? null;
    const result = evaluate(
      watch.label,
      { state: watch.state, reading: watch.lat !== null && watch.lon !== null ? { lat: watch.lat, lon: watch.lon } : null, squawk: watch.squawk, zoneIds: watch.zoneIds },
      now ? { lat: now.lat, lon: now.lon, alt: now.altitude, speed: now.speed, heading: now.heading, squawk: now.squawk } : null,
      zones,
    );
    await insertEvents(owner, watch.id, result.events);
    await saveCheck(watch.id, { state: result.state, zoneIds: result.zoneIds, reading: now ? { lat: now.lat, lon: now.lon, alt: now.altitude, speed: now.speed, heading: now.heading, squawk: now.squawk } : null });
    report.checked++;
    report.events += result.events.length;
    await sleep(PAUSE_MS);
  }
  return report;
}

/** Contrôle programmé : tous les propriétaires qui ont une watchlist. Un propriétaire en échec n'arrête pas les autres. */
export async function checkAll(): Promise<{ owners: number; checked: number; events: number; failed: number }> {
  const owners = await listWatchOwners();
  const total = { owners: owners.length, checked: 0, events: 0, failed: 0 };
  for (const owner of owners) {
    try {
      const report = await checkOwner(owner);
      total.checked += report.checked;
      total.events += report.events;
    } catch (error) {
      total.failed++;
      console.error(`Contrôle Tracking impossible (${owner === "_fondateur" ? "fondateur" : "compte"}) : ${error instanceof Error ? error.message.slice(0, 200) : "erreur"}`);
    }
  }
  return total;
}
