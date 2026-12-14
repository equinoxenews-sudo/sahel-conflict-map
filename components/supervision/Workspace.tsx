"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { briefImageSrc } from "@/lib/imageUrls";
import { PRIORITY_LABELS, VERIFICATION_LABELS, type BoardEvent, type Priority } from "@/lib/supervision/dashboard/fixtures";
import type { DataContext } from "@/lib/supervision/dashboard/geo";
import type { Band } from "@/lib/supervision/dashboard/layout";
import { THEMES, type Theme } from "@/lib/supervision/dashboard/state";
import {
  OPACITY_MIN,
  PANEL_LABELS,
  PERIOD_CHOICES,
  clampRect,
  defaultPrefs,
  defaultRect,
  hiddenPanels,
  hidePanel,
  isMajor,
  located,
  mapSpots,
  parsePrefs,
  placeThumbnail,
  publicationCount,
  raisePanel,
  toggleCollapsed,
  type PanelKind,
  type Prefs,
} from "@/lib/supervision/workspace/workspace";
import EventDetailPanel, { OpenEventContext } from "./EventDetail";
import FloatingPanel from "./FloatingPanel";
import { ModuleBody } from "./LabModules";
import type { WorkspaceMapProps } from "./WorkspaceMap";
import lab from "./Lab.module.css";
import styles from "./Workspace.module.css";

// Espace de travail d'une Supervision (V2) : la carte occupe tout, les panneaux flottent dessus, comme sur l'accueil.
// La disposition choisie est gardée dans CE navigateur (une par Supervision).

const WorkspaceMap = dynamic<WorkspaceMapProps>(() => import("./WorkspaceMap"), { ssr: false, loading: () => <p className={styles.note}>Chargement de la carte…</p> });

const PRIORITIES: Priority[] = ["critique", "importante", "information"];
const BANDS: Partial<Record<PanelKind, Band>> = { summary: "standard", alerts: "expanded", timeline: "standard", notes: "standard", stats: "standard", feed: "expanded" };
const dayFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const THEME_LABEL: Record<BoardEvent["theme"], string> = { conflits: "Conflits", securite: "Sécurité", politique: "Politique", humanitaire: "Humanitaire" };

export interface WorkspaceProps {
  supervisionId: string;
  events: BoardEvent[];
  data: DataContext;
  /** Titre, état et bouton des réglages. */
  header: ReactNode;
  /** Activation, collecte et messages. */
  strip: ReactNode;
  /** Volet des réglages, ou null s'il est fermé. */
  settings: ReactNode;
}

