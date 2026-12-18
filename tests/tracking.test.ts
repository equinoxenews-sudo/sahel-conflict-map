import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidLookup, toAircraft } from "../lib/tracking/adsb";
import { searchAirports, type AirportRow } from "../lib/tracking/airports";
import { evaluate, MOVE_THRESHOLD_KM, type Previous, type Reading } from "../lib/tracking/evaluate";
import { distanceKm, insideShape, isValidShape, zonesContaining, type TrackingZone } from "../lib/tracking/geo";

const paris: [number, number] = [48.8566, 2.3522];
const reading = (lat: number, lon: number, squawk: string | null = null): Reading => ({ lat, lon, alt: 30000, speed: 450, heading: 90, squawk });
const zone = (id: string, shape: TrackingZone["shape"]): TrackingZone => ({ id, name: `Zone ${id}`, shape });
const seen = (lat: number, lon: number, zoneIds: string[] = [], squawk: string | null = null): Previous => ({ state: "seen", reading: { lat, lon }, squawk, zoneIds });

test("distance : Paris - Londres environ 344 km", () => {
  const d = distanceKm(paris, [51.5072, -0.1276]);
  assert.ok(d > 340 && d < 348, String(d));
});

test("zone ronde et rectangulaire, dont le rectangle à cheval sur 180°", () => {
  assert.equal(insideShape(paris, { kind: "circle", center: paris, radiusKm: 10 }), true);
  assert.equal(insideShape([49.5, 2.35], { kind: "circle", center: paris, radiusKm: 10 }), false);
  assert.equal(insideShape([10, 20], { kind: "rect", south: 0, west: 10, north: 20, east: 30 }), true);
  assert.equal(insideShape([10, 40], { kind: "rect", south: 0, west: 10, north: 20, east: 30 }), false);
  assert.equal(insideShape([0, -179], { kind: "rect", south: -10, west: 170, north: 10, east: -170 }), true);
  assert.equal(insideShape([0, 0], { kind: "rect", south: -10, west: 170, north: 10, east: -170 }), false);
});

test("zones invalides refusées", () => {
  assert.equal(isValidShape({ kind: "circle", center: [91, 0], radiusKm: 10 }), false);
  assert.equal(isValidShape({ kind: "circle", center: [0, 0], radiusKm: 0 }), false);
  assert.equal(isValidShape({ kind: "circle", center: [0, 0], radiusKm: 5000 }), false);
  assert.equal(isValidShape({ kind: "rect", south: 10, west: 0, north: 5, east: 20 }), false);
  assert.equal(isValidShape({ kind: "polygon" }), false);
  assert.equal(isValidShape(null), false);
  assert.equal(isValidShape({ kind: "place", center: [48, 2], radiusKm: 10 }), true);
});

test("évaluation : déplacement sous le seuil = aucune alerte, au-dessus = « nouvelle position »", () => {
  const small = evaluate("F-TEST", seen(48, 2), reading(48.05, 2.0), []);
  assert.equal(small.events.length, 0);
  const far = evaluate("F-TEST", seen(48, 2), reading(48 + (MOVE_THRESHOLD_KM + 5) / 111, 2), []);
  assert.deepEqual(far.events.map((e) => e.type), ["moved"]);
  assert.equal(far.state, "seen");
});

test("évaluation : disparition, réapparition, jamais vu", () => {
  const lost = evaluate("F-TEST", seen(48, 2), null, []);
  assert.deepEqual(lost.events.map((e) => e.type), ["lost"]);
  assert.equal(lost.state, "unseen");
  const again = evaluate("F-TEST", { state: "unseen", reading: { lat: 48, lon: 2 }, squawk: null, zoneIds: [] }, reading(48, 2), []);
  assert.deepEqual(again.events.map((e) => e.type), ["appeared"]);
  // Pas de signal depuis le début : aucune alerte.
  assert.equal(evaluate("F-TEST", { state: "unseen", reading: null, squawk: null, zoneIds: [] }, null, []).events.length, 0);
  assert.equal(evaluate("F-TEST", { state: null, reading: null, squawk: null, zoneIds: [] }, null, []).events.length, 0);
});

