// Supervision V2 : logique pure de l'espace de travail (carte plein écran, panneaux flottants). Sans réseau ni React, testée.

import { flagsInText, type FlagMention } from "../../flagMentions";
import type { BoardEvent, Priority } from "../dashboard/fixtures";

export type PanelKind = "filters" | "summary" | "alerts" | "events" | "timeline" | "notes" | "stats" | "feed" | "period";
export const PANEL_LABELS: Record<PanelKind, string> = { filters: "Affichage", summary: "Synthèse", alerts: "Alertes", events: "À la une", timeline: "Chronologie", notes: "Notes et analyses", stats: "Statistiques", feed: "Toutes les infos", period: "Période" };

/** Une information « nouvelle » : publiée il y a moins de 24 heures. */
export const FRESH_HOURS = 24;
export const isFresh = (event: { at: string }, now: number, hours: number = FRESH_HOURS): boolean => {
  const age = now - Date.parse(event.at);
  return Number.isFinite(age) && age < hours * 3_600_000 && age > -12 * 3_600_000;
};
const PANELS = Object.keys(PANEL_LABELS) as PanelKind[];

export type Basemap = "sombre" | "satellite";
export const PERIOD_CHOICES: readonly { days: number; label: string }[] = [
  { days: 1, label: "24 h" },
  { days: 7, label: "7 j" },
  { days: 30, label: "30 j" },
  { days: 90, label: "90 j" },
];
export const OPACITY_MIN = 0.55;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Prefs {
  basemap: Basemap;
  periodDays: number;
  opacity: number;
  /** Panneaux affichés ; le dernier de la liste est au-dessus. */
  visible: PanelKind[];
  collapsed: PanelKind[];
  /** Seulement les panneaux que l'utilisateur a déplacés ou redimensionnés. */
  rects: Partial<Record<PanelKind, Rect>>;
}

export function defaultPrefs(): Prefs {
  return { basemap: "satellite", periodDays: 30, opacity: 0.86, visible: ["filters", "alerts", "events", "summary"], collapsed: [], rects: {} };
}

const isRect = (value: unknown): value is Rect => !!value && typeof value === "object" && (["x", "y", "w", "h"] as const).every((key) => Number.isFinite((value as Rect)[key]));

/** Relit des préférences enregistrées dans le navigateur : tout ce qui est inconnu ou en double est ignoré. */
export function parsePrefs(text: string | null): Prefs {
  const base = defaultPrefs();
  if (!text) return base;
  try {
    const raw = JSON.parse(text) as Partial<Prefs> | null;
    if (!raw || typeof raw !== "object") return base;
    const known = (value: unknown): PanelKind[] => (Array.isArray(value) ? [...new Set(value.filter((kind): kind is PanelKind => PANELS.includes(kind as PanelKind)))] : []);
    const visible = Array.isArray(raw.visible) ? known(raw.visible) : base.visible;
    const rects: Prefs["rects"] = {};
    for (const [kind, rect] of Object.entries(raw.rects ?? {})) if (PANELS.includes(kind as PanelKind) && isRect(rect)) rects[kind as PanelKind] = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
    return {
      basemap: raw.basemap === "sombre" ? "sombre" : "satellite",
      periodDays: PERIOD_CHOICES.some((choice) => choice.days === raw.periodDays) ? (raw.periodDays as number) : base.periodDays,
      opacity: Number.isFinite(raw.opacity) ? Math.min(1, Math.max(OPACITY_MIN, raw.opacity as number)) : base.opacity,
      visible: visible.includes("filters") ? visible : ["filters", ...visible],
      collapsed: known(raw.collapsed),
      rects,
    };
  } catch {
    return base;
  }
}

