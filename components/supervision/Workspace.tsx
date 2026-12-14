"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PRIORITY_LABELS, VERIFICATION_LABELS, type BoardEvent, type Priority } from "@/lib/supervision/dashboard/fixtures";
import type { DataContext } from "@/lib/supervision/dashboard/geo";
import type { Band } from "@/lib/supervision/dashboard/layout";
import { THEMES, type Theme } from "@/lib/supervision/dashboard/state";
import {
  BLOCK_LABELS,
  PERIOD_CHOICES,
  defaultPrefs,
  hiddenBlocks,
  hideBlock,
  located,
  mapSpots,
  moveBlock,
  parsePrefs,
  publicationCount,
  showBlock,
  toggleCollapsed,
  type BlockKind,
  type Prefs,
} from "@/lib/supervision/workspace/workspace";
import EventDetailPanel, { OpenEventContext } from "./EventDetail";
import { ModuleBody } from "./LabModules";
import type { WorkspaceMapProps } from "./WorkspaceMap";
import lab from "./Lab.module.css";
import styles from "./Workspace.module.css";

// Espace de travail d'une Supervision (V2) : la carte au centre, les blocs de la veille autour, le bandeau des événements en bas.
// La disposition choisie est gardée dans CE navigateur (une par Supervision).

const WorkspaceMap = dynamic<WorkspaceMapProps>(() => import("./WorkspaceMap"), { ssr: false, loading: () => <p className={styles.note}>Chargement de la carte…</p> });

