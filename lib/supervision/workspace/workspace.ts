// Supervision V2 : logique pure de l'espace de travail (carte au centre, blocs autour). Sans réseau ni React, testée.

import type { BoardEvent, Priority } from "../dashboard/fixtures";

export type BlockKind = "summary" | "alerts" | "timeline" | "notes" | "stats";
export type Column = "a" | "b";
export const BLOCK_LABELS: Record<BlockKind, string> = { summary: "Synthèse", alerts: "Alertes", timeline: "Chronologie", notes: "Notes et analyses", stats: "Statistiques" };
const BLOCKS = Object.keys(BLOCK_LABELS) as BlockKind[];

export type Basemap = "sombre" | "satellite";
export const PERIOD_CHOICES: readonly { days: number; label: string }[] = [
  { days: 1, label: "24 h" },
  { days: 7, label: "7 j" },
  { days: 30, label: "30 j" },
  { days: 90, label: "90 j" },
];

export interface Prefs {
  basemap: Basemap;
  periodDays: number;
  /** Blocs affichés, par colonne et dans l'ordre ; un bloc absent des deux colonnes est masqué. */
  columns: Record<Column, BlockKind[]>;
  collapsed: BlockKind[];
}

export function defaultPrefs(): Prefs {
  return { basemap: "sombre", periodDays: 30, columns: { a: ["summary", "timeline"], b: ["alerts", "notes"] }, collapsed: [] };
}

/** Relit des préférences enregistrées dans le navigateur : tout ce qui est inconnu ou en double est ignoré. */
export function parsePrefs(text: string | null): Prefs {
  const base = defaultPrefs();
  if (!text) return base;
  try {
    const raw = JSON.parse(text) as Partial<Prefs> | null;
    if (!raw || typeof raw !== "object") return base;
    const seen = new Set<BlockKind>();
    const list = (value: unknown): BlockKind[] =>
      (Array.isArray(value) ? value : []).filter((kind): kind is BlockKind => {
        if (!BLOCKS.includes(kind as BlockKind) || seen.has(kind as BlockKind)) return false;
        seen.add(kind as BlockKind);
        return true;
      });
    return {
      basemap: raw.basemap === "satellite" ? "satellite" : "sombre",
      periodDays: PERIOD_CHOICES.some((choice) => choice.days === raw.periodDays) ? (raw.periodDays as number) : base.periodDays,
      columns: raw.columns ? { a: list(raw.columns.a), b: list(raw.columns.b) } : base.columns,
      collapsed: Array.isArray(raw.collapsed) ? raw.collapsed.filter((kind) => BLOCKS.includes(kind)) : [],
    };
  } catch {
    return base;
  }
}

export const hiddenBlocks = (prefs: Prefs): BlockKind[] => BLOCKS.filter((kind) => !prefs.columns.a.includes(kind) && !prefs.columns.b.includes(kind));

export function toggleCollapsed(prefs: Prefs, kind: BlockKind): Prefs {
  return { ...prefs, collapsed: prefs.collapsed.includes(kind) ? prefs.collapsed.filter((other) => other !== kind) : [...prefs.collapsed, kind] };
}

export function hideBlock(prefs: Prefs, kind: BlockKind): Prefs {
  return { ...prefs, columns: { a: prefs.columns.a.filter((other) => other !== kind), b: prefs.columns.b.filter((other) => other !== kind) } };
}

/** Réaffiche un bloc au bas de la colonne la moins remplie. */
export function showBlock(prefs: Prefs, kind: BlockKind): Prefs {
  if (!hiddenBlocks(prefs).includes(kind)) return prefs;
  const column: Column = prefs.columns.a.length <= prefs.columns.b.length ? "a" : "b";
  return { ...prefs, columns: { ...prefs.columns, [column]: [...prefs.columns[column], kind] } };
}

/** « up » / « down » : dans sa colonne ; « swap » : passe au bas de l'autre colonne. */
export function moveBlock(prefs: Prefs, kind: BlockKind, move: "up" | "down" | "swap"): Prefs {
  const column: Column | null = prefs.columns.a.includes(kind) ? "a" : prefs.columns.b.includes(kind) ? "b" : null;
  if (!column) return prefs;
  const list = [...prefs.columns[column]];
  const index = list.indexOf(kind);
  if (move === "swap") {
    const other: Column = column === "a" ? "b" : "a";
    list.splice(index, 1);
    return { ...prefs, columns: { ...prefs.columns, [column]: list, [other]: [...prefs.columns[other], kind] } };
  }
  const target = index + (move === "up" ? -1 : 1);
  if (target < 0 || target >= list.length) return prefs;
  [list[index], list[target]] = [list[target], list[index]];
  return { ...prefs, columns: { ...prefs.columns, [column]: list } };
}

export interface MapSpot {
  key: string;
  lat: number;
  lon: number;
  /** « zone » : une région, pas un point précis. */
  zone: boolean;
  priority: Priority;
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
    if (!spot) spots.set(key, { key, lat: event.lat, lon: event.lon, zone, priority: event.priority, events: [event] });
    else {
      spot.events.push(event);
      if (RANK[event.priority] < RANK[spot.priority]) spot.priority = event.priority;
    }
  }
  // Les plus graves sont dessinés en dernier, donc au-dessus.
  return [...spots.values()].sort((a, b) => RANK[b.priority] - RANK[a.priority]);
}

/** Nombre de publications derrière une fiche (la sienne et celles regroupées) : jamais un indice de véracité. */
export const publicationCount = (event: BoardEvent): number => Math.max(event.publications, 1 + (event.story?.members.length ?? 0));