test("évaluation : entrée et sortie de zone, une seule alerte par changement", () => {
  const zones = [zone("a", { kind: "circle", center: [48, 2], radiusKm: 20 })];
  const entering = evaluate("F-TEST", seen(49, 2), reading(48, 2), zones);
  assert.ok(entering.events.some((e) => e.type === "enter" && e.zoneId === "a"));
  assert.deepEqual(entering.zoneIds, ["a"]);
  const staying = evaluate("F-TEST", seen(48, 2, ["a"]), reading(48.01, 2), zones);
  assert.equal(staying.events.length, 0);
  const leaving = evaluate("F-TEST", seen(48, 2, ["a"]), reading(49, 2), zones);
  assert.ok(leaving.events.some((e) => e.type === "exit" && e.zoneId === "a"));
  assert.deepEqual(zonesContaining([48, 2], zones), ["a"]);
});

test("évaluation : un avion qui disparaît puis revient dans la même zone n'est pas « entré » une 2e fois", () => {
  const zones = [zone("a", { kind: "circle", center: [48, 2], radiusKm: 20 })];
  const gone = evaluate("F-TEST", seen(48, 2, ["a"]), null, zones);
  assert.deepEqual(gone.zoneIds, ["a"]);
  const back = evaluate("F-TEST", { state: "unseen", reading: { lat: 48, lon: 2 }, squawk: null, zoneIds: gone.zoneIds }, reading(48, 2), zones);
  assert.deepEqual(back.events.map((e) => e.type), ["appeared"]);
});

test("évaluation : code d'urgence signalé une fois", () => {
  const first = evaluate("F-TEST", seen(48, 2, [], "1200"), reading(48, 2, "7700"), []);
  assert.ok(first.events.some((e) => e.type === "emergency"));
  const same = evaluate("F-TEST", seen(48, 2, [], "7700"), reading(48, 2, "7700"), []);
  assert.equal(same.events.length, 0);
});

test("recherche d'aéroports : code exact d'abord, accents ignorés, requête trop courte vide", () => {
  const rows: AirportRow[] = [
    ["LFPG", "CDG", "Paris Charles de Gaulle Airport", "Paris", "FR", 49.0097, 2.5479],
    ["LFPO", "ORY", "Paris Orly Airport", "Paris", "FR", 48.7233, 2.3794],
    ["LFLL", "LYS", "Lyon Saint-Exupéry Airport", "Lyon", "FR", 45.7256, 5.0811],
  ];
  assert.equal(searchAirports(rows, "cdg")[0][0], "LFPG");
  assert.equal(searchAirports(rows, "lfpo")[0][0], "LFPO");
  assert.deepEqual(searchAirports(rows, "paris").map((r) => r[0]), ["LFPG", "LFPO"]);
  assert.equal(searchAirports(rows, "exupery").length, 1);
  assert.equal(searchAirports(rows, "saint-exupéry").length, 1);
  assert.equal(searchAirports(rows, "p").length, 0);
});

test("analyse d'une réponse ADS-B et saisies de recherche", () => {
  const a = toAircraft({ hex: "AE0001", flight: "RCH123 ", r: "09-1234", t: "C17", lat: 10, lon: 20, alt_baro: "ground", gs: 12.4, track: 90.2, squawk: "1200" });
  assert.deepEqual(a, { hex: "ae0001", callsign: "RCH123", registration: "09-1234", type: "C17", description: null, operator: null, lat: 10, lon: 20, altitude: null, speed: 12, heading: 90, squawk: "1200" });
  assert.equal(toAircraft({ hex: "ae0001" }), null);
  assert.equal(isValidLookup("hex", "ae0001"), true);
  assert.equal(isValidLookup("hex", "ae000"), false);
  assert.equal(isValidLookup("callsign", "RCH/../x"), false);
  assert.equal(isValidLookup("reg", "F-GKXA"), true);
});
