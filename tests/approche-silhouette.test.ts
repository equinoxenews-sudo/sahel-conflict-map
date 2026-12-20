import assert from "node:assert/strict";
import test from "node:test";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { silhouetteOf } from "../lib/approche/silhouette";

const square = (lon: number, lat: number, size: number) => [[lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat]];

test("la silhouette d'un polygone simple a un tracé fermé et des dimensions proportionnées", () => {
  const feature: Feature<Polygon> = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [square(0, 0, 10)] } };
  const out = silhouetteOf(feature);
  assert.ok(out);
  assert.match(out.path, /^M.*Z$/);
  assert.ok(Math.max(out.width, out.height) <= 100.1);
  assert.ok(out.width > 90 && out.height > 90, "un carré de 10° à l'équateur reste à peu près carré");
});

test("un territoire d'outre-mer éloigné n'écrase pas le massif principal", () => {
  const feature: Feature<MultiPolygon> = {
    type: "Feature",
    properties: {},
    geometry: { type: "MultiPolygon", coordinates: [[square(0, 40, 8)], [square(-60, 3, 3)], [square(55, -21, 2)]] },
  };
  const out = silhouetteOf(feature);
  assert.ok(out);
  assert.equal((out.path.match(/M/g) ?? []).length, 1, "seul le massif principal est dessiné");
  assert.ok(out.width > 60, "le massif principal occupe l'espace");
});

test("sans géométrie, pas de silhouette", () => {
  assert.equal(silhouetteOf(null), null);
  assert.equal(silhouetteOf({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [] } }), null);
});
