// Textes des vignettes de veille (module pur, testé). Heure de Paris, comme tout le site.

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/** « 17 déc. 2026 07h17 » (heure de Paris). */
export function formatUpdated(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")} ${get("hour")}h${get("minute")}`;
}

export interface TileLines {
  /** « 17 infos à traiter » ; vide tant que les chiffres ne sont pas connus. */
  toProcess: string;
  important: string;
  critical: string;
  updated: string;
}

export function tileLines(state: string, summary: { toProcess: number; important: number; critical: number; updatedAt: string | null; iso2?: string | null } | undefined): TileLines {
  const counted = summary !== undefined && state !== "draft" && state !== "initializing";
  return {
    toProcess: counted ? (summary.toProcess > 0 ? plural(summary.toProcess, "info à traiter", "infos à traiter") : "Rien à traiter") : "",
    important: counted && summary.toProcess > 0 ? plural(summary.important, "importante", "importantes") : "",
    critical: counted && summary.toProcess > 0 ? plural(summary.critical, "critique", "critiques") : "",
    updated: summary === undefined ? "" : summary.updatedAt ? `Actualisé le ${formatUpdated(summary.updatedAt)}` : "Pas encore actualisée",
  };
}