export default function Workspace({ supervisionId, events, data, header, strip, settings }: WorkspaceProps) {
  const [now] = useState(() => Date.now());
  const storageKey = `sv-espace2:${supervisionId}`;
  const [prefs, setPrefs] = useState<Prefs>(defaultPrefs);
  const loaded = useRef(false);
  useEffect(() => {
    // Lu après le premier affichage : le serveur ne connaît pas ce que ce navigateur a enregistré.
    const stored = parsePrefs(window.localStorage.getItem(storageKey));
    const timer = window.setTimeout(() => {
      loaded.current = true;
      setPrefs(stored);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);
  useEffect(() => {
    if (loaded.current) window.localStorage.setItem(storageKey, JSON.stringify(prefs));
  }, [prefs, storageKey]);

  const [theme, setTheme] = useState<Theme>("all");
  const [hiddenPriorities, setHiddenPriorities] = useState<Priority[]>([]);
  const [selected, setSelected] = useState<BoardEvent | null>(null);
  const [focus, setFocus] = useState<BoardEvent | null>(null);
  const [open, setOpen] = useState<BoardEvent | null>(null);
  const [expanded, setExpanded] = useState<PanelKind | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [immersion, setImmersion] = useState(false);

  // La carte prend toute la place disponible sous la navigation du site ; sa taille place les panneaux.
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [top, setTop] = useState(130);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setTop(Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY)));
    const observer = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) });
      measure();
    });
    observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  const floating = size.w >= 640;

  const side = defaultRect("filters", size.w, size.h).w + 24;
  const insets: [number, number, number, number] = floating ? [side, Math.round(Math.min(280, size.h * 0.4)), side, 50] : [20, 20, 20, 20];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (open) setOpen(null);
      else if (expanded) setExpanded(null);
      else if (immersion) setImmersion(false);
      else setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, expanded, immersion]);

  const inPeriod = useMemo(() => {
    const since = now - prefs.periodDays * 86_400_000;
    return events.filter((event) => Date.parse(event.at) >= since && (theme === "all" || event.theme === theme));
  }, [events, prefs.periodDays, theme, now]);
  const filtered = useMemo(() => inPeriod.filter((event) => !hiddenPriorities.includes(event.priority)), [inPeriod, hiddenPriorities]);
  const spots = useMemo(() => mapSpots(filtered), [filtered]);
  const major = useMemo(() => filtered.filter(isMajor).slice(0, 40), [filtered]);
  const unplaced = useMemo(() => filtered.filter((event) => !located(event)).length, [filtered]);

  const cards = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!selected) return;
    cards.current?.querySelector(`[data-event="${CSS.escape(selected.id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  }, [selected]);
  const choose = (event: BoardEvent) => {
    setSelected(event);
    setFocus(event);
  };

  const blockContent = (kind: PanelKind, band: Band) =>
    kind === "filters" || kind === "events" ? null : <ModuleBody kind={kind} band={band} events={filtered} now={now} data={data} />;

  const content = (kind: PanelKind): ReactNode => {
    if (kind === "filters") {
      return (
        <div className={styles.filters}>
          {header}
          {strip}
          <h4>Période</h4>
          <div className={styles.segment} role="group" aria-label="Période">
            {PERIOD_CHOICES.map((choice) => (
              <button key={choice.days} type="button" aria-pressed={prefs.periodDays === choice.days} onClick={() => setPrefs((p) => ({ ...p, periodDays: choice.days }))}>{choice.label}</button>
            ))}
          </div>
          <select aria-label="Thème" value={theme} onChange={(event) => setTheme(event.target.value as Theme)} className={styles.select}>
            {THEMES.map((entry) => (<option key={entry.key} value={entry.key}>{entry.label}</option>))}
          </select>
          <h4>Niveau</h4>
          {PRIORITIES.map((priority) => {
            const off = hiddenPriorities.includes(priority);
            return (
              <label key={priority} className={styles.switchRow} data-priority={priority}>
                <i />
                <span>{PRIORITY_LABELS[priority]} <small>({inPeriod.filter((event) => event.priority === priority).length})</small></span>
                <input type="checkbox" checked={!off} onChange={() => setHiddenPriorities((list) => (off ? list.filter((p) => p !== priority) : [...list, priority]))} />
              </label>
            );
          })}
          <p className={styles.note}>
            {filtered.length - unplaced} sur la carte · {unplaced} sans position
            {unplaced > 0 ? <> · <button type="button" className={styles.link} onClick={() => setPrefs((p) => raisePanel(p, "feed"))}>tout voir</button></> : null}
          </p>
          <h4>Panneaux</h4>
          <div className={styles.chips}>
            {hiddenPanels(prefs).map((kind) => (
              <button key={kind} type="button" onClick={() => setPrefs((p) => raisePanel(p, kind))}>+ {PANEL_LABELS[kind]}</button>
            ))}
            <button type="button" onClick={() => setPrefs((p) => ({ ...defaultPrefs(), basemap: p.basemap, periodDays: p.periodDays, opacity: p.opacity }))}>Disposition de départ</button>
          </div>
          <h4>Carte</h4>
          <div className={styles.segment} role="group" aria-label="Fond de carte">
            {(["satellite", "sombre"] as const).map((basemap) => (
              <button key={basemap} type="button" aria-pressed={prefs.basemap === basemap} onClick={() => setPrefs((p) => ({ ...p, basemap }))}>{basemap === "sombre" ? "Sombre" : "Satellite"}</button>
            ))}
          </div>
          <label className={styles.range}>
            <span>Opacité des panneaux</span>
            <input type="range" min={OPACITY_MIN * 100} max={100} value={Math.round(prefs.opacity * 100)} onChange={(event) => setPrefs((p) => ({ ...p, opacity: Number(event.target.value) / 100 }))} />
          </label>
        </div>
      );
    }
    if (kind === "events") {
      return major.length === 0 ? (
        <p className={styles.note}>Aucune information majeure avec ces filtres. Les autres sont sur la carte et dans « Toutes les infos ».</p>
      ) : (
        <ul ref={cards} className={styles.cards}>
          {major.map((event) => {
            const thumbnail = event.image ? String(briefImageSrc(event.image)) : placeThumbnail(event);
            return (
              <li key={event.id} data-event={event.id} data-priority={event.priority} data-selected={selected?.id === event.id || undefined}>
                <button type="button" className={styles.card} onClick={() => choose(event)}>
                  <span className={styles.thumb} data-theme={event.theme}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- tuile de carte ou image d'article, déjà dimensionnée */}
                    {thumbnail ? <img src={thumbnail} alt="" loading="lazy" /> : null}
                    <em>{event.image ? "Article Équinoxe" : thumbnail ? "Vue du lieu" : THEME_LABEL[event.theme]}</em>
                  </span>
                  <span className={styles.cardMeta}><b>{PRIORITY_LABELS[event.priority]}</b> · {dayFormat.format(new Date(event.at))}</span>
                  <strong>{event.title}</strong>
                  <span className={styles.cardMeta}>{located(event) ? event.place : "Sans position"} · {publicationCount(event)} publication{publicationCount(event) > 1 ? "s" : ""} · {VERIFICATION_LABELS[event.verification]}</span>
                </button>
                <button type="button" className={styles.link} onClick={() => { choose(event); setOpen(event); }}>Sources</button>
              </li>
            );
          })}
        </ul>
      );
    }
    // Agrandi, le panneau n'est affiché qu'une fois : sinon deux copies auraient chacune leur état.
    return expanded === kind ? null : blockContent(kind, BANDS[kind] ?? "standard");
  };

  const panel = (kind: PanelKind) => (
    <FloatingPanel
      key={kind}
      title={PANEL_LABELS[kind]}
      rect={floating ? clampRect(prefs.rects[kind] ?? defaultRect(kind, size.w, size.h), size.w, size.h) : null}
      collapsed={prefs.collapsed.includes(kind)}
      onMove={(rect) => setPrefs((p) => ({ ...p, rects: { ...p.rects, [kind]: clampRect(rect, size.w, size.h) } }))}
      onRaise={() => setPrefs((p) => raisePanel(p, kind))}
      onToggle={() => setPrefs((p) => toggleCollapsed(p, kind))}
      onExpand={kind === "filters" || kind === "events" ? undefined : () => setExpanded(kind)}
      onHide={kind === "filters" ? undefined : () => setPrefs((p) => hidePanel(p, kind))}
    >
      {content(kind)}
    </FloatingPanel>
  );

  // L'ordre du document reste fixe (sinon un panneau serait recréé en passant devant) : seul l'empilement change.
  const shown = (Object.keys(PANEL_LABELS) as PanelKind[]).filter((kind) => prefs.visible.includes(kind));
  const rootStyle = { "--panel-alpha": prefs.opacity, "--stage-top": `${top}px` } as CSSProperties;

  return (
    <OpenEventContext.Provider value={setOpen}>
      <div className={`${lab.shell} ${styles.root} ${fullscreen ? styles.full : ""}`} style={rootStyle} data-floating={floating || undefined}>
        <div ref={stageRef} className={styles.stage}>
          <div className={styles.mapArea}>
            <WorkspaceMap area={data.area} spots={spots} basemap={prefs.basemap} selected={selected} focus={focus} insets={insets} onSelect={setSelected} onOpen={(event) => { setSelected(event); setOpen(event); }} />
            <div className={styles.legend}>
              <span><i className={styles.dotBig} /> information majeure</span>
              <span><i className={styles.dotSmall} /> autre information</span>
              <span>◌ région (position indicative)</span>
              <button type="button" onClick={() => setImmersion((value) => !value)} aria-pressed={immersion}>{immersion ? "Afficher les panneaux" : "Carte seule"}</button>
              <button type="button" onClick={() => setFullscreen((value) => !value)} aria-pressed={fullscreen}>{fullscreen ? "Quitter le plein écran" : "Plein écran"}</button>
            </div>
          </div>
          {immersion ? null : (
            <div className={styles.layer}>
              {shown.map((kind) => (
                <div key={kind} className={styles.slot} style={floating ? { zIndex: prefs.visible.indexOf(kind) + 1 } : undefined}>
                  {panel(kind)}
                </div>
              ))}
            </div>
          )}
        </div>

        {expanded ? (
          <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={PANEL_LABELS[expanded]}>
            <div className={styles.overlayBox}>
              <header className={styles.panelHead}>
                <strong>{PANEL_LABELS[expanded]}</strong>
                <span className={styles.panelActions}><button type="button" onClick={() => setExpanded(null)} aria-label="Fermer">✕</button></span>
              </header>
              <div className={styles.panelBody}>{blockContent(expanded, "expanded")}</div>
            </div>
          </div>
        ) : null}
        {settings}
        <EventDetailPanel event={open} onClose={() => setOpen(null)} />
      </div>
    </OpenEventContext.Provider>
  );
}
