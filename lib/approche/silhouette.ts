import type { Feature, MultiPolygon, Polygon, Position } from "geojson";

// Silhouette d'un pays pour l'en-tête d'une fiche sans photographie libre de droits : le contour tiré du fond de carte du site,
// dessiné en SVG. Aucune image externe, aucun droit à vérifier ; remplace le pictogramme vide.

export interface Silhouette {
  /** Tracé SVG (remplissage « evenodd » : les trous des polygones sont respectés). */
  path: string;
  width: number;
  height: number;
}

/** Les territoires éloignés du massif principal (outre-mer) sont ignorés : ils rendraient le pays minuscule. */
const MAX_DISTANCE_DEGREES = 15;
const TARGET_SIZE = 100;
const MIN_STEP = 0.12;

type Ring = Position[];

function bounds(ring: Ring) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLon, maxLon, minLat, maxLat };
}

export function silhouetteOf(feature: Feature<Polygon | MultiPolygon> | null | undefined): Silhouette | null {
  const geometry = feature?.geometry;
  if (!geometry) return null;
  const polygons: Ring[][] = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const usable = polygons.filter((polygon) => polygon[0] && polygon[0].length >= 4);
  if (usable.length === 0) return null;

  const measured = usable.map((polygon) => {
    const box = bounds(polygon[0]);
    return { polygon, box, area: (box.maxLon - box.minLon) * (box.maxLat - box.minLat), lon: (box.minLon + box.maxLon) / 2, lat: (box.minLat + box.maxLat) / 2 };
  });
  const main = measured.reduce((best, item) => (item.area > best.area ? item : best));
  const kept = measured.filter((item) => Math.abs(item.lon - main.lon) <= MAX_DISTANCE_DEGREES && Math.abs(item.lat - main.lat) <= MAX_DISTANCE_DEGREES);

  const minLon = Math.min(...kept.map((item) => item.box.minLon));
  const maxLon = Math.max(...kept.map((item) => item.box.maxLon));
  const minLat = Math.min(...kept.map((item) => item.box.minLat));
  const maxLat = Math.max(...kept.map((item) => item.box.maxLat));
  const xScale = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = (maxLon - minLon) * xScale;
  const spanY = maxLat - minLat;
  if (!(spanX > 0) || !(spanY > 0)) return null;
  const scale = TARGET_SIZE / Math.max(spanX, spanY);

  const commands: string[] = [];
  for (const { polygon } of kept) {
    for (const ring of polygon) {
      let last: [number, number] | null = null;
      const points: string[] = [];
      for (const [lon, lat] of ring) {
        const x = (lon - minLon) * xScale * scale;
        const y = (maxLat - lat) * scale;
        if (last && Math.hypot(x - last[0], y - last[1]) < MIN_STEP) continue;
        last = [x, y];
        points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
      }
      if (points.length >= 3) commands.push(`M${points.join("L")}Z`);
    }
  }
  if (commands.length === 0) return null;
  return { path: commands.join(""), width: Number((spanX * scale).toFixed(1)), height: Number((spanY * scale).toFixed(1)) };
}
