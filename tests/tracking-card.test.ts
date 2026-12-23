import assert from "node:assert/strict";
import test from "node:test";
import { positionOf } from "../lib/layers/aircraft";
import { ageLabel, emergencyOf, headingLabel } from "../lib/tracking/squawk";

test("codes d'urgence : 7500, 7600, 7700 signalés, les autres non", () => {
  assert.match(emergencyOf("7700") ?? "", /Urgence générale/);
  assert.match(emergencyOf("7500") ?? "", /Détournement/);
  assert.match(emergencyOf(" 7600 ") ?? "", /Panne radio/);
  assert.equal(emergencyOf("2761"), null);
  assert.equal(emergencyOf(null), null);
});

test("cap : degrés et point cardinal, valeurs hors plage ramenées sur 0-359", () => {
  assert.equal(headingLabel(130.96), "131° SE");
  assert.equal(headingLabel(0), "0° N");
  assert.equal(headingLabel(359.6), "0° N");
  assert.equal(headingLabel(-90), "270° O");
  assert.equal(headingLabel(null), null);
});

test("ancienneté d'un relevé", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(ageLabel("2026-12-22T11:59:30Z", now), "à l'instant");
  assert.equal(ageLabel("2026-12-22T11:48:00Z", now), "il y a 12 min");
  assert.equal(ageLabel("2026-12-22T09:00:00Z", now), "il y a 3 h");
  assert.equal(ageLabel("2026-12-18T12:00:00Z", now), "il y a 4 j");
  assert.equal(ageLabel(null, now), null);
  assert.equal(ageLabel("pas une date", now), null);
});

test("avions militaires : position en direct, à défaut la dernière connue, sinon rien", () => {
  assert.deepEqual(positionOf({ lat: 40.1, lon: -3.2 }), { lat: 40.1, lon: -3.2 });
  assert.deepEqual(positionOf({ lastPosition: { lat: 41, lon: 2 } }), { lat: 41, lon: 2 });
  assert.deepEqual(positionOf({ lat: 40.1, lon: -3.2, lastPosition: { lat: 1, lon: 1 } }), { lat: 40.1, lon: -3.2 }, "le direct l'emporte");
  assert.equal(positionOf({}), null, "mode S seul : aucune position, l'appareil ne peut pas être placé");
  assert.equal(positionOf({ lastPosition: { lat: 41 } }), null);
});
