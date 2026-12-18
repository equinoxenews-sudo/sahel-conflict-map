// Géométrie du Tracking : distance, zones rondes et rectangulaires. Module pur, sans réseau (testé dans tests/tracking.test.ts).

export type ZoneShape =
  | { kind: "circle" | "place"; center: [number, number]; radiusKm: number }
  | { kind: "rect"; south: number; west: number; north: number; east: number };

export interface TrackingZone {
  id: string;
  name: string;
  shape: ZoneShape;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Distance à vol d'oiseau (km), formule de haversine. */
export function distanceKm(a: [number, number], b: [number, number]): number {
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function insideShape(point: [number, number], shape: ZoneShape): boolean {
  if (shape.kind === "rect") {
    const [lat, lon] = point;
    if (lat < shape.south || lat > shape.north) return false;
    // Rectangle à cheval sur la ligne de changement de date (ouest > est) : on prend le côté qui traverse ±180°.
    return shape.west <= shape.east ? lon >= shape.west && lon <= shape.east : lon >= shape.west || lon <= shape.east;
  }
  return distanceKm(point, shape.center) <= shape.radiusKm;
}

/** Identifiants des zones qui contiennent le point. */
export function zonesContaining(point: [number, number], zones: readonly TrackingZone[]): string[] {
  return zones.filter((zone) => insideShape(point, zone.shape)).map((zone) => zone.id);
}

/** Zone valide : coordonnées dans les bornes du globe, rayon de 1 à 2 000 km, rectangle non vide. */
export function isValidShape(value: unknown): value is ZoneShape {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  const lat = (n: unknown) => typeof n === "number" && n >= -90 && n <= 90;
  const lon = (n: unknown) => typeof n === "number" && n >= -180 && n <= 180;
  if (s.kind === "circle" || s.kind === "place") {
    const c = s.center;
    return Array.isArray(c) && c.length === 2 && lat(c[0]) && lon(c[1]) && typeof s.radiusKm === "number" && s.radiusKm >= 1 && s.radiusKm <= 2000;
  }
  if (s.kind === "rect") return lat(s.south) && lat(s.north) && lon(s.west) && lon(s.east) && (s.south as number) < (s.north as number);
  return false;
}
