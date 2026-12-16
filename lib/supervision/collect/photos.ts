// Photo d'une publication dont le flux n'en donne pas : lue sur la page de l'article, quand le lien mène directement au média.
// Les liens de Google Actualités ne sont pas suivis : ils ne mènent pas à l'article sans une porte que Google ne propose pas.
// Temps et nombre bornés : une photo absente ne doit jamais faire échouer ni ralentir sensiblement une collecte.
import { extractImageUrl } from "../../articleSummary";
import type { PublicText } from "../../safeFetch";
import type { ItemRow } from "./normalize";

export type PageReader = (url: string, options?: { timeoutMs?: number; maxBytes?: number; accept?: string }) => Promise<PublicText | null>;

const MAX_PAGES = 24;
const PARALLEL = 6;
const BUDGET_MS = 6_000;

const leadsToTheMedia = (url: string) => {
  try {
    return new URL(url).hostname !== "news.google.com";
  } catch {
    return false;
  }
};

/** Complète `image_url` des publications qui n'en ont pas ; les plus récentes d'abord. */
export async function addPagePhotos(rows: ItemRow[], read: PageReader, budgetMs: number = BUDGET_MS): Promise<number> {
  const deadline = Date.now() + budgetMs;
  const todo = rows.filter((row) => !row.image_url && leadsToTheMedia(row.url)).sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, MAX_PAGES);
  let found = 0;
  let next = 0;
  async function worker() {
    while (next < todo.length) {
      const row = todo[next++];
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      const page = await read(row.url, { timeoutMs: Math.min(remaining, 4000), maxBytes: 600_000, accept: "text/html" }).catch(() => null);
      const image = page?.ok ? extractImageUrl(page.text, page.url) : null;
      if (image) {
        row.image_url = image;
        found++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, worker));
  return found;
}
