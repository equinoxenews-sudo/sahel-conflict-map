import assert from "node:assert/strict";
import { test } from "node:test";
import { findCoordinate, formatCoordinate, parseCoordinate, toMgrs, type GridFormat } from "../lib/geo/coordinates";

const close = (value: { lat: number; lon: number } | null, lat: number, lon: number, tolerance = 0.001) => {
  assert.ok(value, "coordonnée non lue");
  assert.ok(Math.abs(value.lat - lat) < tolerance && Math.abs(value.lon - lon) < tolerance, `${value.lat}, ${value.lon} au lieu de ${lat}, ${lon}`);
};

test("coordonnées : références connues en MGRS et UTM", () => {
  close(parseCoordinate("31U DQ 48251 11932"), 48.8582, 2.2945);
  close(parseCoordinate("31udq4825111932"), 48.8582, 2.2945);
  close(parseCoordinate("31U 448251 5411932"), 48.8582, 2.2945);
  // L'exemple de Nicolas : une base dans le nord du Bénin.
  close(parseCoordinate("31P EN 07790 65622"), 11.45, 3.07, 0.02);
});

test("coordonnées : décimales, degrés minutes secondes, virgules, hémisphères", () => {
  close(parseCoordinate("11.4512, 3.0714"), 11.4512, 3.0714);
  close(parseCoordinate("11,4512 3,0714"), 11.4512, 3.0714);
  close(parseCoordinate("N 11.4512 E 3.0714"), 11.4512, 3.0714);
  close(parseCoordinate("4.5 S, 15.3 O"), -4.5, -15.3);
  close(parseCoordinate("48°51'30\"N 2°17'40\"E"), 48.85833, 2.29444);
  close(parseCoordinate("https://www.google.com/maps/@11.4512,3.0714,17z"), 11.4512, 3.0714);
});

test("coordonnées : un nom de lieu ou un chiffre quelconque n'est jamais un point", () => {
  for (const text of ["Alfakouara, Bénin", "Bâtiment 3", "95, 200", "31P EN 0779 65622", "le 12.5 puis 3", ""]) assert.equal(parseCoordinate(text), null, text);
  assert.equal(findCoordinate("Bilan : 12, 45 blessés le 3.12"), null);
  close(findCoordinate("La base (31P EN 07790 65622) a été vue hier."), 11.45, 3.07, 0.02);
});

test("coordonnées : écrire puis relire redonne le même point, dans chaque grille et les deux hémisphères", () => {
  for (const [lat, lon] of [[11.4512, 3.0714], [-4.3217, 15.3125], [48.8582, 2.2945], [14.9, -23.5], [-33.9, 18.4]]) {
    for (const format of ["mgrs", "latlon", "dms", "utm"] as GridFormat[]) close(parseCoordinate(formatCoordinate({ lat, lon }, format)), lat, lon);
  }
  assert.match(toMgrs({ lat: 48.8582, lon: 2.2945 })!, /^31U DQ 482\d\d 119\d\d$/);
});
