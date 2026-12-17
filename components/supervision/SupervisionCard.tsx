"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import dialog from "@/components/espace/DeleteDossierDialog.module.css";
import { ImageFileError } from "@/lib/investigation/imageStore";
import { supervisionCoverFromFile } from "@/lib/investigation/cover";
import { NAME_MAX, NAME_MIN } from "@/lib/supervision/core/scope";
import { lifecycleMessage } from "@/lib/supervision/core/lifecycleMessages";
import styles from "./Supervision.module.css";

export interface SupervisionItem {
  id: string;
  name: string;
  state: string;
  createdAt: string;
}

const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const STATE_LABELS: Record<string, string> = { draft: "Brouillon", initializing: "Initialisation", active: "Active", paused: "En pause", error: "Erreur", read_only_grace: "Lecture seule", pending_deletion: "Suppression en cours" };
/** Une Supervision se supprime en brouillon, en pause ou en erreur ; une Supervision active est d'abord mise en pause. */
const DELETABLE = ["draft", "paused", "error"];
const EDITABLE = ["draft", "initializing", "active", "paused", "error"];

interface Props {
  item: SupervisionItem;
  cover: string | undefined;
  onRenamed: (id: string, name: string) => void;
  onDeleted: (id: string) => void;
  onCover: (id: string, image: string | null) => Promise<boolean>;
}

// Une Supervision de la liste : sa vignette (photo, nom, état) et ses actions, comme pour les dossiers de notes : renommer, photo, supprimer.
// Tout est enregistré sur le compte : le menu de « Mon espace » affiche aussitôt le même nom et la même photo.
export default function SupervisionCard({ item, cover, onRenamed, onDeleted, onCover }: Props) {
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(item.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [coverMenu, setCoverMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editable = EDITABLE.includes(item.state);

  useEffect(() => {
    if (!confirmDelete && !coverMenu) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmDelete(false);
        setCoverMenu(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [confirmDelete, coverMenu]);

  async function rename() {
    const name = draftName.trim().replace(/\s+/g, " ");
    if (name === item.name) return setRenaming(false);
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/supervision/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) return setMessage(body.errors?.join(" ") ?? lifecycleMessage(body.code, body));
      onRenamed(item.id, body.name ?? name);
      setRenaming(false);
    } catch {
      setMessage("Renommage impossible : réseau indisponible.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/supervision/${item.id}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setConfirmDelete(false);
        return setMessage(lifecycleMessage(body.code, body));
      }
      void onCover(item.id, null);
      onDeleted(item.id);
    } catch {
      setConfirmDelete(false);
      setMessage("Suppression impossible : réseau indisponible.");
    } finally {
      setBusy(false);
    }
  }

  async function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const image = await supervisionCoverFromFile(file);
      if (!(await onCover(item.id, image))) setMessage("La photo n'a pas pu être enregistrée : réessaie dans un instant.");
    } catch (error) {
      setMessage(error instanceof ImageFileError ? error.message : "Impossible d'utiliser cette image.");
    }
  }

  return (
    <div className={styles.cell}>
      <Link href={`/mon-espace/supervision/${item.id}`} className={styles.card}>
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- petite image « data: » gardée dans les préférences du compte
          <img src={cover} alt="" className={styles.cardThumb} draggable={false} />
        ) : null}
        <strong>{item.name}</strong>
        <span className={styles.badge} data-state={item.state}>{STATE_LABELS[item.state] ?? item.state}</span>
        <span className={styles.muted}>Créée le {dateFormat.format(new Date(item.createdAt))}</span>
      </Link>

      {renaming ? (
        <form className={styles.cardActions} onSubmit={(event) => { event.preventDefault(); void rename(); }}>
          <input value={draftName} onChange={(event) => setDraftName(event.target.value)} minLength={NAME_MIN} maxLength={NAME_MAX} required autoFocus aria-label="Nom de la Supervision" />
          <button type="submit" className={styles.primary} disabled={busy || draftName.trim().length < NAME_MIN}>Enregistrer</button>
          <button type="button" onClick={() => { setRenaming(false); setDraftName(item.name); setMessage(null); }} disabled={busy}>Annuler</button>
        </form>
      ) : (
        <div className={styles.cardActions}>
          <button type="button" onClick={() => { setDraftName(item.name); setMessage(null); setRenaming(true); }} disabled={!editable}>Renommer</button>
          <button type="button" onClick={() => (cover ? setCoverMenu(true) : fileRef.current?.click())} disabled={!editable}>{cover ? "Modifier la photo" : "Ajouter une photo"}</button>
          <button type="button" onClick={() => setConfirmDelete(true)} disabled={!DELETABLE.includes(item.state) && item.state !== "active"}>Supprimer</button>
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={pickFile} />
      {message ? <p className={styles.error} role="alert">{message}</p> : null}

      {coverMenu ? (
        <div className={dialog.overlay} onMouseDown={(event) => event.target === event.currentTarget && setCoverMenu(false)}>
          <div className={dialog.dialog} role="dialog" aria-modal="true" aria-label="Modifier la photo">
            <h2 className={dialog.title}>Modifier la photo</h2>
            <p className={dialog.lead}>Supervision « {item.name} ». Retirer la photo ne touche ni à la collecte ni au tableau de bord : tu pourras en remettre une à tout moment.</p>
            <div className={dialog.actions}>
              <button type="button" className={dialog.plain} onClick={() => setCoverMenu(false)}>Annuler</button>
              <button type="button" className={dialog.danger} onClick={() => { setCoverMenu(false); void onCover(item.id, null); }}>Retirer la photo</button>
              <button type="button" className={dialog.cancel} onClick={() => { setCoverMenu(false); fileRef.current?.click(); }} autoFocus>Changer la photo</button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmDelete ? (
        <div className={dialog.overlay} onMouseDown={(event) => event.target === event.currentTarget && setConfirmDelete(false)}>
          <div className={dialog.dialog} role="alertdialog" aria-modal="true" aria-label="Supprimer la Supervision">
            {item.state === "active" ? (
              <>
                <h2 className={dialog.title}>Mets d&apos;abord « {item.name} » en pause</h2>
                <p className={dialog.lead}>Une Supervision active est collectée et consomme de l&apos;IA : on ne la supprime pas d&apos;un clic. Ouvre-la, mets-la en pause, puis supprime-la.</p>
                <div className={dialog.actions}>
                  <button type="button" className={dialog.plain} onClick={() => setConfirmDelete(false)}>Fermer</button>
                  <Link href={`/mon-espace/supervision/${item.id}`} className={dialog.cancel}>Ouvrir la Supervision</Link>
                </div>
              </>
            ) : (
              <>
                <h2 className={dialog.title}>Supprimer « {item.name} » ?</h2>
                <p className={dialog.lead}>Elle disparaît de ta liste et du menu de Mon espace, et libère sa place. Ses notes et ses graphs enregistrés ne sont pas touchés.</p>
                <p className={dialog.warning}>La dépense d&apos;IA déjà faite reste décomptée du mois. Tu ne pourras pas la récupérer.</p>
                <div className={dialog.actions}>
                  <button type="button" className={dialog.cancel} onClick={() => setConfirmDelete(false)} autoFocus>Annuler</button>
                  <button type="button" className={dialog.danger} onClick={() => void remove()} disabled={busy}>{busy ? "Suppression…" : "Supprimer"}</button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
