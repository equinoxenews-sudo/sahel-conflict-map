"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useDossiers, useInvestigationData, useInvestigationStorage } from "@/lib/investigation/InvestigationContext";
import { freePosition } from "@/lib/investigation/layout";
import { ENTITY_TYPE_LABELS, type EntityType } from "@/lib/investigation/types";
import { ENTITY_NAME_MAX, cleanSelection } from "@/lib/supervision/workspace/links";
import styles from "./Workspace.module.css";

// « Envoyer vers » : un texte d'une Supervision rejoint une note ou un graph des dossiers de l'utilisateur (ceux de « Mon espace »).
// Rien ne part sans un clic sur « Ajouter » ; rien n'est écrasé : une note existante est complétée à la fin.

export interface SendRequest {
  text: string;
  /** D'où vient le texte (titre et adresse), recopié avec lui. */
  source?: string;
  kind: "note" | "entity";
}

export const SendToContext = createContext<(request: SendRequest) => void>(() => {});
export const useSendTo = () => useContext(SendToContext);

const NEW = "__new";
const stamp = () => new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function SendToDialog({ request, supervisionName, onClose }: { request: SendRequest; supervisionName: string; onClose: (done?: string) => void }) {
  const storage = useInvestigationStorage();
  const data = useInvestigationData();
  const dossiers = useDossiers();
  const [kind, setKind] = useState(request.kind);
  const [dossierId, setDossierId] = useState(dossiers[0]?.id ?? NEW);
  const [dossierName, setDossierName] = useState(supervisionName);
  const [noteId, setNoteId] = useState(NEW);
  const [title, setTitle] = useState(cleanSelection(request.text).slice(0, 80));
  const [text, setText] = useState(request.text);
  const [name, setName] = useState(cleanSelection(request.text).slice(0, ENTITY_NAME_MAX));
  const [type, setType] = useState<EntityType>("person");
  const [error, setError] = useState<string | null>(null);

  const notes = dossierId === NEW ? [] : data.notes.filter((note) => note.dossierId === dossierId && !note.locked);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  function submit() {
    try {
      const dossier = dossierId === NEW ? storage.createDossier(dossierName.trim(), `Créé depuis la Supervision « ${supervisionName} »`) : dossiers.find((entry) => entry.id === dossierId);
      if (!dossier) return setError("Choisis un dossier.");
      const origin = `${request.source ? `${request.source} — ` : ""}Supervision « ${supervisionName} », ${stamp()}`;
      if (kind === "note") {
        const block = `${text.trim()}\n\n_Source : ${origin}_`;
        const existing = notes.find((note) => note.id === noteId);
        if (existing) storage.updateNote(existing.id, { body: `${existing.body.trimEnd()}\n\n${block}` });
        else storage.addNote({ dossierId: dossier.id, title: title.trim() || "Sans titre", body: block, claimType: "observed", linkedSourceIds: [], linkedEntityIds: [] });
        onClose(`Ajouté à la note « ${existing?.title ?? (title.trim() || "Sans titre")} » du dossier « ${dossier.name} ».`);
      } else {
        const entities = data.entities.filter((entity) => entity.dossierId === dossier.id);
        const wanted = name.trim().toLocaleLowerCase("fr-FR");
        const twin = entities.find((entity) => [entity.name, ...entity.aliases].some((alias) => alias.toLocaleLowerCase("fr-FR") === wanted));
        if (twin) return setError(`« ${twin.name} » existe déjà dans ce graph.`);
        storage.addEntity({ dossierId: dossier.id, type, name: name.trim(), aliases: [], notes: origin, position: freePosition(entities.map((entity) => entity.position)) });
        onClose(`« ${name.trim()} » ajouté au graph du dossier « ${dossier.name} ».`);
      }
    } catch {
      setError("Enregistrement impossible dans ce navigateur (stockage plein ou bloqué).");
    }
  }

  const ready = (dossierId !== NEW || dossierName.trim().length > 0) && (kind === "note" ? text.trim().length > 0 : name.trim().length >= 2);

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Envoyer vers">
      <form
        className={styles.sendBox}
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) submit();
        }}
      >
        <header className={styles.panelHead}>
          <strong>Envoyer vers</strong>
          <span className={styles.panelActions}><button type="button" onClick={() => onClose()} aria-label="Fermer">✕</button></span>
        </header>
        <div className={styles.sendBody}>
          <div className={styles.segment} role="group" aria-label="Destination">
            <button type="button" aria-pressed={kind === "note"} onClick={() => setKind("note")}>Note</button>
            <button type="button" aria-pressed={kind === "entity"} onClick={() => setKind("entity")}>Graph (entité)</button>
          </div>
          <label>
            <span>{kind === "note" ? "Dossier" : "Graph du dossier"}</span>
            <select value={dossierId} onChange={(event) => { setDossierId(event.target.value); setNoteId(NEW); setError(null); }}>
              {dossiers.map((dossier) => (<option key={dossier.id} value={dossier.id}>{dossier.name}</option>))}
              <option value={NEW}>+ {kind === "note" ? "Nouveau dossier" : "Nouveau graph"}…</option>
            </select>
          </label>
          {dossierId === NEW ? (
            <label>
              <span>Nom du nouveau dossier</span>
              <input value={dossierName} onChange={(event) => setDossierName(event.target.value)} maxLength={80} />
            </label>
          ) : null}
          {kind === "note" ? (
            <>
              <label>
                <span>Note</span>
                <select value={noteId} onChange={(event) => setNoteId(event.target.value)}>
                  <option value={NEW}>+ Nouvelle note…</option>
                  {notes.map((note) => (<option key={note.id} value={note.id}>{note.title}</option>))}
                </select>
              </label>
              {noteId === NEW ? (
                <label>
                  <span>Titre de la note</span>
                  <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} />
                </label>
              ) : null}
              <label>
                <span>Texte ajouté</span>
                <textarea value={text} onChange={(event) => setText(event.target.value)} rows={5} />
              </label>
            </>
          ) : (
            <>
              <label>
                <span>Nom de l&apos;entité</span>
                <input value={name} onChange={(event) => { setName(event.target.value); setError(null); }} maxLength={ENTITY_NAME_MAX} />
              </label>
              <label>
                <span>Type</span>
                <select value={type} onChange={(event) => setType(event.target.value as EntityType)}>
                  {(Object.keys(ENTITY_TYPE_LABELS) as EntityType[]).filter((key) => key !== "image").map((key) => (<option key={key} value={key}>{ENTITY_TYPE_LABELS[key]}</option>))}
                </select>
              </label>
            </>
          )}
          {error ? <p className={styles.sendError} role="alert">{error}</p> : null}
          <button type="submit" className={styles.sendGo} disabled={!ready}>Ajouter</button>
        </div>
      </form>
    </div>
  );
}
