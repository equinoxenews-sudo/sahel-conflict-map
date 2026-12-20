// Lecture et vérification des sources ajoutées à une veille. Serveur uniquement : les adresses viennent de l'utilisateur et passent
// par fetchPublicText (jamais de lecture du réseau interne). Sans IA.

import { parseFeedXml, type FeedItem, type FeedRead } from "../../rss";
import { fetchPublicText } from "../../safeFetch";
import { fetchChannel, fetchChannelChecked } from "../../telegram";
import { parseSource, telegramItems } from "./sourceInput";

/** Dernières publications d'une source enregistrée ; liste vide si elle ne répond pas (une source en panne n'arrête pas les autres). */
export async function fetchSource(url: string): Promise<FeedItem[]> {
  const source = parseSource(url);
  if (!source.ok) return [];
  if (source.kind === "telegram") return telegramItems(await fetchChannel(source.handle!));
  const page = await fetchPublicText(source.url, { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" });
  return (page?.ok ? parseFeedXml(page.text) : null) ?? [];
}

/** Comme fetchSource, mais une panne (réseau, refus, page qui n'est pas un flux) est distinguée d'une source lisible sans publication. */
export async function fetchSourceChecked(url: string): Promise<FeedRead> {
  const source = parseSource(url);
  if (!source.ok) return { items: [], error: "adresse invalide" };
  if (source.kind === "telegram") {
    const read = await fetchChannelChecked(source.handle!);
    return { items: telegramItems(read.posts), error: read.error };
  }
  const page = await fetchPublicText(source.url, { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" });
  if (!page) return { items: [], error: "injoignable" };
  if (!page.ok) return { items: [], error: `HTTP ${page.status}` };
  const items = parseFeedXml(page.text);
  return items ? { items, error: null } : { items: [], error: "document illisible" };
}

export type SourceCheck = { ok: true; url: string; kind: "feed" | "telegram"; items: number; discovered: boolean } | { ok: false; error: string };

const COMMON_PATHS = ["/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml", "/feed/rss"];

/** Adresses de flux déclarées par une page (balises <link rel="alternate" type="application/rss+xml">). */
export function feedLinksOf(html: string, base: string): string[] {
  const out: string[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/rel\s*=\s*["']?alternate/i.test(tag) || !/type\s*=\s*["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) continue;
    try {
      out.push(new URL(href.replace(/&amp;/g, "&"), base).toString());
    } catch {
      // adresse illisible : ignorée
    }
  }
  return [...new Set(out)];
}

/** Vérifie ce que l'utilisateur veut suivre : la chaîne Telegram existe et a des messages publics, ou l'adresse est un flux (ou un site dont on retrouve le flux). */
export async function checkSource(input: string): Promise<SourceCheck> {
  const source = parseSource(input);
  if (!source.ok) return source;
  if (source.kind === "telegram") {
    const posts = await fetchChannel(source.handle!);
    return posts.length > 0 ? { ok: true, url: source.url, kind: "telegram", items: posts.length, discovered: false } : { ok: false, error: "Chaîne introuvable, privée ou sans message public." };
  }
  const page = await fetchPublicText(source.url, { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.5" });
  if (!page) return { ok: false, error: "Adresse injoignable ou refusée." };
  if (!page.ok) return { ok: false, error: `Le site répond « ${page.status} » : il n'est pas lisible.` };
  const direct = parseFeedXml(page.text);
  if (direct) return direct.length > 0 ? { ok: true, url: source.url, kind: "feed", items: direct.length, discovered: false } : { ok: false, error: "Ce flux ne contient aucun article." };

  // Une page de site : on cherche son flux, d'abord celui qu'elle déclare, puis les adresses habituelles.
  const origin = new URL(page.url).origin;
  const candidates = [...feedLinksOf(page.text, page.url), ...COMMON_PATHS.map((path) => `${origin}${path}`)].slice(0, 8);
  for (const candidate of candidates) {
    const parsed = parseSource(candidate);
    if (!parsed.ok) continue;
    const attempt = await fetchPublicText(parsed.url, { timeoutMs: 5000, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5" });
    const items = attempt?.ok ? parseFeedXml(attempt.text) : null;
    if (items && items.length > 0) return { ok: true, url: parsed.url, kind: "feed", items: items.length, discovered: true };
  }
  return { ok: false, error: "Aucun flux RSS trouvé sur ce site. Colle l'adresse du flux, ou une chaîne Telegram." };
}
