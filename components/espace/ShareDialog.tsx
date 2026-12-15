"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useInvestigationStorage } from "@/lib/investigation/InvestigationContext";
import { readableSize } from "@/lib/sharingChunks";
import { ShareError, measureDossier, sendDossier } from "@/lib/sharingClient";
import styles from "./Sharing.module.css";

// « Partager » un dossier (notes ET graph ensemble) à un autre compte, par pseudo + IDcode. La personne reçoit une copie,
// seulement si elle accepte. Chacun travaille ensuite sur sa propre version.
export default function ShareDialog({ dossierId, dossierName, onClose }: { dossierId: string; dossierName: string; onClose: () => void }) {
  const storage = useInvestigationStorage();
  const [pseudo, setPseudo] = useState("");
  const [code, setCode] = useState("");
  const [size, setSize] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    measureDossier(storage, dossierId).then((chars) => !cancelled && setSize(chars)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [storage, dossierId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await sendDossier(storage, { dossierId, dossierName, pseudo, code }, (done, total) => setProgress([done, total]));
      setSentTo(pseudo.trim());
    } catch (failure) {
      setError(failure instanceof ShareError ? failure.message : "L'envoi a échoué : réessaie.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return createPortal(
    <div className={styles.back} role="dialog" aria-modal="true" aria-label={`Partager ${dossierName}`}>
      <form
        className={styles.box}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && pseudo.trim() && code.trim()) void submit();
        }}
      >
        <header className={styles.head}>
          <strong>Partager « {dossierName} »</strong>
          <button type="button" onClick={onClose} aria-label="Fermer" disabled={busy}>✕</button>
        </header>
        {sentTo ? (
          <div className={styles.body}>
            <p>Envoyé. <b>{sentTo}</b> verra l&apos;invitation en ouvrant son espace et pourra l&apos;accepter ou la refuser.</p>
            <button type="button" className={styles.go} onClick={onClose}>Fermer</button>
          </div>
        ) : (
          <div className={styles.body}>
            <p className={styles.hint}>Les notes et le graph du dossier partent ensemble. La personne reçoit une <b>copie</b>, seulement si elle accepte : vous travaillez ensuite chacun sur votre version.</p>
            <label>
              <span>Pseudo de la personne</span>
              <input value={pseudo} onChange={(event) => setPseudo(event.target.value)} autoComplete="off" required />
            </label>
            <label>
              <span>Son IDcode (visible dans son profil)</span>
              <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="#ABCD2345" autoComplete="off" required />
            </label>
            <p className={styles.hint}>{size === null ? "Calcul de la taille…" : `Taille de l'envoi : ${readableSize(size)}.`}</p>
            {error ? <p className={styles.error} role="alert">{error}</p> : null}
            <button type="submit" className={styles.go} disabled={busy || !pseudo.trim() || !code.trim()}>
              {busy ? (progress ? `Envoi… ${Math.min(progress[0] + 1, progress[1])}/${progress[1]}` : "Vérification…") : "Envoyer"}
            </button>
          </div>
        )}
      </form>
    </div>,
    document.body,
  );
}
