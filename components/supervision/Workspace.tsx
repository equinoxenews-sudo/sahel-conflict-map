"use client";

import dynamic from "next/dynamic";
import { readRemotePref, writeRemotePref } from "@/lib/accountPrefsClient";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { briefImageSrc } from "@/lib/imageUrls";
import { PRIORITY_LABELS, type BoardEvent, type Priority } from "@/lib/supervision/dashboard/fixtures";
import type { DataContext } from "@/lib/supervision/dashboard/geo";
import type { Band } from "@/lib/supervision/dashboard/layout";
import { THEMES, type Theme } from "@/lib/supervision/dashboard/state";
import {
  OPACITY_MIN,
  PANEL_LABELS,
  cardDate,
  clampRect,
  confidence,
  countryThumbnail,
  eventFlags,
  defaultPrefs,
  defaultRect,
  hiddenPanels,
  isFresh,
  FRESH_HOURS,
  hidePanel,
  headlines,
  located,
  mapSpots,
  parsePrefs,
  placeThumbnail,
  raisePanel,
  shortSummary,
  toggleCollapsed,
  type PanelKind,
  type Prefs,
} from "@/lib/supervision/workspace/workspace";
import EventDetailPanel, { OpenEventContext } from "./EventDetail";
import GlobeTimeRange, { type GlobeTimeRangeState } from "@/components/equinoxe/GlobeTimeRange";
import FloatingPanel from "./FloatingPanel";
import { SendToContext, SendToDialog, type SendRequest } from "./SendTo";
import UsageBar from "./UsageBar";
import LayerControls from "./LayerControls";
import { useInvestigationData } from "@/lib/investigation/InvestigationContext";
import { collectPlaces, defaultLayers, parseLayers, visiblePlaces, type LayerPrefs, type Place } from "@/lib/supervision/workspace/layers";
import { cleanSelection } from "@/lib/supervision/workspace/links";
import { ModuleBody } from "./LabModules";
import type { WorkspaceMapProps } from "./WorkspaceMap";
import lab from "./Lab.module.css";
import styles from "./Workspace.module.css";

// Espace de travail d'une Supervision (V2) : la carte occupe tout, les panneaux flottent dessus, comme sur l'accueil.
// La disposition choisie est gardée dans CE navigateur (une par Supervision).

const WorkspaceMap = dynamic<WorkspaceMapProps>(() => import("./WorkspaceMap"), { ssr: false, loading: () => <p className={styles.note}>Chargement de la carte…</p> });

const PERIOD_OPTIONS = { pastDays: 90, futureDays: 0, spanDays: 30, selectedDays: 30 } as const;
const PRIORITIES: Priority[] = ["critique", "importante", "information"];
const BANDS: Partial<Record<PanelKind, Band>> = { summary: "standard", alerts: "expanded", timeline: "standard", notes: "standard", stats: "standard", feed: "expanded" };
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
  /** Nom de la Supervision, repris dans ce qui est envoyé vers les notes et les graphs. */
  name: string;
  /** Illustration de la région, pour une information sans photo ni lieu (la même que sur l'accueil). */
  heroImage?: string;
}

