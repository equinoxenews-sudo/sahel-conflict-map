"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Band } from "@/lib/supervision/dashboard/layout";
import type { StoredSynthesis } from "@/lib/supervision/synthesis/run";
import { briefOf, emphasis, type Paragraph } from "@/lib/supervision/synthesis/synthesis";
import styles from "./Lab.module.css";

// Synthèse rédigée : on lit la dernière conservée ; une nouvelle n'est écrite qu'à la demande (appel IA payant).

const MESSAGES: Record<string, string> = {
  no_ai: "La rédaction par IA n'est pas activée sur cette installation.",
  not_installed: "Il manque une table dans la base : exécute le script « supervision-lot13-synthesis.sql ».",
  too_soon: "Une synthèse vient d'être rédigée : réessaie dans quelques minutes.",
  nothing: "Aucune publication sur les 30 derniers jours : lance d'abord une collecte.",
  budget: "Plafond de dépense IA du mois atteint : pas de nouvelle rédaction.",
  paused: "En pause : reprends la Supervision pour rédiger.",
  read_only: "Cette Supervision est en lecture seule.",
};

const dayFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const stampFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

// Les mots saillants en jaune Équinoxe.
const marked = (text: string) =>
  emphasis(text).map((segment, index) => (segment.strong ? <strong key={index} className={styles.salient}>{segment.text}</strong> : <span key={index}>{segment.text}</span>));

export default function SynthesisPanel({ supervisionId, readOnly, band, fallback }: { supervisionId: string; readOnly: boolean; band: Band; fallback: ReactNode }) {
  const [synthesis, setSynthesis] = useState<StoredSynthesis | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/supervision/${supervisionId}/synthesis`, { cache: "no-store" });
        const body = await response.json();
        if (cancelled || !response.ok) return;
        setSynthesis(body.synthesis);
        if (!body.installed) setMessage(MESSAGES.not_installed);
        else if (!body.available) setMessage(MESSAGES.no_ai);
      } catch {
        if (!cancelled) setMessage("Synthèse indisponible : réseau interrompu.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supervisionId]);

  async function write() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/supervision/${supervisionId}/synthesis`, { method: "POST" });
      const body = await response.json().catch(() => ({}));
      if (response.ok) setSynthesis(body.synthesis);
      else setMessage(MESSAGES[body.code] ?? "La rédaction a échoué. Réessaie dans quelques minutes.");
    } catch {
      setMessage("Rédaction impossible : réseau interrompu.");
    } finally {
      setBusy(false);
    }
  }

  const content = synthesis?.content;
  if (band === "compact") {
    if (!content) return <p className={styles.muted}>{loading ? "Chargement…" : "Pas encore de synthèse rédigée."}</p>;
    return (
      <div className={styles.brief}>
        <h4>{content.title}</h4>
        {content.situation[0]?.text.startsWith(briefOf(content)) ? null : <p>{marked(briefOf(content))}</p>}
        <p className={styles.muted}>IA · {stampFormat.format(new Date(synthesis.createdAt))} · titres non vérifiés</p>
        {content.situation.map((paragraph, index) => (
          <p key={index} className={styles.briefMore}>{marked(paragraph.text)}</p>
        ))}
      </div>
    );
  }

  const button = readOnly ? null : (
    <button type="button" className={styles.goldBtn} onClick={() => void write()} disabled={busy || loading}>
      {busy ? "Rédaction en cours… (une trentaine de secondes)" : content ? "Rédiger à nouveau" : "Rédiger la synthèse"}
    </button>
  );

  if (!content) {
    return (
      <div className={styles.stack}>
        {button}
        {message ? <p className={styles.muted} role="status">{message}</p> : null}
        {fallback}
      </div>
    );
  }

  const url = new Map(content.sources.map((source) => [source.n, source]));
  const refs = (paragraph: Paragraph) =>
    paragraph.sources.map((n) => {
      const source = url.get(n);
      return source?.url ? (
        <a key={n} className={styles.ref} href={source.url} target="_blank" rel="noopener noreferrer" title={source.title}>{n}</a>
      ) : (
        <span key={n} className={styles.ref} title={source?.title}>{n}</span>
      );
    });

  return (
    <article className={styles.synthesis}>
      <h4 className={styles.synthesisTitle}>{content.title}</h4>
      <p className={styles.muted}>
        Rédigée par IA le {stampFormat.format(new Date(synthesis.createdAt))}, d&apos;après {content.basis.count} publications du {dayFormat.format(new Date(content.basis.from))} au {dayFormat.format(new Date(content.basis.to))}. Titres de presse non vérifiés.
      </p>
      {content.situation.map((paragraph, index) => (
        <p key={index}>{marked(paragraph.text)} {refs(paragraph)}</p>
      ))}
      {content.changes.length ? <h5>Ce qui a changé cette semaine</h5> : null}
      {content.changes.map((paragraph, index) => (
        <p key={index}>{marked(paragraph.text)} {refs(paragraph)}</p>
      ))}
      {content.watch.length ? (
        <>
          <h5>À surveiller</h5>
          <ul>
            {content.watch.map((paragraph, index) => (
              <li key={index}>{marked(paragraph.text)} {refs(paragraph)}</li>
            ))}
          </ul>
        </>
      ) : null}
      {content.limits ? <p className={styles.muted}><strong>Limites.</strong> {content.limits}</p> : null}
      <details>
        <summary>Sources citées ({content.sources.length})</summary>
        <ol>
          {content.sources.map((source) => (
            <li key={source.n} value={source.n}>
              {source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a> : source.title}
              <span className={styles.muted}> — {dayFormat.format(new Date(source.at))}{source.domain ? `, ${source.domain}` : ""}</span>
            </li>
          ))}
        </ol>
      </details>
      {button}
      {message ? <p className={styles.muted} role="status">{message}</p> : null}
    </article>
  );
}
