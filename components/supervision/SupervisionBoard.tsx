"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { BoardEvent } from "@/lib/supervision/dashboard/fixtures";
import { ISO3_TO_ZONE } from "@/lib/homeZones";
import { extractArea, type DataContext } from "@/lib/supervision/dashboard/geo";
import CollectPanel from "./CollectPanel";
import ExportPanel from "./ExportPanel";
import NotificationsPanel from "./NotificationsPanel";
import LifecyclePanel from "./LifecyclePanel";
import { AlertsScopeContext, type AlertsScope } from "./AlertsPanel";
import { NotesScopeContext, useNotesScopeValue } from "./NotesPanel";
import ScopePanel from "./ScopePanel";
import Workspace from "./Workspace";
import { STATE_LABELS } from "./SupervisionList";
import styles from "./Supervision.module.css";

// Une Supervision : chargement de sa fiche et de ses événements, puis espace de travail (voir Workspace).

interface SupervisionInfo {
  id: string;
  name: string;
  state: string;
  pausedAt?: string | null;
}

/** Réponse de /api/supervision/[id]/data. */
interface BoardPayload {
  events: BoardEvent[];
  countries: { iso3: string; name: string }[];
  coverage: { articles: number; signals: number; publications: number; merged: number; grouped?: number; earliest: string | null; latest: string | null; truncated: boolean; method: string };
  sample: boolean;
  /** Publications écartées par le tri IA, consultables à part. */
  aside?: BoardEvent[];
}

type DataState = { status: "loading" } | { status: "error" } | { status: "ready"; payload: BoardPayload; context: DataContext };

const dayFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export default function SupervisionBoard({ id }: { id: string }) {
  const [supervision, setSupervision] = useState<SupervisionInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DataState>({ status: "loading" });

  // Événements réels du périmètre et contour du pays. Un échec ici n'empêche pas d'ouvrir la Supervision.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/supervision/${id}/data`, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const payload = (await response.json()) as BoardPayload;
        let area = null;
        if (payload.countries.length > 0) {
          // Contours précis, un fichier par pays (Natural Earth, domaine public) ; la carte du monde allégée sert de secours.
          const codes = payload.countries.map((country) => country.iso3);
          const load = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
          const precise = await Promise.all(codes.map((code) => load(`/data/borders/${code}.json`)));
          if (precise.every(Boolean)) area = extractArea({ features: precise.flatMap((file) => file.features) }, codes, Infinity);
          else {
            const world = await load("/data/world-countries.geo.json");
            area = world ? extractArea(world, codes) : null;
          }
        }
        if (!cancelled) setData({ status: "ready", payload, context: { area, latest: payload.coverage.latest, total: payload.events.length } });
      } catch {
        if (!cancelled) setData({ status: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);
  /** Recharge les événements sans vider l'écran (après une collecte). */
  const refreshData = () => setAttempt((n) => n + 1);
  const retryData = () => {
    setData({ status: "loading" });
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/supervision/${id}`, { cache: "no-store" });
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setError(body.code === "not_found" ? "Supervision introuvable." : (body.error ?? "Chargement impossible."));
          return;
        }
        setSupervision(body.supervision);
      } catch {
        if (!cancelled) setError("Chargement impossible : réseau indisponible.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) {
    return (
      <div className={styles.page}>
        <Link href="/mon-espace/supervision" className={styles.back}>← Mes Supervisions</Link>
        <p className={styles.error} role="alert">{error}</p>
      </div>
    );
  }
  if (!supervision) {
    return (
      <div className={styles.page}>
        <p className={styles.muted}>Chargement de la Supervision…</p>
      </div>
    );
  }
  const changeState = (state: string) => setSupervision((current) => (current ? { ...current, state } : current));
  return <Board supervision={supervision} data={data} onRetryData={retryData} onRefreshData={refreshData} onSupervisionState={changeState} />;
}

const NO_EVENTS: BoardEvent[] = [];
const NO_DATA: DataContext = { area: null, latest: null, total: 0 };

function Board({ supervision, data, onRetryData, onRefreshData, onSupervisionState }: { supervision: SupervisionInfo; data: DataState; onRetryData: () => void; onRefreshData: () => void; onSupervisionState: (state: string) => void }) {
  // Identités stables : tant que les données ne changent pas, aucun bloc n'est redessiné.
  const events = useMemo(() => (data.status === "ready" ? data.payload.events : NO_EVENTS), [data]);
  const context = useMemo(() => (data.status === "ready" ? data.context : NO_DATA), [data]);
  const [settings, setSettings] = useState(false);
  const readOnly = supervision.state === "read_only_grace" || supervision.state === "pending_deletion";
  const notesScope = useNotesScopeValue(supervision.id, readOnly);
  const alertsScope = useMemo<AlertsScope>(() => ({ supervisionId: supervision.id, state: supervision.state, pausedAt: supervision.pausedAt ?? null, readOnly }), [supervision.id, supervision.state, supervision.pausedAt, readOnly]);

  const lifecycle = (
    <LifecyclePanel
      id={supervision.id}
      state={supervision.state}
      onStateChange={(state) => {
        onSupervisionState(state);
        onRefreshData();
      }}
    />
  );
  const active = supervision.state === "active";
  const latest = context.latest;
  const iso3 = data.status === "ready" ? data.payload.countries[0]?.iso3 : undefined;
  const zone = iso3 ? ISO3_TO_ZONE[iso3] : undefined;
  const heroImage = zone ? `/equinoxe/hero-${zone}.webp` : undefined;

  const header = (
    <div className={styles.workHead}>
      <Link href="/mon-espace/supervision" className={styles.back}>← Supervisions</Link>
      <h1>{supervision.name}</h1>
      <span className={styles.badge} data-state={supervision.state}>{STATE_LABELS[supervision.state] ?? supervision.state}</span>
      {latest ? <span className={styles.muted}>Dernier fait : {dayFormat.format(new Date(latest))}</span> : null}
      <button type="button" className={styles.settingsBtn} aria-expanded={settings} onClick={() => setSettings((open) => !open)}>⚙ Réglages</button>
    </div>
  );

  const strip = (
    <>
      {active ? null : lifecycle}
      {readOnly ? <div className={styles.notice} role="status"><strong>Cette Supervision est en lecture seule.</strong></div> : null}
      <CollectPanel key={supervision.state} id={supervision.id} onCollected={onRefreshData} blocked={supervision.state === "paused" ? "En pause : reprends la Supervision pour collecter." : supervision.state === "initializing" ? "Initialisation en cours." : null} />
      <DataStatus data={data} onRetry={onRetryData} />
    </>
  );

  const drawer = settings ? (
    <aside className={styles.drawer} aria-label="Réglages">
      <div className={styles.drawerHead}>
        <h2>Réglages</h2>
        <button type="button" className={styles.settingsBtn} onClick={() => setSettings(false)}>Fermer</button>
      </div>
      {active ? lifecycle : null}
      <ScopePanel id={supervision.id} onSaved={onRefreshData} />
      <ExportPanel id={supervision.id} state={supervision.state} />
      <NotificationsPanel id={supervision.id} state={supervision.state} />
      <DataNotice data={data} />
    </aside>
  ) : null;

  return (
    <NotesScopeContext.Provider value={notesScope}>
      <AlertsScopeContext.Provider value={alertsScope}>
        <Workspace supervisionId={supervision.id} events={events} data={context} header={header} strip={strip} settings={drawer} heroImage={heroImage} name={supervision.name} />
      </AlertsScopeContext.Provider>
    </NotesScopeContext.Provider>
  );
}

/** Sous le titre : seulement ce qui demande l'attention (chargement, panne). */
function DataStatus({ data, onRetry }: { data: DataState; onRetry: () => void }) {
  if (data.status === "loading") return <p className={styles.muted}>Chargement des événements du périmètre…</p>;
  if (data.status === "error") {
    return (
      <p className={styles.error} role="alert">
        Les données de cette Supervision sont momentanément indisponibles (le tableau reste modifiable).{" "}
        <button type="button" onClick={onRetry} style={{ cursor: "pointer" }}>Réessayer</button>
      </p>
    );
  }
  return null;
}

/** Dans les réglages : ce que couvre la veille et ce que le tri a mis de côté. */
function DataNotice({ data }: { data: DataState }) {
  if (data.status !== "ready") return null;
  const { payload } = data;
  const { coverage } = payload;
  const where = payload.countries.map((country) => country.name).join(", ") || "aucun pays";
  const aside = payload.aside ?? [];
  return (
    <>
    <p className={styles.muted}>
      {payload.sample ? "Échantillon de données publiques du site. " : ""}
      {where} : {coverage.articles} article{coverage.articles > 1 ? "s" : ""} analysé{coverage.articles > 1 ? "s" : ""} et {coverage.signals} signalement{coverage.signals > 1 ? "s" : ""} médiatique{coverage.signals > 1 ? "s" : ""}{coverage.publications > 0 ? ` et ${coverage.publications} publication${coverage.publications > 1 ? "s" : ""} de presse collectée${coverage.publications > 1 ? "s" : ""}` : ""}
      {coverage.earliest && coverage.latest ? `, du ${dayFormat.format(new Date(coverage.earliest))} au ${dayFormat.format(new Date(coverage.latest))}` : ""}.
      {coverage.merged > 0 ? ` ${coverage.merged} entrée${coverage.merged > 1 ? "s" : ""} regroupée${coverage.merged > 1 ? "s" : ""} (même publication citée plusieurs fois).` : ""}
      {(coverage.grouped ?? 0) > 0 ? ` ${coverage.grouped} publication${coverage.grouped! > 1 ? "s" : ""} de presse regroupée${coverage.grouped! > 1 ? "s" : ""} sous une même histoire (titres très proches, 72 h) : le regroupement n'est pas une preuve.` : ""}
      {coverage.truncated ? " Attention : la lecture est limitée, tout n'est pas affiché." : ""}{" "}
      <span title={coverage.method} style={{ textDecoration: "underline dotted", cursor: "help" }}>Comment sont rattachés les éléments ?</span>
    </p>
    {aside.length > 0 ? (
      <details className={styles.muted}>
        <summary style={{ cursor: "pointer" }}>{aside.length} publication{aside.length > 1 ? "s" : ""} mise{aside.length > 1 ? "s" : ""} à part par le tri IA (retenue{aside.length > 1 ? "s" : ""} par les règles)</summary>
        <ul>
          {aside.map((event) => (
            <li key={event.id}>
              {event.url ? <a href={event.url} target="_blank" rel="noopener noreferrer">{event.title}</a> : event.title}
              {" — "}{dayFormat.format(new Date(event.at))}
            </li>
          ))}
        </ul>
      </details>
    ) : null}
    </>
  );
}