export default function Workspace({ supervisionId, events, data, header, strip, settings, heroImage, name }: WorkspaceProps) {
  const [now] = useState(() => Date.now());
  const storageKey = `sv-espace3:${supervisionId}`;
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

  // La disposition suit le compte : celle du serveur est reprise à l'ouverture (si le navigateur n'a pas été touché entre-temps),
  // et chaque changement est renvoyé au serveur après un court délai. Sans réponse du serveur, rien n'est écrasé.
  const remoteKey = `layout:${supervisionId}`;
  const remoteReady = useRef(false);
  const prefsNow = useRef(prefs);
  useEffect(() => {
    prefsNow.current = prefs;
  }, [prefs]);
  useEffect(() => {
    let cancelled = false;
    remoteReady.current = false;
    const startedWith = window.localStorage.getItem(storageKey);
    void readRemotePref(remoteKey).then(({ ok, value }) => {
      if (cancelled || !ok) return;
      const untouched = JSON.stringify(prefsNow.current) === JSON.stringify(parsePrefs(startedWith)) || !loaded.current;
      if (value && untouched) {
        const remote = parsePrefs(JSON.stringify(value));
        window.localStorage.setItem(storageKey, JSON.stringify(remote));
        setPrefs(remote);
      } else if (!value && startedWith) {
        void writeRemotePref(remoteKey, parsePrefs(startedWith));
      }
      remoteReady.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [remoteKey, storageKey]);
  useEffect(() => {
    if (!loaded.current || !remoteReady.current) return;
    const timer = window.setTimeout(() => void writeRemotePref(remoteKey, prefs), 1500);
    return () => window.clearTimeout(timer);
  }, [prefs, remoteKey]);

  // Couches « Graphs » et « Notes » : les dossiers de ce navigateur, posés sur la carte à la demande.
  const layerKey = `sv-couches:${supervisionId}`;
  const [layers, setLayers] = useState<LayerPrefs>(defaultLayers);
  const layersLoaded = useRef(false);
  useEffect(() => {
    const stored = parseLayers(window.localStorage.getItem(layerKey));
    const timer = window.setTimeout(() => {
      layersLoaded.current = true;
      setLayers(stored);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [layerKey]);
  useEffect(() => {
    if (layersLoaded.current) window.localStorage.setItem(layerKey, JSON.stringify(layers));
  }, [layers, layerKey]);
  const dossierData = useInvestigationData();
  const places = useMemo(() => visiblePlaces(collectPlaces(dossierData).places, layers), [dossierData, layers]);
  const [shownPlace, setShownPlace] = useState<Place | null>(null);

  const [theme, setTheme] = useState<Theme>("all");
  const [hiddenPriorities, setHiddenPriorities] = useState<Priority[]>([]);
  const [selected, setSelected] = useState<BoardEvent | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [focus, setFocus] = useState<BoardEvent | null>(null);
  const [open, setOpen] = useState<BoardEvent | null>(null);
  const [expanded, setExpanded] = useState<PanelKind | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [immersion, setImmersion] = useState(false);

  // « Envoyer vers » : depuis un bouton, ou depuis un mot surligné n'importe où dans l'espace de travail.
  const [sending, setSending] = useState<SendRequest | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ text: string; x: number; y: number } | null>(null);
  const onSelectText = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("[data-send-ui]") || target.closest('[role="dialog"][aria-label="Envoyer vers"]')) return;
    const raw = target instanceof HTMLTextAreaElement ? target.value.slice(target.selectionStart, target.selectionEnd) : (window.getSelection()?.toString() ?? "");
    const text = cleanSelection(raw);
    setPicked(text && raw.length <= 2000 ? { text: raw.trim(), x: Math.max(8, Math.min(e.clientX, window.innerWidth - 300)), y: Math.min(e.clientY + 12, window.innerHeight - 50) } : null);
  };
  const send = (request: SendRequest) => {
    setPicked(null);
    setSent(null);
    setSending(request);
  };
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(null), 6000);
    return () => window.clearTimeout(timer);
  }, [sent]);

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

  const left = defaultRect("filters", size.w, size.h).w + 24;
  const right = defaultRect("events", size.w, size.h).w + 24;
  const insets: [number, number, number, number] = floating ? [left, 200, right, 50] : [20, 20, 20, 20];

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

  // Période : la même bande que sur l'accueil (frise coulissante et dates « du … au … »), 90 jours d'historique, 30 jours affichés au départ.
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [periodState, setPeriodState] = useState<GlobeTimeRangeState | null>(null);
  const inPeriod = useMemo(() => {
    const start = range?.start ?? now - 30 * 86_400_000;
    const end = range?.end ?? now + 86_400_000;
    return events.filter((event) => {
      const at = Date.parse(event.at);
      return at >= start && at <= end && (theme === "all" || event.theme === theme);
    });
  }, [events, range, theme, now]);
  const periodControl = (
    <GlobeTimeRange onChange={setRange} options={PERIOD_OPTIONS} caption={null} compact initialState={periodState} onState={setPeriodState} />
  );
  const filtered = useMemo(() => inPeriod.filter((event) => !hiddenPriorities.includes(event.priority)), [inPeriod, hiddenPriorities]);
  const spots = useMemo(() => mapSpots(filtered), [filtered]);
  const news = useMemo(() => headlines(filtered), [filtered]);
  const fallbackThumbnail = countryThumbnail(data.area?.bbox);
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
    kind === "filters" || kind === "events" || kind === "period" ? null : <ModuleBody kind={kind} band={band} events={filtered} now={now} data={data} />;

  const content = (kind: PanelKind): ReactNode => {
    if (kind === "filters") {
      return (
        <div className={styles.filters}>
          {header}
          {strip}
          <UsageBar />
          {prefs.visible.includes("period") ? <p className={styles.note}>La période se règle dans le panneau « Période ».</p> : periodControl}
          <select aria-label="Thème" value={theme} onChange={(event) => setTheme(event.target.value as Theme)} className={styles.select}>
            {THEMES.map((entry) => (<option key={entry.key} value={entry.key}>{entry.label}</option>))}
          </select>
          <div className={styles.levels} role="group" aria-label="Niveaux affichés">
            {PRIORITIES.map((priority) => {
              const off = hiddenPriorities.includes(priority);
              return (
                <button key={priority} type="button" data-priority={priority} aria-pressed={!off} title={PRIORITY_LABELS[priority]} onClick={() => setHiddenPriorities((list) => (off ? list.filter((p) => p !== priority) : [...list, priority]))}>
                  <i /> {inPeriod.filter((event) => event.priority === priority).length}
                </button>
              );
            })}
          </div>
          <p className={styles.note}>
            {filtered.length - unplaced} sur la carte · {unplaced} sans position
            {unplaced > 0 ? <> · <button type="button" className={styles.link} onClick={() => setPrefs((p) => raisePanel(p, "feed"))}>tout voir</button></> : null}
          </p>
          <details className={styles.more}>
            <summary>Carte et panneaux</summary>
            <LayerControls prefs={layers} onChange={setLayers} onShow={(entry) => { setLayers((current) => ({ ...current, off: current.off.filter((key) => key !== entry.key) })); setShownPlace(entry); }} />
            <div className={styles.chips}>
              {hiddenPanels(prefs).map((kind) => (
                <button key={kind} type="button" onClick={() => setPrefs((p) => raisePanel(p, kind))}>+ {PANEL_LABELS[kind]}</button>
              ))}
              <button type="button" onClick={() => setPrefs((p) => ({ ...defaultPrefs(), basemap: p.basemap, periodDays: p.periodDays, opacity: p.opacity }))}>Disposition de départ</button>
            </div>
            <div className={styles.segment} role="group" aria-label="Fond de carte">
              {(["satellite", "sombre"] as const).map((basemap) => (
                <button key={basemap} type="button" aria-pressed={prefs.basemap === basemap} onClick={() => setPrefs((p) => ({ ...p, basemap }))}>{basemap === "sombre" ? "Sombre" : "Satellite"}</button>
              ))}
            </div>
            <label className={styles.range}>
              <span>Opacité des panneaux</span>
              <input type="range" min={OPACITY_MIN * 100} max={100} value={Math.round(prefs.opacity * 100)} onChange={(event) => setPrefs((p) => ({ ...p, opacity: Number(event.target.value) / 100 }))} />
            </label>
          </details>
        </div>
      );
    }
    if (kind === "events") {
      return news.length === 0 ? (
        <p className={styles.note}>Aucune information avec ces filtres.</p>
      ) : (
        <ul ref={cards} className={styles.cards}>
          {news.map((event) => {
            const own = event.image ? String(briefImageSrc(event.image)) : null;
            const place = own ? null : placeThumbnail(event);
            const picture = own ?? place ?? heroImage ?? fallbackThumbnail;
            const caption = own ? null : place ? "Vue du lieu" : "Illustration";
            const trust = confidence(event);
            const summary = shortSummary(event, 150);
            const chosen = selected?.id === event.id;
            return (
              <li key={event.id} data-event={event.id} data-selected={chosen || undefined}>
                <button type="button" className={styles.card} onClick={() => choose(event)} onMouseEnter={() => setHoverId(event.id)} onMouseLeave={() => setHoverId(null)} onFocus={() => setHoverId(event.id)} onBlur={() => setHoverId(null)}>
                  <span className={styles.thumb}>
                    {isFresh(event, now) ? <b className={styles.fresh}>NOUVEAU</b> : null}
                    {/* eslint-disable-next-line @next/next/no-img-element -- tuile de carte ou image d'article, déjà dimensionnée */}
                    {picture ? <img src={picture} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { if (heroImage && !e.currentTarget.src.endsWith(heroImage)) e.currentTarget.src = heroImage; }} /> : null}
                    {caption ? <em>{caption}</em> : null}
                    <span className={styles.flags}>
                      {eventFlags(event).map((flag) => (
                        <span key={flag.iso2} className={styles.flag} title={flag.name}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- petit drapeau local */}
                          <img src={`/flags/${flag.iso2.toLowerCase()}.svg`} alt={flag.name} />
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className={styles.cardText}>
                    <span className={styles.cardMeta} data-priority={event.priority}>{cardDate(event)} · {located(event) ? event.place : THEME_LABEL[event.theme]}</span>
                    <strong>{event.title}</strong>
                    {summary ? <span className={styles.cardSummary}>{summary}</span> : null}
                    <span className={styles.trust} title="Indice de confiance d'après le nombre de médias distincts. Ce n'est pas une vérification des faits.">
                      {[1, 2, 3, 4, 5].map((step) => (<i key={step} data-on={step <= trust.score || undefined} />))}
                      Confiance · {trust.label}
                    </span>
                  </span>
                </button>
                {chosen ? (
                  <div className={styles.cardActions}>
                    {event.kind === "article" ? (
                      <a href={`/briefs/${event.id.slice(2)}`} target="_blank" rel="noopener noreferrer">Lire l&apos;article Équinoxe</a>
                    ) : event.url ? (
                      <a href={event.url} target="_blank" rel="noopener noreferrer">Ouvrir l&apos;article ↗</a>
                    ) : null}
                    <button type="button" onClick={() => setOpen(event)}>Détails, sources et notes</button>
                    <button type="button" onClick={() => send({ kind: "note", text: event.title, source: event.url })}>Envoyer vers…</button>
                    {located(event) ? null : <span>Sans position sur la carte</span>}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      );
    }
    if (kind === "period") return periodControl;
    // Sur la carte, la synthèse et les alertes restent petites : un clic les ouvre en entier.
    if (kind === "summary" || kind === "alerts") {
      if (expanded === kind) return null;
      return (
        <div className={styles.teaser} onClick={() => setExpanded(kind)}>
          {blockContent(kind, "compact")}
          <button type="button" className={styles.link}>{kind === "summary" ? "Lire la synthèse complète →" : "Ouvrir les alertes →"}</button>
        </div>
      );
    }
    // Agrandi, le panneau n'est affiché qu'une fois : sinon deux copies auraient chacune leur état.
    return expanded === kind ? null : blockContent(kind, BANDS[kind] ?? "standard");
  };

  const panel = (kind: PanelKind) => (
    <FloatingPanel
      key={kind}
      title={PANEL_LABELS[kind]}
      kind={kind}
      rect={floating ? clampRect(prefs.rects[kind] ?? defaultRect(kind, size.w, size.h), size.w, size.h) : null}
      collapsed={prefs.collapsed.includes(kind)}
      auto={(kind === "filters" || kind === "summary" || kind === "alerts" || kind === "events" || kind === "period") && !prefs.rects[kind]}
      onMove={(rect) => setPrefs((p) => ({ ...p, rects: { ...p.rects, [kind]: clampRect(rect, size.w, size.h) } }))}
      onRaise={() => setPrefs((p) => raisePanel(p, kind))}
      onToggle={() => setPrefs((p) => toggleCollapsed(p, kind))}
      onExpand={kind === "filters" || kind === "events" || kind === "period" ? undefined : () => setExpanded(kind)}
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
    <SendToContext.Provider value={send}>
      <div className={`${lab.shell} ${styles.root} ${fullscreen ? styles.full : ""}`} style={rootStyle} data-floating={floating || undefined} onMouseUp={onSelectText}>
        <div ref={stageRef} className={styles.stage}>
          <div className={styles.mapArea}>
            <WorkspaceMap area={data.area} spots={spots} basemap={prefs.basemap} selected={selected} focus={focus} insets={insets} places={places} shownPlace={shownPlace} hoverId={hoverId} freshAfter={now - FRESH_HOURS * 3_600_000} onSelect={setSelected} onOpen={(event) => { setSelected(event); setOpen(event); }} />
            <div className={styles.legend}>
              <span><i className={`${styles.dotBig} ${styles.dotCritical}`} /> critique</span>
              <span><i className={styles.dotBig} /> importante</span>
              <span><i className={styles.dotSmall} /> autre information</span>
              <span><i className={styles.dotFresh} /> nouveau (24 h)</span>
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
        {picked && !sending ? (
          <div className={styles.picked} style={{ left: picked.x, top: picked.y }} data-send-ui="">
            <button type="button" onClick={() => send({ kind: "entity", text: picked.text })}>Créer une entité</button>
            <button type="button" onClick={() => send({ kind: "note", text: picked.text })}>Envoyer vers une note</button>
          </div>
        ) : null}
        {sending ? <SendToDialog request={sending} supervisionName={name} onClose={(done) => { setSending(null); setSent(done ?? null); }} /> : null}
        {sent ? <p className={styles.toast} role="status">{sent}</p> : null}
      </div>
    </SendToContext.Provider>
    </OpenEventContext.Provider>
  );
}