export const hiddenPanels = (prefs: Prefs): PanelKind[] => PANELS.filter((kind) => !prefs.visible.includes(kind));
export const hidePanel = (prefs: Prefs, kind: PanelKind): Prefs => (kind === "filters" ? prefs : { ...prefs, visible: prefs.visible.filter((other) => other !== kind) });
/** Affiche un panneau, ou le passe au-dessus des autres. */
export const raisePanel = (prefs: Prefs, kind: PanelKind): Prefs => (prefs.visible[prefs.visible.length - 1] === kind ? prefs : { ...prefs, visible: [...prefs.visible.filter((other) => other !== kind), kind] });
export const toggleCollapsed = (prefs: Prefs, kind: PanelKind): Prefs => ({ ...prefs, collapsed: prefs.collapsed.includes(kind) ? prefs.collapsed.filter((other) => other !== kind) : [...prefs.collapsed, kind] });

/** Garde un panneau entièrement dans la carte. */
export function clampRect(rect: Rect, width: number, height: number): Rect {
  const w = Math.round(Math.min(Math.max(180, rect.w), Math.max(180, width)));
  const h = Math.round(Math.min(Math.max(120, rect.h), Math.max(120, height)));
  return { w, h, x: Math.round(Math.min(Math.max(0, rect.x), Math.max(0, width - w))), y: Math.round(Math.min(Math.max(0, rect.y), Math.max(0, height - h))) };
}

/** Disposition de départ : affichage en haut à gauche, alertes dessous, informations à droite, synthèse en haut au centre. */
export function defaultRect(kind: PanelKind, width: number, height: number): Rect {
  const side = width < 900 ? 196 : 224;
  const news = width < 900 ? 250 : width < 1300 ? 320 : 360;
  const filtersH = Math.min(430, height - 160);
  const centre = side + 24;
  const rects: Record<PanelKind, Rect> = {
    filters: { x: 12, y: 12, w: side, h: filtersH },
    alerts: { x: 12, y: height - 132, w: side, h: 120 },
    events: { x: width - 12 - news, y: 12, w: news, h: Math.min(600, height - 58) },
    summary: { x: centre, y: 12, w: Math.max(260, Math.min(430, width - side - news - 48)), h: 230 },
    timeline: { x: centre, y: height - 262, w: 340, h: 250 },
    notes: { x: centre + 40, y: height - 320, w: 320, h: 270 },
    stats: { x: centre + 80, y: height - 380, w: 320, h: 250 },
    feed: { x: centre, y: 370, w: 400, h: height - 390 },
    period: { x: centre + 20, y: height - 210, w: 300, h: 170 },
  };
  return clampRect(rects[kind], width, height);
}

/** Une « grosse » information : un article Équinoxe, ou un événement de priorité importante ou critique. */
export const isMajor = (event: BoardEvent): boolean => event.kind === "article" || event.priority !== "information";

/** Fiches « à la une » : les grosses informations d'abord, puis toutes les autres, dans la limite d'une liste lisible. */
export function headlines(events: readonly BoardEvent[], max = 60): BoardEvent[] {
  return [...events.filter(isMajor), ...events.filter((event) => !isMajor(event))].slice(0, max);
}

export interface Confidence {
  /** 1 à 5. */
  score: number;
  media: number;
  label: string;
}

/**
 * Indice de confiance : le nombre de médias DISTINCTS qui portent l'information, plafonné à 4 sur 5 tant qu'elle n'est pas confirmée.
 * C'est un repère de recoupement, pas une vérification : des médias qui se recopient comptent quand même séparément.
 */
export function confidence(event: BoardEvent): Confidence {
  const names = new Set([...(event.domains ?? []), ...(event.story?.members.map((member) => member.source) ?? [])].filter(Boolean).map((name) => String(name).toLowerCase()));
  const media = Math.max(1, names.size);
  const score = event.verification === "confirme" ? 5 : media >= 5 ? 4 : media >= 3 ? 3 : media;
  const sources = media > 1 ? `${media} médias` : "1 média";
  return { score, media, label: event.verification === "confirme" ? `confirmé · ${sources}` : sources };
}

