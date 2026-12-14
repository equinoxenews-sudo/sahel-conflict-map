import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyInvestigationData, type InvestigationData } from "../lib/investigation/types";
import { collectPlaces, defaultLayers, parseLayers, toggle, visiblePlaces } from "../lib/supervision/workspace/layers";

const now = "2026-12-14T00:00:00Z";
const entity = (id: string, value?: string) => ({ id, dossierId: "d", type: "building" as const, name: id, aliases: [], notes: "", position: { x: 0, y: 0 }, createdAt: now, ...(value ? { attributes: [{ id: `${id}-a`, kind: "location" as const, value, status: "documented" as const }] } : {}) });
const note = (id: string, body: string, entityId?: string) => ({ id, dossierId: "d", title: id, body, claimType: "observed" as const, linkedSourceIds: [], linkedEntityIds: [], ...(entityId ? { entityId } : {}), createdAt: now, updatedAt: now });

const data: InvestigationData = {
  ...emptyInvestigationData(),
  dossiers: [{ id: "d", name: "BOA", description: "", createdAt: now, updatedAt: now }],
  entities: [entity("base", "31P EN 07790 65622"), entity("ville", "Kandi"), entity("sans")],
  notes: [note("fiche", "texte", "base"), note("libre", "vu à 11.45120, 3.07140 hier"), note("vide", "rien")],
};

test("couches : entités et notes qui ont une position ; les autres à placer, rien d'inventé", () => {
  const { places, unplaced } = collectPlaces(data);
  assert.deepEqual(places.map((place) => place.key), ["g:base", "n:fiche", "n:libre"]);
  assert.deepEqual(unplaced.map((entry) => entry.id), ["ville", "sans"]);
  assert.equal(places[0].dossierName, "BOA");
});

test("couches : éteintes au départ ; filtres par couche, dossier, type et élément", () => {
  const { places } = collectPlaces(data);
  assert.equal(visiblePlaces(places, defaultLayers()).length, 0);
  const on = { ...defaultLayers(), graph: true, note: true };
  assert.equal(visiblePlaces(places, on).length, 3);
  assert.deepEqual(visiblePlaces(places, { ...on, offTypes: ["building"] }).map((place) => place.key), ["n:libre"]);
  assert.equal(visiblePlaces(places, { ...on, offDossiers: ["d"] }).length, 0);
  assert.equal(visiblePlaces(places, { ...on, off: toggle([], "g:base") }).length, 2);
  assert.deepEqual(parseLayers("{abîmé"), defaultLayers());
  assert.deepEqual(parseLayers(JSON.stringify(on)), on);
});
