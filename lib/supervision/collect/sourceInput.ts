// Sources ajoutées par l'utilisateur à une veille (flux RSS d'un média, page d'un site, chaîne Telegram publique) : lecture et
// vérification de ce qu'il saisit. Module PUR, sans réseau ni module serveur : il sert aussi bien au navigateur qu'au serveur.
// Une source n'est jamais « devinée » : ce qui n'est pas reconnu est refusé avec une raison.

import type { FeedItem } from "../../rss";

/** Nombre maximal de sources suivies par veille (décision du 15/12/2026, réglable ici, à moduler selon l'offre). */
export const MAX_SOURCES = 30;
const URL_MAX = 300;
const HANDLE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

export type SourceKind = "feed" | "telegram";
export type ParsedSource = { ok: true; kind: SourceKind; url: string; handle?: string } | { ok: false; error: string };

/** Adresse IPv4 privée, locale ou réservée : jamais lue par le serveur. */
export function isPrivateIPv4(host: string): boolean {
  const part = host.split(".").map(Number);
  if (part.length !== 4 || part.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = part;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

/** Adresse IP (v4 ou v6) privée ou locale : sert à vérifier ce que renvoie la résolution DNS d'un nom de site. */
export function isPrivateAddress(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (!lower.includes(":")) return isPrivateIPv4(lower);
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith("ff");
}

/** Raison pour laquelle le serveur ne doit PAS lire cette adresse (réseau interne, identifiants, port inhabituel), ou null. */
export function hostProblem(url: URL): string | null {
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Seules les adresses http et https sont acceptées.";
  if (url.username || url.password) return "Une adresse avec identifiant ou mot de passe est refusée.";
  if (url.port && url.port !== "80" && url.port !== "443") return "Seuls les ports habituels (80 et 443) sont acceptés.";
  const host = url.hostname.toLowerCase();
  if (host.startsWith("[") || host.includes(":")) return "Une adresse IP n'est pas acceptée : indique le nom du site.";
  if (/^\d+(\.\d+){3}$/.test(host)) return isPrivateIPv4(host) ? "Adresse du réseau interne refusée." : "Une adresse IP n'est pas acceptée : indique le nom du site.";
  if (host === "localhost" || !host.includes(".") || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) return "Adresse locale refusée.";
  return null;
}

/** Ce que l'utilisateur a saisi : un lien ou @nom Telegram, ou l'adresse d'un flux ou d'un site. Retourne la forme enregistrée. */
export function parseSource(input: unknown): ParsedSource {
  if (typeof input !== "string") return { ok: false, error: "Saisis une adresse." };
  const text = input.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
  if (!text) return { ok: false, error: "Saisis une adresse." };
  if (text.length > URL_MAX) return { ok: false, error: "Adresse trop longue." };

  const telegram = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/(?:s\/)?([^/?#\s]+)/i.exec(text);
  const handle = telegram?.[1] ?? (text.startsWith("@") ? text.slice(1) : null);
  if (handle !== null) {
    if (handle.startsWith("+") || handle.toLowerCase() === "joinchat") return { ok: false, error: "Un lien d'invitation à un groupe privé n'est pas pris en charge : seules les chaînes publiques le sont." };
    if (!HANDLE.test(handle)) return { ok: false, error: "Nom de chaîne Telegram invalide (5 à 32 caractères : lettres, chiffres, _)." };
    return { ok: true, kind: "telegram", url: `https://t.me/s/${handle}`, handle };
  }

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: "Adresse invalide." };
  }
  const problem = hostProblem(url);
  if (problem) return { ok: false, error: problem };
  url.hash = "";
  return { ok: true, kind: "feed", url: url.toString() };
}

/** Nom lisible d'une source enregistrée. */
export function sourceLabel(url: string): string {
  const parsed = parseSource(url);
  if (parsed.ok && parsed.kind === "telegram") return `Telegram · ${parsed.handle}`;
  try {
    return new URL(url).hostname.replace(/^www\./, "") + (new URL(url).pathname.length > 1 ? new URL(url).pathname.replace(/\/$/, "") : "");
  } catch {
    return url;
  }
}

interface Post {
  channel: string;
  url: string;
  text: string;
  imageUrl: string | null;
  publishedAt: string | null;
}

/** Messages d'une chaîne Telegram présentés comme des éléments de flux : le titre est la première ligne qui a du sens. */
export function telegramItems(posts: readonly Post[]): FeedItem[] {
  return posts.flatMap((post) => {
    const flat = post.text.replace(/\s+/g, " ").trim();
    if (!flat) return [];
    const first = post.text.split(/\n/).map((line) => line.trim()).find((line) => line.length >= 15) ?? flat;
    const title = first.length > 200 ? `${first.slice(0, 199).trimEnd()}…` : first;
    return [{ title, url: post.url, domain: `t.me/${post.channel}`, publishedAt: post.publishedAt, imageUrl: post.imageUrl, excerpt: flat.length > 600 ? `${flat.slice(0, 599).trimEnd()}…` : flat }];
  });
}
