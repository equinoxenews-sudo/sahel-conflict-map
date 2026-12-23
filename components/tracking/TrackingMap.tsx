"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useState } from "react";
import { Circle, MapContainer, Marker, Popup, Rectangle, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { distanceKm, type TrackingZone, type ZoneShape } from "@/lib/tracking/geo";
import AircraftCard from "./AircraftCard";
import type { MapAircraft, MapAircraftKind } from "./types";

export type { MapAircraft, MapAircraftInfo, MapAircraftKind } from "./types";

// Carte du Tracking (Leaflet). Aucune position n'est inventée : seuls les appareils qui émettent sont dessinés. Fond Esri
// « gris foncé » (repose les yeux) + calque des noms de lieux ; usage non commercial tant qu'aucun compte Esri n'est ouvert,
// comme la carte de la Supervision. Les tuiles existent jusqu'au niveau 16 ; au-delà, la carte agrandit la dernière.
const TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const LABELS = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const CREDIT = "Fond de carte © Esri et ses fournisseurs";

export type DrawMode = "circle" | "rect" | null;

export interface TrackingMapProps {
  aircraft: MapAircraft[];
  zones: TrackingZone[];
  draw: DrawMode;
  focus: { lat: number; lon: number; nonce: number } | null;
  onDraw: (shape: ZoneShape) => void;
  /** Suivre ou ne plus suivre un appareil depuis sa fiche (watched = état actuel). */
  onToggleWatch: (hex: string, watched: boolean) => void;
  onCenter: (lat: number, lon: number) => void;
}

const COLORS: Record<MapAircraftKind, string> = { watch: "#e0b44c", flow: "#6aa8e8", result: "#58d68d" };
const iconCache = new Map<string, L.DivIcon>();

/** Flèche orientée selon le cap (arrondi à 10° pour garder un petit nombre d'icônes). */
function planeIcon(kind: MapAircraftKind, heading: number | null): L.DivIcon {
  const angle = heading === null ? 0 : Math.round(heading / 10) * 10;
  const key = `${kind}:${heading === null ? "n" : angle}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const size = kind === "flow" ? 16 : 22;
    const body = heading === null ? `<circle cx="12" cy="12" r="6" fill="${COLORS[kind]}" stroke="#f1f4f7" stroke-opacity="0.8" stroke-width="1.2"/>` : `<path d="M12 2 L19 21 L12 17 L5 21 Z" fill="${COLORS[kind]}" stroke="#f1f4f7" stroke-opacity="0.8" stroke-width="1.2" transform="rotate(${angle} 12 12)"/>`;
    icon = L.divIcon({ className: "", html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24">${body}</svg>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
    iconCache.set(key, icon);
  }
  return icon;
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

function FlyTo({ focus }: { focus: TrackingMapProps["focus"] }) {
  const map = useMap();
  useEffect(() => {
    if (focus) map.flyTo([focus.lat, focus.lon], Math.max(map.getZoom(), 7), { duration: 0.8 });
  }, [map, focus]);
  return null;
}

/** Tracé d'une zone : un premier clic fixe le centre (ou un coin), la souris montre l'aperçu, le second clic valide. */
function Drawer({ mode, onDraw }: { mode: DrawMode; onDraw: TrackingMapProps["onDraw"] }) {
  const [start, setStart] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  useMapEvents({
    click(event) {
      if (!mode) return;
      const point: [number, number] = [event.latlng.lat, event.latlng.lng];
      if (!start) {
        setStart(point);
        return;
      }
      if (mode === "circle") {
        const radiusKm = Math.min(2000, Math.max(1, Math.round(distanceKm(start, point))));
        onDraw({ kind: "circle", center: [Math.round(start[0] * 1e4) / 1e4, Math.round(start[1] * 1e4) / 1e4], radiusKm });
      } else {
        const south = Math.min(start[0], point[0]);
        const north = Math.max(start[0], point[0]);
        const west = Math.min(start[1], point[1]);
        const east = Math.max(start[1], point[1]);
        if (north - south > 0.01) onDraw({ kind: "rect", south, west, north, east });
      }
      setStart(null);
      setCursor(null);
    },
    mousemove(event) {
      if (mode && start) setCursor([event.latlng.lat, event.latlng.lng]);
    },
  });
  if (!mode || !start || !cursor) return null;
  const style = { color: "#58d68d", weight: 2, dashArray: "6 6", fillOpacity: 0.08 };
  if (mode === "circle") return <Circle center={start} radius={distanceKm(start, cursor) * 1000} pathOptions={style} />;
  return <Rectangle bounds={[start, cursor]} pathOptions={style} />;
}

export default function TrackingMap({ aircraft, zones, draw, focus, onDraw, onToggleWatch, onCenter }: TrackingMapProps) {
  return (
    <MapContainer center={[25, 15]} zoom={3} minZoom={2} maxZoom={18} worldCopyJump style={{ height: "100%", width: "100%", background: "#1b1d21", cursor: draw ? "crosshair" : undefined }}>
      <TileLayer url={TILES} attribution={CREDIT} maxNativeZoom={16} />
      <TileLayer url={LABELS} maxNativeZoom={16} zIndex={2} />
      <AutoResize />
      <FlyTo focus={focus} />
      {/* key : changer de forme (ou annuler) repart d'un tracé vierge. */}
      <Drawer key={draw ?? "off"} mode={draw} onDraw={onDraw} />
      {zones.map((zone) =>
        zone.shape.kind === "rect" ? (
          <Rectangle key={zone.id} bounds={[[zone.shape.south, zone.shape.west], [zone.shape.north, zone.shape.east]]} pathOptions={{ color: "#e0b44c", weight: 2, fillOpacity: 0.08 }}>
            <Tooltip permanent direction="center" className="trkZone">{zone.name}</Tooltip>
          </Rectangle>
        ) : (
          <Circle key={zone.id} center={zone.shape.center} radius={zone.shape.radiusKm * 1000} pathOptions={{ color: "#e0b44c", weight: 2, fillOpacity: 0.08 }}>
            <Tooltip permanent direction="center" className="trkZone">{zone.name}</Tooltip>
          </Circle>
        ),
      )}
      {aircraft.map((a) => (
        <Marker key={`${a.kind}:${a.hex}`} position={[a.lat, a.lon]} icon={planeIcon(a.kind, a.heading)} zIndexOffset={a.kind === "flow" ? 0 : 500} interactive={!draw}>
          {/* Appareil suivi : son nom reste affiché à côté de la flèche ; les autres au survol. Un clic ouvre la fiche. */}
          {a.kind === "watch" ? (
            <Tooltip permanent direction="right" offset={[12, 0]} className="trkWatchLabel">
              {a.label}
            </Tooltip>
          ) : (
            <Tooltip direction="top" className="trkTip">
              <strong>{a.label}</strong>
              <br />
              {a.detail}
            </Tooltip>
          )}
          <Popup className="trkPop" minWidth={268} maxWidth={300} autoPanPadding={[24, 24]}>
            <AircraftCard aircraft={a} onToggleWatch={onToggleWatch} onCenter={onCenter} />
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
