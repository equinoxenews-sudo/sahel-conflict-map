"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { formatCoordinate } from "@/lib/geo/coordinates";
import { useInvestigationData, useInvestigationStorage } from "@/lib/investigation/InvestigationContext";
import { ENTITY_TYPE_LABELS, type EntityType, type InvestigationEntity } from "@/lib/investigation/types";
import { collectPlaces, toggle, type LayerPrefs, type Place } from "@/lib/supervision/workspace/layers";
import styles from "./Workspace.module.css";

// « Carte et panneaux » : les couches Graphs et Notes, avec le choix des dossiers, des types et de chaque élément.
const PickOnMap = dynamic(() => import("@/components/geo/PickOnMap"), { ssr: false });

const typeLabel = (type: string) => ENTITY_TYPE_LABELS[type as EntityType] ?? "Note";

export default function LayerControls({ prefs, onChange, onShow }: { prefs: LayerPrefs; onChange: (next: LayerPrefs) => void; onShow: (place: Place) => void }) {
  const data = useInvestigationData();
  const storage = useInvestigationStorage();
  const [placing, setPlacing] = useState<InvestigationEntity | null>(null);
  const { places, unplaced } = collectPlaces(data);
  const on = prefs.graph || prefs.note;
  const ofLayers = places.filter((place) => prefs[place.layer]);
  const types = [...new Set(ofLayers.map((place) => place.type))];
  const listed = ofLayers.filter((place) => !prefs.offDossiers.includes(place.dossierId) && !prefs.offTypes.includes(place.type));
  const toPlace = unplaced.filter((entity) => prefs.graph && !prefs.offDossiers.includes(entity.dossierId) && !prefs.offTypes.includes(entity.type));

  const place = (entity: InvestigationEntity, value: string) => {
    storage.updateEntity(entity.id, { attributes: [...(entity.attributes ?? []), { id: crypto.randomUUID(), kind: "location", value, status: "documented" }] });
  };

  return (
    <div className={styles.layers}>
      <label className={styles.check}>
        <input type="checkbox" checked={prefs.graph} onChange={() => onChange({ ...prefs, graph: !prefs.graph })} />
        <span>Afficher mes graphs</span>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={prefs.note} onChange={() => onChange({ ...prefs, note: !prefs.note })} />
        <span>Afficher mes notes</span>
      </label>
      {!on ? null : data.dossiers.length === 0 ? (
        <p className={styles.note}>Aucun dossier pour l&apos;instant.</p>
      ) : (
        <>
          <p className={styles.note}>{listed.filter((entry) => !prefs.off.includes(entry.key)).length} sur la carte</p>
          {data.dossiers.map((dossier) => (
            <label key={dossier.id} className={styles.check}>
              <input type="checkbox" checked={!prefs.offDossiers.includes(dossier.id)} onChange={() => onChange({ ...prefs, offDossiers: toggle(prefs.offDossiers, dossier.id) })} />
              <span>{dossier.name}</span>
            </label>
          ))}
          {types.length > 1 ? (
            <div className={styles.chips} role="group" aria-label="Types affichés">
              {types.map((type) => (
                <button key={type} type="button" aria-pressed={!prefs.offTypes.includes(type)} onClick={() => onChange({ ...prefs, offTypes: toggle(prefs.offTypes, type) })}>{typeLabel(type)}</button>
              ))}
            </div>
          ) : null}
          {listed.length > 0 ? (
            <details>
              <summary>Choisir un par un ({listed.length})</summary>
              {listed.map((entry) => (
                <div key={entry.key} className={styles.check}>
                  <input type="checkbox" checked={!prefs.off.includes(entry.key)} onChange={() => onChange({ ...prefs, off: toggle(prefs.off, entry.key) })} aria-label={`Afficher ${entry.name}`} />
                  <button type="button" onClick={() => onShow(entry)} title="Montrer sur la carte">{entry.layer === "note" ? "✎ " : "◆ "}{entry.name}</button>
                </div>
              ))}
            </details>
          ) : null}
          {toPlace.length > 0 ? (
            <details>
              <summary>Sans position ({toPlace.length})</summary>
              {toPlace.map((entity) => (
                <div key={entity.id} className={styles.check}>
                  <span>{entity.name}</span>
                  {entity.locked ? <small>fiche verrouillée</small> : <button type="button" onClick={() => setPlacing(entity)}>⌖ Placer</button>}
                </div>
              ))}
            </details>
          ) : null}
        </>
      )}
      {placing ? (
        <PickOnMap
          title={placing.name}
          initial={null}
          countryIso2={placing.countryIso2}
          onCancel={() => setPlacing(null)}
          onPick={(point) => {
            place(placing, formatCoordinate(point, "mgrs"));
            setPlacing(null);
          }}
        />
      ) : null}
    </div>
  );
}
