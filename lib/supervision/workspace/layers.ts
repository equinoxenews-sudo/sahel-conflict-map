// Couches « Graphs » et « Notes » de la carte d'une Supervision : quelles entités et quelles notes ont une position.
// Pur, testé. Les données restent dans le navigateur : rien n'est envoyé au serveur.

import { findCoordinate, parseCoordinate, type Point } from "../../geo/coordinates";
import type { InvestigationData, InvestigationEntity } from "../../investigation/types";

export interface Place extends Point {
  /** « g:… » (entité d'un graph) ou « n:… » (note). */
  key: string;
  layer: "graph" | "note";
  name: string;
  /** Type de l'entité (celle de la note quand elle en a une) ; « note » pour une note libre. */
  type: string;
  dossierId: string;
  dossierName: string;
  /** La coordonnée telle qu'elle est écrite. */
  raw: string;
}

export interface LayerPrefs {
  graph: boolean;
  note: boolean;
  /** Dossiers, types et éléments décochés : tout ce qui n'est pas listé est affiché. */
  offDossiers: string[];
  offTypes: string[];
  off: string[];
}

export const defaultLayers = (): LayerPrefs => ({ graph: false, note: false, offDossiers: [], offTypes: [], off: [] });

export function parseLayers(text: string | null): LayerPrefs {
  const base = defaultLayers();
  if (!text) return base;
  try {
    const raw = JSON.parse(text) as Partial<LayerPrefs> | null;
    const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string").slice(0, 2000) : []);
    return { graph: raw?.graph === true, note: raw?.note === true, offDossiers: list(raw?.offDossiers), offTypes: list(raw?.offTypes), off: list(raw?.off) };
  } catch {
    return base;
  }
}

export const toggle = (list: readonly string[], value: string): string[] => (list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);

/** La première coordonnée « Lieu » lisible d'une entité. */
export function entityPosition(entity: InvestigationEntity): (Point & { raw: string }) | null {
  for (const attribute of entity.attributes ?? []) {
    if (attribute.kind !== "location") continue;
    const read = parseCoordinate(attribute.value);
    if (read) return { lat: read.lat, lon: read.lon, raw: attribute.value };
  }
  return null;
}

/** Tout ce qui a une position (avant filtres), et les entités de graph qui n'en ont pas. */
export function collectPlaces(data: InvestigationData): { places: Place[]; unplaced: InvestigationEntity[] } {
  const dossiers = new Map(data.dossiers.map((dossier) => [dossier.id, dossier.name]));
  const entities = new Map(data.entities.map((entity) => [entity.id, entity]));
  const places: Place[] = [];
  const unplaced: InvestigationEntity[] = [];
  for (const entity of data.entities) {
    const position = entityPosition(entity);
    if (!position) unplaced.push(entity);
    else places.push({ key: `g:${entity.id}`, layer: "graph", name: entity.name, type: entity.type, dossierId: entity.dossierId, dossierName: dossiers.get(entity.dossierId) ?? "", ...position });
  }
  for (const note of data.notes) {
    const linked = entities.get(note.entityId ?? note.attributeRef?.entityId ?? "") ?? note.linkedEntityIds.map((id) => entities.get(id)).find((entity) => entity && entityPosition(entity));
    let position = linked ? entityPosition(linked) : null;
    if (!position) {
      const found = findCoordinate(note.body);
      if (found) position = { lat: found.lat, lon: found.lon, raw: "" };
    }
    if (!position) continue;
    places.push({ key: `n:${note.id}`, layer: "note", name: note.title, type: linked?.type ?? "note", dossierId: note.dossierId, dossierName: dossiers.get(note.dossierId) ?? "", ...position });
  }
  return { places, unplaced };
}

export function visiblePlaces(places: readonly Place[], prefs: LayerPrefs): Place[] {
  return places.filter((place) => prefs[place.layer] && !prefs.offDossiers.includes(place.dossierId) && !prefs.offTypes.includes(place.type) && !prefs.off.includes(place.key));
}