const PRIORITIES: Priority[] = ["critique", "importante", "information"];
const BANDS: Record<BlockKind, Band> = { summary: "standard", alerts: "expanded", timeline: "standard", notes: "standard", stats: "standard" };
const dayFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });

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
  const storageKey = `sv-espace:${supervisionId}`;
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
  const [open, setOpen] = useState<BoardEvent | null>(null);
  const [expanded, setExpanded] = useState<BlockKind | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [menu, setMenu] = useState(false);

  // La largeur réellement disponible décide de la disposition : deux colonnes, une seule, ou tout empilé.
  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const mode = width >= 1180 ? "wide" : width >= 760 ? "medium" : "narrow";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (open) setOpen(null);
      else if (expanded) setExpanded(null);
      else setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, expanded]);

  const filtered = useMemo(() => {
    const since = now - prefs.periodDays * 86_400_000;
    return events.filter((event) => Date.parse(event.at) >= since && (theme === "all" || event.theme === theme) && !hiddenPriorities.includes(event.priority));
  }, [events, prefs.periodDays, theme, hiddenPriorities, now]);
  const spots = useMemo(() => mapSpots(filtered), [filtered]);
  const unplaced = useMemo(() => filtered.filter((event) => !located(event)).length, [filtered]);

  const cards = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!selected) return;
    cards.current?.querySelector(`[data-event="${CSS.escape(selected.id)}"]`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [selected]);
  const scrollCards = (direction: -1 | 1) => cards.current?.scrollBy({ left: direction * cards.current.clientWidth * 0.8, behavior: "smooth" });

  const block = (kind: BlockKind) => {
    const collapsed = prefs.collapsed.includes(kind);
    return (
      <section key={kind} className={`${styles.block} ${collapsed ? styles.blockCollapsed : ""}`} data-kind={kind} aria-label={BLOCK_LABELS[kind]}>
        <header className={styles.blockHead}>
          <button type="button" className={styles.blockTitle} onClick={() => setPrefs((p) => toggleCollapsed(p, kind))} aria-expanded={!collapsed} title={collapsed ? "Déplier" : "Replier"}>
            <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span> {BLOCK_LABELS[kind]}
          </button>
          <span className={styles.blockActions}>
            <button type="button" onClick={() => setPrefs((p) => moveBlock(p, kind, "up"))} aria-label={`Monter ${BLOCK_LABELS[kind]}`} title="Monter">↑</button>
            <button type="button" onClick={() => setPrefs((p) => moveBlock(p, kind, "down"))} aria-label={`Descendre ${BLOCK_LABELS[kind]}`} title="Descendre">↓</button>
            {mode === "wide" ? <button type="button" onClick={() => setPrefs((p) => moveBlock(p, kind, "swap"))} aria-label={`Changer ${BLOCK_LABELS[kind]} de colonne`} title="Changer de colonne">⇄</button> : null}
            <button type="button" onClick={() => setExpanded(kind)} aria-label={`Agrandir ${BLOCK_LABELS[kind]}`} title="Agrandir">⤢</button>
            <button type="button" onClick={() => setPrefs((p) => hideBlock(p, kind))} aria-label={`Masquer ${BLOCK_LABELS[kind]}`} title="Masquer">✕</button>
          </span>
        </header>
        {/* Agrandi, le bloc n'est affiché qu'une fois : sinon deux copies auraient chacune leur état. */}
        {collapsed || expanded === kind ? null : (
          <div className={styles.blockBody}>
            <ModuleBody kind={kind} band={BANDS[kind]} events={filtered} now={now} data={data} />
          </div>
        )}
      </section>
    );
  };

  const hidden = hiddenBlocks(prefs);
  const columns = mode === "wide" ? [prefs.columns.a, prefs.columns.b] : [[...prefs.columns.a, ...prefs.columns.b]];

  return (
    <OpenEventContext.Provider value={setOpen}>
      <div ref={rootRef} className={`${lab.shell} ${styles.root} ${fullscreen ? styles.full : ""}`} data-mode={mode}>
        <div className={styles.top}>
          {header}
          <div className={styles.tools}>
            <div className={styles.segment} role="group" aria-label="Période">
              {PERIOD_CHOICES.map((choice) => (
                <button key={choice.days} type="button" aria-pressed={prefs.periodDays === choice.days} onClick={() => setPrefs((p) => ({ ...p, periodDays: choice.days }))}>{choice.label}</button>
              ))}
            </div>
            <select aria-label="Thème" value={theme} onChange={(event) => setTheme(event.target.value as Theme)} className={styles.select}>
              {THEMES.map((entry) => (<option key={entry.key} value={entry.key}>{entry.label}</option>))}
            </select>
            <div className={styles.segment} role="group" aria-label="Fond de carte">
              {(["sombre", "satellite"] as const).map((basemap) => (
                <button key={basemap} type="button" aria-pressed={prefs.basemap === basemap} onClick={() => setPrefs((p) => ({ ...p, basemap }))}>{basemap === "sombre" ? "Sombre" : "Satellite"}</button>
              ))}
            </div>
            <div className={styles.menu}>
              <button type="button" className={styles.button} aria-expanded={menu} onClick={() => setMenu((value) => !value)}>Blocs ▾</button>
              {menu ? (
                <div className={styles.menuList}>
                  {hidden.length === 0 ? <p className={styles.note}>Tous les blocs sont affichés.</p> : null}
                  {hidden.map((kind) => (
                    <button key={kind} type="button" onClick={() => { setPrefs((p) => showBlock(p, kind)); setMenu(false); }}>+ {BLOCK_LABELS[kind]}</button>
                  ))}
                  <button type="button" onClick={() => { setPrefs((p) => ({ ...defaultPrefs(), basemap: p.basemap, periodDays: p.periodDays })); setMenu(false); }}>Disposition de départ</button>
                </div>
              ) : null}
            </div>
            <button type="button" className={styles.button} aria-pressed={fullscreen} onClick={() => setFullscreen((value) => !value)}>{fullscreen ? "Quitter le plein écran" : "Plein écran"}</button>
          </div>
        </div>
        {strip}

        <div className={styles.stage}>
          <div className={styles.mapArea}>
            <WorkspaceMap area={data.area} spots={spots} basemap={prefs.basemap} selected={selected} onSelect={setSelected} onOpen={(event) => { setSelected(event); setOpen(event); }} />
            <div className={styles.legend}>
              {PRIORITIES.map((priority) => (
                <button key={priority} type="button" data-priority={priority} aria-pressed={!hiddenPriorities.includes(priority)} onClick={() => setHiddenPriorities((list) => (list.includes(priority) ? list.filter((p) => p !== priority) : [...list, priority]))}>
                  <i /> {PRIORITY_LABELS[priority]}
                </button>
              ))}
              <span>◌ région</span>
              <span>{filtered.length - unplaced} sur la carte · {unplaced} sans position</span>
            </div>
          </div>

          {columns.map((list, index) => (list.length > 0 ? <div key={index} className={styles.column}>{list.map(block)}</div> : null))}
        </div>

        <section className={styles.strip} aria-label="Événements">
          <button type="button" className={styles.arrow} onClick={() => scrollCards(-1)} aria-label="Événements précédents">‹</button>
          {filtered.length === 0 ? <p className={styles.note}>Aucun événement avec ces filtres : élargis la période ou le thème.</p> : null}
          <ul ref={cards} className={styles.cards}>
            {filtered.slice(0, 80).map((event) => (
              <li key={event.id} data-event={event.id} data-priority={event.priority} data-selected={selected?.id === event.id || undefined}>
                <button type="button" className={styles.card} onClick={() => setSelected(event)}>
                  <span className={styles.cardMeta}><b>{PRIORITY_LABELS[event.priority]}</b> · {dayFormat.format(new Date(event.at))}</span>
                  <strong>{event.title}</strong>
                  <span className={styles.cardMeta}>{located(event) ? event.place : "Sans position"} · {publicationCount(event)} publication{publicationCount(event) > 1 ? "s" : ""} · {VERIFICATION_LABELS[event.verification]}</span>
                </button>
                <button type="button" className={styles.cardLink} onClick={() => { setSelected(event); setOpen(event); }}>Sources</button>
              </li>
            ))}
          </ul>
          <button type="button" className={styles.arrow} onClick={() => scrollCards(1)} aria-label="Événements suivants">›</button>
        </section>

        {expanded ? (
          <div className={styles.overlay} role="dialog" aria-modal="true" aria-label={BLOCK_LABELS[expanded]}>
            <div className={styles.overlayBox}>
              <header className={styles.blockHead}>
                <strong>{BLOCK_LABELS[expanded]}</strong>
                <span className={styles.blockActions}><button type="button" onClick={() => setExpanded(null)} aria-label="Fermer">✕</button></span>
              </header>
              <div className={styles.blockBody}>
                <ModuleBody kind={expanded} band="expanded" events={filtered} now={now} data={data} />
              </div>
            </div>
          </div>
        ) : null}
        {settings}
        <EventDetailPanel event={open} onClose={() => setOpen(null)} />
      </div>
    </OpenEventContext.Provider>
  );
}
