"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { Circle, MapContainer, Marker, Polyline, Popup, ScaleControl, TileLayer, ZoomControl, useMap } from "react-leaflet";
import type { BoardEvent } from "@/lib/supervision/dashboard/fixtures";
import type { Area } from "@/lib/supervision/dashboard/geo";
import { GEONAMES_ATTRIBUTION } from "@/lib/supervision/geo/gazetteer";
import { located, type Basemap, type MapSpot } from "@/lib/supervision/workspace/workspace";
import styles from "./Workspace.module.css";

// Carte de l'espace de travail. Aucune position n'est inventée : un lieu précis à la ville près est un point, une région est un cercle
// en pointillés, et ce qui n'a pas de lieu n'est pas dessiné. Fonds Esri (usage non commercial tant qu'aucun compte Esri n'est ouvert).

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const CREDIT = "Fond de carte © Esri et ses fournisseurs";
/** Rayon dessiné pour un lieu connu seulement comme région : une indication, pas une limite. */
const ZONE_RADIUS_M = 30_000;
const COLORS = { critique: "#d94a4a", importante: "#e87932", information: "#3d9be9" } as const;

function Fit({ area }: { area: Area | null }) {
  const map = useMap();
  useEffect(() => {
    if (!area) return;
    const [west, south, east, north] = area.bbox;
    map.fitBounds([[south, west], [north, east]], { padding: [20, 20] });
  }, [map, area]);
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

/** Centre la carte sur l'événement choisi, sans zoomer plus près que ce que sa position permet. */
function FlyTo({ event }: { event: BoardEvent | null }) {
  const map = useMap();
  useEffect(() => {
    if (!event || !located(event)) return;
    const zoom = event.geo?.precision === "zone" ? 8 : 11;
    map.flyTo([event.lat, event.lon], Math.max(map.getZoom(), zoom), { duration: 0.8 });
  }, [map, event]);
  return null;
}

function icon(spot: MapSpot, selected: boolean): L.DivIcon {
  const size = spot.priority === "critique" ? 20 : spot.priority === "importante" ? 17 : 14;
  const count = spot.events.length;
  const html = `<span style="--c:${COLORS[spot.priority]}">${count > 1 ? count : ""}</span>`;
  const className = [styles.pin, spot.zone ? styles.pinZone : "", selected ? styles.pinSelected : ""].join(" ");
  const box = count > 1 ? Math.max(size, 20) : size;
  return L.divIcon({ className, html, iconSize: [box, box], iconAnchor: [box / 2, box / 2] });
}

export interface WorkspaceMapProps {
  area: Area | null;
  spots: MapSpot[];
  basemap: Basemap;
  selected: BoardEvent | null;
  onSelect: (event: BoardEvent) => void;
  onOpen: (event: BoardEvent) => void;
}

export default function WorkspaceMap({ area, spots, basemap, selected, onSelect, onOpen }: WorkspaceMapProps) {
  const markers = useRef(new Map<string, L.Marker>());
  const selectedKey = selected ? spots.find((spot) => spot.events.some((event) => event.id === selected.id))?.key : undefined;
  const attribution = spots.some((spot) => spot.events.some((event) => event.geo)) ? `${CREDIT} · ${GEONAMES_ATTRIBUTION}` : CREDIT;
  return (
    <MapContainer center={[15, 0]} zoom={4} zoomControl={false} scrollWheelZoom maxZoom={18} className={styles.leaflet}>
      <AutoResize />
      <Fit area={area} />
      <FlyTo event={selected} />
      <ZoomControl position="topright" />
      <ScaleControl position="bottomright" imperial={false} />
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
      {area ? <Polyline positions={area.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon] as [number, number]))} pathOptions={{ color: "#e0b44c", weight: 1.5, opacity: 0.75 }} interactive={false} /> : null}
      {spots.filter((spot) => spot.zone).map((spot) => (
        <Circle key={`c${spot.key}`} center={[spot.lat, spot.lon]} radius={ZONE_RADIUS_M} pathOptions={{ color: COLORS[spot.priority], weight: 1.5, dashArray: "4 5", fillOpacity: 0.1 }} interactive={false} />
      ))}
      {spots.map((spot) => (
        <Marker
          key={spot.key}
          position={[spot.lat, spot.lon]}
          icon={icon(spot, spot.key === selectedKey)}
          zIndexOffset={spot.key === selectedKey ? 1000 : 0}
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
              {spot.events.slice(0, 8).map((event) => (
                <li key={event.id}>
                  <button type="button" onClick={() => onOpen(event)}>{event.title}</button>
                </li>
              ))}
            </ul>
            {spot.events.length > 8 ? <p>et {spot.events.length - 8} autres, dans le bandeau.</p> : null}
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
