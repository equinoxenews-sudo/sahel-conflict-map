"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { GRID_EXAMPLES, GRID_LABELS, formatCoordinate, parseCoordinate, type GridFormat } from "@/lib/geo/coordinates";
import styles from "./AttributesEditor.module.css";

// Coordonnée d'un lieu : choix de la grille, lecture automatique de ce qui est saisi, et « Placer sur la carte ».
const PickOnMap = dynamic(() => import("@/components/geo/PickOnMap"), { ssr: false });

export default function LocationField({ value, countryIso2, onChange }: { value: string; countryIso2?: string; onChange: (value: string) => void }) {
  const read = parseCoordinate(value);
  const [chosen, setChosen] = useState<GridFormat | "">("");
  const [picking, setPicking] = useState(false);
  const grid: GridFormat | "" = chosen || read?.format || "";

  return (
    <>
      <div className={styles.row}>
        <select
          className={styles.control}
          value={grid}
          aria-label="Grille de coordonnées"
          onChange={(event) => {
            const next = event.target.value as GridFormat | "";
            setChosen(next);
            // Une coordonnée déjà lisible est réécrite dans la grille choisie.
            if (next && read) onChange(formatCoordinate(read, next));
          }}
        >
          <option value="">Grille : automatique</option>
          {(Object.keys(GRID_LABELS) as GridFormat[]).map((key) => (
            <option key={key} value={key}>{GRID_LABELS[key]}</option>
          ))}
        </select>
        <input className={`${styles.control} ${styles.grow}`} value={value} onChange={(event) => onChange(event.target.value)} placeholder={grid ? GRID_EXAMPLES[grid] : "Coordonnée (toute forme) ou nom de lieu"} aria-label="Valeur" />
      </div>
      <div className={styles.row}>
        <button type="button" className={styles.add} onClick={() => setPicking(true)}>⌖ Placer sur la carte</button>
        <span className={styles.read}>
          {read ? `Lu en ${GRID_LABELS[read.format]} : ${read.lat.toFixed(5)}, ${read.lon.toFixed(5)}` : value.trim() ? "Pas de coordonnée lue : ce lieu ne sera pas affiché sur la carte." : ""}
        </span>
      </div>
      {picking ? (
        <PickOnMap
          title={value || "nouveau lieu"}
          initial={read}
          countryIso2={countryIso2}
          onCancel={() => setPicking(false)}
          onPick={(point) => {
            onChange(formatCoordinate(point, grid || "mgrs"));
            setPicking(false);
          }}
        />
      ) : null}
    </>
  );
}