/** Pays cités par l'information (titre et résumé), sinon son lieu : de quoi afficher leurs drapeaux. */
export function eventFlags(event: BoardEvent, max = 3): FlagMention[] {
  const cited = flagsInText(`${event.title} ${event.summary ?? ""}`, max);
  return cited.length ? cited : flagsInText(event.place, max);
}

const cardDay = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const cardHour = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** Date et heure d'une fiche. Un signalement n'a qu'un jour : aucune heure n'est inventée. */
export function cardDate(event: BoardEvent): string {
  const at = new Date(event.at);
  return event.kind === "signal" ? cardDay.format(at) : `${cardDay.format(at)} à ${cardHour.format(at)}`;
}

/** Court résumé affichable ; null quand la source ne donne rien de plus que son titre (rien n'est inventé). */
export function shortSummary(event: BoardEvent, max = 200): string | null {
  const flat = (value: string) => value.toLocaleLowerCase("fr-FR").replace(/[^\p{L}\p{N}]+/gu, "");
  const text = (event.summary ?? "").replace(/<[^>]*>/g, " ").replace(/&[a-z]+;/gi, " ").replace(/\s+/g, " ").trim();
  if (text.length < 40 || flat(text).startsWith(flat(event.title).slice(0, 40))) return null;
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, "")}…` : text;
}

const satelliteTile = (lat: number, lon: number, z: number): string => {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
};

/** Vue satellite du lieu d'un événement (une tuile) : une vue du lieu, pas une photo de l'événement. */
export function placeThumbnail(event: BoardEvent): string | null {
  if (event.lat === undefined || event.lon === undefined) return null;
  return satelliteTile(event.lat, event.lon, event.geo?.precision === "zone" ? 9 : 13);
}

/** Illustration d'une information sans lieu : une vue large du pays surveillé. */
export function countryThumbnail(bbox: [number, number, number, number] | undefined): string | null {
  // Plutôt vers le sud du cadre : au Sahel, le centre géométrique tombe souvent en plein désert, sans rien à voir.
  return bbox ? satelliteTile(bbox[1] + (bbox[3] - bbox[1]) * 0.28, (bbox[0] + bbox[2]) / 2, 7) : null;
}

export interface MapSpot {
  key: string;
  lat: number;
  lon: number;
  /** « zone » : une région, pas un point précis. */
  zone: boolean;
  priority: Priority;
  /** Au moins une grosse information à cet endroit : repère en grand, sinon simple point. */
  major: boolean;
  events: BoardEvent[];
}

const RANK: Record<Priority, number> = { critique: 0, importante: 1, information: 2 };
export const located = (event: BoardEvent): event is BoardEvent & { lat: number; lon: number } => event.lat !== undefined && event.lon !== undefined;

/** Un repère par position : les événements au même endroit sont comptés ensemble, jamais écartés artificiellement. */
export function mapSpots(events: readonly BoardEvent[]): MapSpot[] {
  const spots = new Map<string, MapSpot>();
  for (const event of events) {
    if (!located(event)) continue;
    const zone = event.geo?.precision === "zone";
    const key = `${event.lat.toFixed(3)},${event.lon.toFixed(3)},${zone ? "z" : "p"}`;
    const spot = spots.get(key);
    if (!spot) spots.set(key, { key, lat: event.lat, lon: event.lon, zone, priority: event.priority, major: isMajor(event), events: [event] });
    else {
      spot.events.push(event);
      if (isMajor(event)) spot.major = true;
      if (RANK[event.priority] < RANK[spot.priority]) spot.priority = event.priority;
    }
  }
  // Les plus graves sont dessinés en dernier, donc au-dessus.
  return [...spots.values()].sort((a, b) => RANK[b.priority] - RANK[a.priority]);
}

/** Nombre de publications derrière une fiche (la sienne et celles regroupées) : jamais un indice de véracité. */
export const publicationCount = (event: BoardEvent): number => Math.max(event.publications, 1 + (event.story?.members.length ?? 0));
