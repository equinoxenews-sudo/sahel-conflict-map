"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { collectMessage } from "@/lib/supervision/collect/messages";
import styles from "./Supervision.module.css";

// Collecte de publications de CETTE Supervision (sans IA) : bouton « Actualiser », dernier passage et journal.

interface Run {
  id: string;
  trigger: "manual" | "scheduled";
  started_at: string;
  finished_at: string | null;
  status: "running" | "ok" | "partial" | "failed";
  stats: { queries?: number; failedQueries?: number; fetched?: number; matched?: number; newItems?: number; newMatches?: number; rejected?: number; rejectedTopic?: number; uncertain?: number; aiJudged?: number; aiAdded?: number; aiAside?: number; aiCostUsd?: number; aiStopped?: string | null; located?: number; locationAvailable?: boolean; hidden?: number; restored?: number; sources?: number; failedSources?: number; failureNotes?: string[] } | null;
  error: string | null;
}

const STATUS_LABEL: Record<Run["status"], string> = { running: "en cours", ok: "réussie", partial: "partielle", failed: "échec" };
const timeFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function describe(run: Run): string {
  const s = run.stats ?? {};
  if (run.status === "running") return "Collecte en cours…";
  if (run.status === "failed") return run.error ?? "La collecte a échoué.";
  const parts = [`${s.matched ?? 0} publication${(s.matched ?? 0) > 1 ? "s" : ""} retenue${(s.matched ?? 0) > 1 ? "s" : ""}`, `${s.newMatches ?? 0} nouvelle${(s.newMatches ?? 0) > 1 ? "s" : ""}`];
  if ((s.aiJudged ?? 0) > 0) parts.push(`tri IA : ${s.aiJudged} titres, ${s.aiAdded ?? 0} retenus en plus, ${s.aiAside ?? 0} mis à part`);
  if (s.aiStopped) parts.push(`tri IA interrompu : ${s.aiStopped}`);
  if ((s.uncertain ?? 0) > 0) parts.push(`${s.uncertain} non affichée${(s.uncertain ?? 0) > 1 ? "s" : ""} : pays à confirmer`);
  if ((s.rejectedTopic ?? 0) > 0) parts.push(`${s.rejectedTopic} écartée${(s.rejectedTopic ?? 0) > 1 ? "s" : ""} : sujet sans fait`);
  if ((s.hidden ?? 0) > 0) parts.push(`${s.hidden} masquée${(s.hidden ?? 0) > 1 ? "s" : ""} (ne correspond${(s.hidden ?? 0) > 1 ? "ent" : ""} plus au périmètre)`);
  if ((s.restored ?? 0) > 0) parts.push(`${s.restored} rétablie${(s.restored ?? 0) > 1 ? "s" : ""}`);
  if (s.locationAvailable) parts.push(`${s.located ?? 0} localisée${(s.located ?? 0) > 1 ? "s" : ""}`);
  if ((s.sources ?? 0) > 0) parts.push(`${s.sources} source${(s.sources ?? 0) > 1 ? "s" : ""} suivie${(s.sources ?? 0) > 1 ? "s" : ""}${(s.failedSources ?? 0) > 0 ? `, ${s.failedSources} en panne` : ""}`);
  if ((s.failedQueries ?? 0) > 0) parts.push(`${s.failedQueries} recherche${(s.failedQueries ?? 0) > 1 ? "s" : ""} en panne sur ${s.queries ?? "?"}`);
  if (s.failureNotes && s.failureNotes.length > 0) parts.push(`détail : ${s.failureNotes.slice(0, 3).join(" ; ")}`);
  return parts.join(" · ");
}

