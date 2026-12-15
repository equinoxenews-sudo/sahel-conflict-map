"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { Circle, MapContainer, Marker, Polyline, Popup, ScaleControl, TileLayer, ZoomControl, useMap } from "react-leaflet";
import type { BoardEvent } from "@/lib/supervision/dashboard/fixtures";
import type { Area } from "@/lib/supervision/dashboard/geo";
import { GEONAMES_ATTRIBUTION } from "@/lib/supervision/geo/gazetteer";
import { located, shortSummary, type Basemap, type MapSpot } from "@/lib/supervision/workspace/workspace";
import { toMgrs } from "@/lib/geo/coordinates";
import { dossierHref } from "@/lib/espace";
import { ENTITY_TYPE_LABELS, type EntityType } from "@/lib/investigation/types";
import type { Place } from "@/lib/supervision/workspace/layers";
import styles from "./Workspace.module.css";

// Carte de l'espace de travail. Aucune position n'est inventée : un lieu précis à la ville près est un point, une région est un cercle
// en pointillés, et ce qui n'a pas de lieu n'est pas dessiné. Fonds Esri (usage non commercial tant qu'aucun compte Esri n'est ouvert).

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const CREDIT = "Fond de carte © Esri et ses fournisseurs";
/** Rayon dessiné pour un lieu connu seulement comme région : une indication, pas une limite. */
const ZONE_RADIUS_M = 30_000;
const dayFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const COLORS = { critique: "#d94a4a", importante: "#e87932", information: "#3d9be9" } as const;

/** Marges à laisser aux panneaux : gauche, haut, droite, bas (pixels). */
export type Insets = [number, number, number, number];

function Fit({ area, insets }: { area: Area | null; insets: Insets }) {
  const map = useMap();
  const [left, top, right, bottom] = insets;
  useEffect(() => {
    if (!area) return;
    const [west, south, east, north] = area.bbox;
    // Le pays est cadré dans la partie de la carte que les panneaux de départ laissent libre.
    map.fitBounds([[south, west], [north, east]], { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom], animate: false });
  }, [map, area, left, top, right, bottom]);
  return null;
}

function AutoResize() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

/** Ne zoome jamais : la carte glisse seulement si la bulle choisie est hors de la partie visible. */
function Reveal({ event, insets }: { event: BoardEvent | null; insets: Insets }) {
  const map = useMap();
  const [left, top, right, bottom] = insets;
  useEffect(() => {
    if (!event || !located(event)) return;
    map.panInside([event.lat, event.lon], { paddingTopLeft: [left + 20, top + 20], paddingBottomRight: [right + 20, bottom + 20] });
    return () => {
      map.stop();
    };
  }, [map, event, left, top, right, bottom]);
  return null;
}

/** « Montrer sur la carte » depuis la liste des couches : on glisse jusqu'au point, sans changer le zoom. */
function ShowPlace({ place, insets }: { place: Place | null; insets: Insets }) {
  const map = useMap();
  const [left, top, right, bottom] = insets;
  useEffect(() => {
    if (place) map.panInside([place.lat, place.lon], { paddingTopLeft: [left + 30, top + 30], paddingBottomRight: [right + 30, bottom + 30] });
  }, [map, place, left, top, right, bottom]);
  return null;
}

/** Losange : une entité d'un graph (or) ou une note (bleu clair), à ne pas confondre avec une information. */
const placeIcon = (place: Place, shown: boolean): L.DivIcon =>
  L.divIcon({ className: [styles.place, place.layer === "note" ? styles.placeNote : "", shown ? styles.placeShown : ""].join(" "), html: "<span></span>", iconSize: [16, 16], iconAnchor: [8, 8] });

// Les icônes sont gardées par forme : sans cela, chaque survol d'une fiche recréerait les centaines de repères de la carte.
const ICONS = new Map<string, L.DivIcon>();
function icon(spot: MapSpot, selected: boolean, hovered: boolean, fresh: boolean): L.DivIcon {
  const count = spot.events.length;
  const key = [count > 1 ? count : 0, spot.priority, spot.major ? 1 : 0, spot.zone ? 1 : 0, selected ? 1 : 0, hovered ? 1 : 0, fresh ? 1 : 0].join("|");
  const known = ICONS.get(key);
  if (known) return known;
  const html = `<span style="--c:${COLORS[spot.priority]}">${count > 1 ? count : ""}</span>`;
  // Choisi, survolé ou nouveau : anneau jaune qui clignote, comme sur le point choisi.
  const className = [styles.pin, spot.major ? styles.pinMajor : styles.pinMinor, spot.zone ? styles.pinZone : "", selected ? styles.pinSelected : "", hovered ? styles.pinHover : "", fresh ? styles.pinFresh : ""].join(" ");
  const box = spot.major ? (spot.priority === "critique" ? 26 : 22) : count > 1 ? 16 : 11;
  const made = L.divIcon({ className, html, iconSize: [box, box], iconAnchor: [box / 2, box / 2] });
  ICONS.set(key, made);
  return made;
}

export interface WorkspaceMapProps {
  area: Area | null;
  spots: MapSpot[];
  basemap: Basemap;
  selected: BoardEvent | null;
  /** Événement sur lequel centrer la carte (choisi dans une fiche). */
  focus: BoardEvent | null;
  onSelect: (event: BoardEvent) => void;
  onOpen: (event: BoardEvent) => void;
  insets: Insets;
  /** Entités et notes des dossiers à afficher. */
  places: Place[];
  shownPlace: Place | null;
  /** Fiche survolée dans « À la une » : son repère est mis en évidence. */
  hoverId: string | null;
  /** Instant (ms) à partir duquel une information est « nouvelle » : ses repères clignotent. */
  freshAfter: number;
}

