// Photo d'un avion d'après son code OACI, via l'API publique de Planespotters.net (sans clé). Conditions d'usage à respecter
// (https://www.planespotters.net/photo/api) : appel fait par le NAVIGATEUR (jamais par le serveur, pas de relais), image affichée
// telle que renvoyée, nom du photographe visible à côté, vignette qui renvoie vers la page de la photo, réponse gardée en mémoire
// 24 h au plus, aucune image enregistrée. Ici : un cache en mémoire de l'onglet, rien d'écrit sur disque.

export interface AircraftPhoto {
  src: string;
  link: string;
  photographer: string;
}

const API = "https://api.planespotters.net/pub/photos/hex/";
const OK_TTL_MS = 6 * 60 * 60 * 1000; // bien en dessous des 24 h permises
const ERROR_TTL_MS = 5 * 60 * 1000; // réseau en panne ou limite atteinte : on réessaie plus tard, sans marteler
const MAX_PARALLEL = 3;

interface Entry {
  at: number;
  ttl: number;
  promise: Promise<AircraftPhoto | null>;
}

const cache = new Map<string, Entry>();
let running = 0;
const waiting: Array<() => void> = [];

function acquire(): Promise<void> {
  if (running < MAX_PARALLEL) {
    running++;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(() => { running++; resolve(); }));
}

function release() {
  running--;
  waiting.shift()?.();
}

/** Garde seulement une adresse https vers l'API ou le CDN de Planespotters : on n'affiche jamais une adresse d'origine inconnue. */
export function isPlanespottersUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "planespotters.net" || url.hostname.endsWith(".planespotters.net") || url.hostname.endsWith(".plnspttrs.net"));
  } catch {
    return false;
  }
}

/** Lit la réponse de l'API : null quand il n'y a pas de photo ou que la réponse n'a pas la forme attendue. */
export function parsePhoto(data: unknown): AircraftPhoto | null {
  const first = (data as { photos?: Array<Record<string, unknown>> } | null)?.photos?.[0];
  if (!first) return null;
  const src = (first.thumbnail as { src?: unknown } | undefined)?.src;
  const link = first.link;
  const photographer = first.photographer;
  if (!isPlanespottersUrl(src) || !isPlanespottersUrl(link) || typeof photographer !== "string" || !photographer.trim()) return null;
  return { src, link, photographer: photographer.trim().slice(0, 80) };
}

async function request(hex: string): Promise<{ photo: AircraftPhoto | null; failed: boolean }> {
  await acquire();
  try {
    const res = await fetch(`${API}${hex}`);
    if (!res.ok) return { photo: null, failed: true };
    return { photo: parsePhoto(await res.json()), failed: false };
  } catch {
    return { photo: null, failed: true };
  } finally {
    release();
  }
}

export function loadPhoto(hex: string): Promise<AircraftPhoto | null> {
  const key = hex.toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(key)) return Promise.resolve(null);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.promise;
  const entry: Entry = { at: Date.now(), ttl: OK_TTL_MS, promise: Promise.resolve(null) };
  entry.promise = request(key).then(({ photo, failed }) => {
    if (failed) entry.ttl = ERROR_TTL_MS;
    return photo;
  });
  cache.set(key, entry);
  return entry.promise;
}