export default function CollectPanel({ id, onCollected, blocked = null }: { id: string; onCollected: () => void; blocked?: string | null }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/supervision/${id}/collect`, { cache: "no-store" });
      if (!response.ok) return;
      const body = await response.json();
      setReady(body.ready !== false);
      setRuns(body.runs as Run[]);
    } catch {
      /* le journal est secondaire : sans lui, le tableau reste utilisable */
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/supervision/${id}/collect`, { cache: "no-store" });
        if (!response.ok || cancelled) return;
        const body = await response.json();
        if (cancelled) return;
        setReady(body.ready !== false);
        setRuns(body.runs as Run[]);
      } catch {
        /* idem */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Traduction en français, à part de la collecte : à l'ouverture de la veille puis après chaque collecte, par paquets tant qu'il
  // en reste. Silencieuse en cas d'échec : les titres restent dans leur langue et seront repris la fois suivante.
  const translating = useRef(false);
  const refresh = useRef(onCollected);
  useEffect(() => {
    refresh.current = onCollected;
  }, [onCollected]);
  const translate = useCallback(async () => {
    if (translating.current) return;
    translating.current = true;
    try {
      for (let pass = 0; pass < 6; pass++) {
        const response = await fetch(`/api/supervision/${id}/translate`, { method: "POST" });
        if (!response.ok) return;
        const body = (await response.json()) as { translated: number; more: boolean; stopped: string | null };
        if (body.translated > 0) refresh.current();
        if (!body.more || body.translated === 0) return;
      }
    } catch {
      /* réseau interrompu : reprise à la prochaine ouverture */
    } finally {
      translating.current = false;
    }
  }, [id]);
  useEffect(() => {
    if (blocked !== null) return;
    const timer = window.setTimeout(() => void translate(), 1500);
    return () => window.clearTimeout(timer);
  }, [blocked, translate]);

  async function collect() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/supervision/${id}/collect`, { method: "POST" });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        setMessage(collectMessage(body));
        onCollected();
        void translate();
      } else if (body.code === "too_soon") {
        const minutes = Math.max(1, Math.ceil((body.retry_after_seconds ?? 60) / 60));
        setMessage(`Une collecte a déjà eu lieu récemment : réessaie dans ${minutes} min.`);
      } else if (body.code === "already_running") {
        setMessage("Une collecte est déjà en cours.");
      } else if (body.code === "no_queries") {
        setMessage("Cette zone n'est pas encore prise en charge par la collecte.");
      } else if (body.code === "paused") {
        setMessage("Cette Supervision est en pause : reprends-la pour collecter.");
      } else if (body.code === "read_only") {
        setMessage("Cette Supervision est en lecture seule.");
      } else {
        setMessage("La collecte a échoué. Réessaie dans quelques minutes.");
      }
    } catch {
      setMessage("Collecte impossible : réseau indisponible.");
    } finally {
      setBusy(false);
      void load();
    }
  }

  const last = runs?.find((run) => run.status !== "running") ?? null;
  return (
    <div className={styles.collectBar}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
        <button type="button" className={styles.primary} onClick={() => void collect()} disabled={busy || !ready || blocked !== null}>
          {busy ? "Collecte en cours…" : "Actualiser la collecte"}
        </button>
        <span className={styles.muted}>
          {blocked !== null
            ? blocked
            : !ready
            ? "Collecte non installée dans cette base."
            : last
              ? `Dernière collecte : ${timeFormat.format(new Date(last.started_at))} · ${last.status === "failed" ? "échec" : `${last.stats?.newMatches ?? 0} nouvelle(s)`}`
              : runs === null
                ? "Chargement du journal de collecte…"
                : "Aucune collecte pour l'instant : lance-en une avec le bouton."}
        </span>
        {runs && runs.length > 0 ? (
          <button type="button" onClick={() => setOpen((value) => !value)} style={{ background: "none", border: 0, color: "var(--accent-gold-bright, #e0b44c)", cursor: "pointer", padding: 0, fontSize: 13 }}>
            {open ? "Masquer le journal" : "Journal de collecte"}
          </button>
        ) : null}
      </div>
      {message ? <p className={styles.muted} role="status" style={{ marginTop: 6 }}>{message}</p> : null}
      {open ? <p className={styles.muted} style={{ marginTop: 6 }}>Recherche gratuite dans la presse publique (Google Actualités). Les publications sont rattachées par des règles écrites ; quand le tri par IA est activé, il juge aussi chaque titre nouveau, et son coût figure dans le journal.</p> : null}
      {open && runs ? (
        <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          {runs.map((run) => (
            <li key={run.id} style={{ display: "flex", flexWrap: "wrap", gap: "2px 10px" }}>
              <span>{timeFormat.format(new Date(run.started_at))}</span>
              <span className={styles.muted}>{run.trigger === "manual" ? "manuelle" : "planifiée"} · {STATUS_LABEL[run.status]}</span>
              <span className={styles.muted}>{describe(run)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