export default function WorkspaceMap({ area, spots, basemap, selected, focus, onSelect, onOpen, insets, places, shownPlace, hoverId, freshAfter }: WorkspaceMapProps) {
  const markers = useRef(new Map<string, L.Marker>());
  const selectedKey = selected ? spots.find((spot) => spot.events.some((event) => event.id === selected.id))?.key : undefined;
  const hoverKey = hoverId ? spots.find((spot) => spot.events.some((event) => event.id === hoverId))?.key : undefined;
  const attribution = spots.some((spot) => spot.events.some((event) => event.geo)) ? `${CREDIT} · ${GEONAMES_ATTRIBUTION}` : CREDIT;
  return (
    <MapContainer center={[15, 0]} zoom={4} zoomControl={false} scrollWheelZoom maxZoom={18} className={styles.leaflet}>
      <AutoResize />
      <Fit area={area} insets={insets} />
      <Reveal event={focus} insets={insets} />
      <ShowPlace place={shownPlace} insets={insets} />
      <ZoomControl position="bottomright" />
      <ScaleControl position="bottomleft" imperial={false} />
      {basemap === "satellite" ? (
        <>
          <TileLayer key="img" attribution={attribution} url={`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`} maxNativeZoom={17} maxZoom={18} />
          <TileLayer key="roads" url={`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`} maxNativeZoom={17} maxZoom={18} opacity={0.7} />
          <TileLayer key="places" url={`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`} maxNativeZoom={13} maxZoom={18} />
        </>
      ) : (
        <>
          <TileLayer key="dark" attribution={attribution} url={`${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`} maxNativeZoom={16} maxZoom={18} />
          <TileLayer key="darkref" url={`${ESRI}/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`} maxNativeZoom={16} maxZoom={18} />
        </>
      )}
      {area ? <Polyline positions={area.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon] as [number, number]))} pathOptions={{ color: "#ffffff", weight: 2.5, opacity: 0.9 }} interactive={false} /> : null}
      {places.map((place) => (
        <Marker key={place.key} position={[place.lat, place.lon]} icon={placeIcon(place, shownPlace?.key === place.key)} zIndexOffset={2000} title={place.name}>
          <Popup className={styles.popup} maxWidth={280}>
            <strong>{place.name}</strong>
            <p>{place.layer === "note" ? "Note" : (ENTITY_TYPE_LABELS[place.type as EntityType] ?? "Entité")} · {place.dossierName}</p>
            <p>{toMgrs(place) ?? ""} · {place.lat.toFixed(5)}, {place.lon.toFixed(5)}</p>
            <span className={styles.popupLinks}>
              <a href={dossierHref(place.dossierId, "notes")} target="_blank" rel="noopener noreferrer">Notes du dossier ↗</a>
              <a href={dossierHref(place.dossierId, "graphe")} target="_blank" rel="noopener noreferrer">Graph ↗</a>
            </span>
          </Popup>
        </Marker>
      ))}
      {spots.filter((spot) => spot.zone).map((spot) => (
        <Circle key={`c${spot.key}`} center={[spot.lat, spot.lon]} radius={ZONE_RADIUS_M} pathOptions={{ color: COLORS[spot.priority], weight: 1.5, dashArray: "4 5", fillOpacity: 0.1 }} interactive={false} />
      ))}
      {spots.map((spot) => (
        <Marker
          key={spot.key}
          position={[spot.lat, spot.lon]}
          icon={icon(spot, spot.key === selectedKey, hoverKey === spot.key, spot.events.some((event) => Date.parse(event.at) >= freshAfter))}
          zIndexOffset={spot.key === selectedKey || hoverKey === spot.key ? 1000 : 0}
          title={spot.events[0].title}
          ref={(marker) => {
            if (marker) markers.current.set(spot.key, marker);
            else markers.current.delete(spot.key);
          }}
          eventHandlers={{ click: () => onSelect(spot.events[0]) }}
        >
          <Popup className={styles.popup} maxWidth={300}>
            <strong>{spot.events[0].place}</strong>
            {spot.zone ? <p>Région : position indicative, pas un point précis.</p> : null}
            <ul>
              {spot.events.slice(0, 6).map((event) => {
                const summary = shortSummary(event);
                return (
                  <li key={event.id}>
                    <b>{event.title}</b>
                    {summary ? <span>{summary}</span> : null}
                    <em>{dayFormat.format(new Date(event.at))}{event.domains?.[0] ? ` · ${event.domains[0]}` : ""}</em>
                    <span className={styles.popupLinks}>
                      {event.kind === "article" ? (
                        <a href={`/briefs/${event.id.slice(2)}`} target="_blank" rel="noopener noreferrer">Lire l&apos;article</a>
                      ) : event.url ? (
                        <a href={event.url} target="_blank" rel="noopener noreferrer">Ouvrir l&apos;article ↗</a>
                      ) : null}
                      <button type="button" onClick={() => onOpen(event)}>Détails</button>
                    </span>
                  </li>
                );
              })}
            </ul>
            {spot.events.length > 6 ? <p>et {spot.events.length - 6} autres au même endroit : voir « Toutes les infos ».</p> : null}
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
