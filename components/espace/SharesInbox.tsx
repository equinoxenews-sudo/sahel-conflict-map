"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ESPACE_ROOT } from "@/lib/espace";
import { useInvestigationStorage } from "@/lib/investigation/InvestigationContext";
import { readableSize } from "@/lib/sharingChunks";
import { ShareError, acceptShare, declineShare, loadShares, type IncomingShare } from "@/lib/sharingClient";
import styles from "./Sharing.module.css";

// Invitations de partage reçues : bandeau sous le menu du site. Rien n'arrive dans l'espace sans un clic sur « Accepter ».
export default function SharesInbox() {
  const storage = useInvestigationStorage();
  const [incoming, setIncoming] = useState<IncomingShare[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setIncoming((await loadShares()).incoming);
    } catch {
      // Partage pas encore activé, ou réseau coupé : le bandeau reste simplement absent.
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  async function accept(share: IncomingShare) {
    setBusy(share.id);
    setNotice(null);
    try {
      const { answered } = await acceptShare(storage, share, (done, total) => setProgress([done, total]));
      setNotice({ tone: "ok", text: `« ${share.dossierName} (de ${share.fromName}) » est ajouté à tes dossiers.${answered ? "" : " L'invitation reste affichée : refuse-la pour la retirer."}` });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof ShareError ? error.message : "La réception a échoué : réessaie." });
    } finally {
      setBusy(null);
      setProgress(null);
      void refresh();
    }
  }

  async function decline(share: IncomingShare) {
    setBusy(share.id);
    try {
      await declineShare(share.id);
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof ShareError ? error.message : "Impossible de refuser : réessaie." });
    } finally {
      setBusy(null);
      void refresh();
    }
  }

  if (incoming.length === 0 && !notice) return null;
  return (
    <div className={styles.inbox} role="region" aria-label="Invitations de partage">
      {incoming.map((share) => (
        <div key={share.id} className={styles.invite}>
          <span><b>{share.fromName}</b> souhaite partager avec toi le dossier <b>« {share.dossierName} »</b> ({readableSize(share.sizeBytes)}). Tu en recevras une copie.</span>
          <button type="button" className={styles.go} disabled={busy !== null} onClick={() => void accept(share)}>
            {busy === share.id && progress ? `Réception ${Math.min(progress[0] + 1, progress[1])}/${progress[1]}…` : "Accepter"}
          </button>
          <button type="button" className={styles.ghost} disabled={busy !== null} onClick={() => void decline(share)}>Refuser</button>
        </div>
      ))}
      {notice ? (
        <p className={notice.tone === "error" ? styles.error : styles.okNote} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.text} {notice.tone === "ok" ? <Link href={`${ESPACE_ROOT}/notes`}>Voir mes dossiers →</Link> : null}
          <button type="button" className={styles.close} onClick={() => setNotice(null)} aria-label="Fermer">✕</button>
        </p>
      ) : null}
    </div>
  );
}
