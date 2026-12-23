// Codes transpondeur (« squawk ») d'urgence, universels : un avion qui en émet un signale une situation grave.
// Module pur, testé dans tests/tracking-card.test.ts.
const EMERGENCY: Record<string, string> = {
  "7500": "Détournement (code 7500)",
  "7600": "Panne radio (code 7600)",
  "7700": "Urgence générale (code 7700)",
};

/** Libellé du code d'urgence, ou null pour un code ordinaire. */
export function emergencyOf(squawk: string | null | undefined): string | null {
  return squawk ? (EMERGENCY[squawk.trim()] ?? null) : null;
}

const POINTS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];

/** Cap en degrés → « 130° SE ». */
export function headingLabel(heading: number | null | undefined): string | null {
  if (typeof heading !== "number" || !Number.isFinite(heading)) return null;
  const normalized = ((Math.round(heading) % 360) + 360) % 360;
  return `${normalized}° ${POINTS[Math.round(normalized / 45) % 8]}`;
}

/** Ancienneté d'un relevé en français : « à l'instant », « il y a 12 min », « il y a 3 h ». */
export function ageLabel(iso: string | null | undefined, now: number = Date.now()): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  if (minutes < 2) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `il y a ${hours} h` : `il y a ${Math.round(hours / 24)} j`;
}
