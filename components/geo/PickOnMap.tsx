"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MapContainer, Marker, ScaleControl, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { COUNTRY_CODES } from "@/lib/countryCodes";
import { extractArea } from "@/lib/supervision/dashboard/geo";
import { parseCoordinate, toMgrs, type Point } from "@/lib/geo/coordinates";
import styles from "./PickOnMap.module.css";

// « Placer sur la carte » : un clic pose le point ; on peut aussi coller une coordonnée. À charger sans rendu serveur.

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const pin = L.divIcon({ className: styles.pin, html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] });

function Clicks({ onPick }: { onPick: (point: Point) => void }) {
  useMapEvents({ click: (event) => onPick({ lat: event.latlng.lat, lon: event.latlng.wrap().lng }) });
  return null;
}

/** Cadre de départ : le point déjà connu, sinon le pays indiqué. */
function Start({ initial, countryIso2, target }: { initial: Point | null; countryIso2?: string; target: Point | null }) {
  const map = useMap();
  useEffect(() => {
    if (initial) return;
    const iso3 = COUNTRY_CODES.find((entry) => entry.iso2 === countryIso2?.toUpperCase())?.iso3;
    if (!iso3) return;
    let cancelled = false;
    fetch(`/data/borders/${iso3}.json`)
      .then((response) => (response.ok ? response.json() : null))
      .then((file) => {
        const area = file ? extractArea(file, [iso3], Infinity) : null;
        if (cancelled || !area) return;
        const [west, south, east, north] = area.bbox;
        map.fitBounds([[south, west], [north, east]], { animate: false });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [map, initial, countryIso2]);
  useEffect(() => {
    if (target) map.setView([target.lat, target.lon], Math.max(map.getZoom(), 15), { animate: false });
  }, [map, target]);
  return null;
}

export default function PickOnMap({ title, initial, countryIso2, onCancel, onPick }: { title: string; initial: Point | null; countryIso2?: string; onCancel: () => void; onPick: (point: Point) => void }) {
  const [point, setPoint] = useState<Point | null>(initial);
  const [target, setTarget] = useState<Point | null>(null);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  const read = (value: string) => {
    setTyped(value);
    const found = parseCoordinate(value);
    if (found) {
      setPoint(found);
      setTarget(found);
    }
  };

  return createPortal(
    <div className={styles.back} role="dialog" aria-modal="true" aria-label={`Placer sur la carte : ${title}`} onMouseUp={(event) => event.stopPropagation()}>
      <div className={styles.box}>
        <header className={styles.head}>
          <strong>Placer sur la carte · {title}</strong>
          <button type="button" onClick={onCancel} aria-label="Fermer">✕</button>
        </header>
        <input
          className={styles.search}
          value={typed}
          onChange={(event) => read(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
          placeholder="Colle une coordonnée pour t'y rendre (MGRS, latitude/longitude…), puis ajuste d'un clic"
          aria-label="Aller à une coordonnée"
        />
        <div className={styles.map}>
          <MapContainer center={initial ? [initial.lat, initial.lon] : [9, 10]} zoom={initial ? 16 : 4} scrollWheelZoom maxZoom={18} className={styles.leaflet}>
            <Start initial={initial} countryIso2={countryIso2} target={target} />
            <Clicks onPick={setPoint} />
            <ScaleControl position="bottomleft" imperial={false} />
            <TileLayer attribution="Fond de carte © Esri et ses fournisseurs" url={`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`} maxNativeZoom={17} maxZoom={18} />
            <TileLayer url={`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`} maxNativeZoom={13} maxZoom={18} />
            {point ? <Marker position={[point.lat, point.lon]} icon={pin} draggable eventHandlers={{ dragend: (event) => setPoint({ lat: event.target.getLatLng().lat, lon: event.target.getLatLng().lng }) }} /> : null}
          </MapContainer>
        </div>
        <footer className={styles.foot}>
          <span>{point ? `${toMgrs(point) ?? ""} · ${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}` : "Clique sur la carte à l'emplacement exact."}</span>
          <button type="button" className={styles.cancel} onClick={onCancel}>Annuler</button>
          <button type="button" className={styles.ok} disabled={!point} onClick={() => point && onPick(point)}>Valider ce point</button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
