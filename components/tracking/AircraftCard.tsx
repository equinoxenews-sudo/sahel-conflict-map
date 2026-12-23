"use client";

import { countryName, countryOfHex } from "@/lib/tracking/country";
import { ageLabel, emergencyOf, headingLabel } from "@/lib/tracking/squawk";
import AircraftThumb from "./AircraftThumb";
import styles from "./Tracking.module.css";
import type { MapAircraft } from "./types";

// Fiche d'un avion, ouverte au clic sur la carte : photo (ou drapeau), identité, pays, type, opérateur, altitude, vitesse, cap, code
// transpondeur (les codes d'urgence sont signalés), position, et l'action de suivi. Aucune donnée n'est inventée : un champ absent n'est pas affiché.
export default function AircraftCard({ aircraft, onToggleWatch, onCenter }: { aircraft: MapAircraft; onToggleWatch: (hex: string, watched: boolean) => void; onCenter: (lat: number, lon: number) => void }) {
  const { hex, label, info, watched } = aircraft;
  const iso2 = countryOfHex(hex);
  const emergency = emergencyOf(info.squawk);
  const heading = headingLabel(info.heading);
  const facts: [string, string][] = [
    ["Altitude", info.altitude !== null ? `${info.altitude.toLocaleString("fr-FR")} ft` : ""],
    ["Vitesse", info.speed !== null ? `${info.speed} kt` : ""],
    ["Cap", heading ?? ""],
    ["Transpondeur", info.squawk ?? ""],
    ["Code OACI", hex.toUpperCase()],
    ["Immatriculation", info.registration ?? ""],
    ["Indicatif", info.callsign ?? ""],
  ];
  const seen = info.unseen ? ageLabel(info.lastSeenAt) : null;
  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <AircraftThumb hex={hex} iso2={iso2} />
        <div className={styles.cardTitle}>
          <strong>{label}</strong>
          {iso2 ? (
            <span className={styles.country}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/flags/${iso2}.svg`} alt="" /> {countryName(iso2)}
            </span>
          ) : null}
          {info.type || info.description ? <span className={styles.line}>{[info.type, info.description].filter(Boolean).join(" · ")}</span> : null}
          {info.operator ? <span className={styles.line}>{info.operator}</span> : null}
        </div>
      </div>
      {emergency ? <p className={styles.cardAlert}>⚠ {emergency}</p> : null}
      {info.unseen ? <p className={styles.cardNote}>N&apos;émet plus : dernière position connue{seen ? ` (${seen})` : ""}.</p> : null}
      <dl className={styles.facts}>
        {facts
          .filter(([, value]) => value !== "")
          .map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <p className={styles.cardCoords}>
        {aircraft.lat.toFixed(3)}°, {aircraft.lon.toFixed(3)}° · données ADS-B de récepteurs bénévoles (adsb.fi, adsb.lol)
      </p>
      <div className={styles.cardActions}>
        <button className={watched ? styles.cardGhost : styles.cardPrimary} onClick={() => onToggleWatch(hex, watched)}>
          {watched ? "Retirer de ma watchlist" : "Suivre cet avion"}
        </button>
        <button className={styles.cardGhost} onClick={() => onCenter(aircraft.lat, aircraft.lon)}>
          Centrer
        </button>
      </div>
    </div>
  );
}
