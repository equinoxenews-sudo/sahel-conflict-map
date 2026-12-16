import assert from "node:assert/strict";
import test from "node:test";
import { normalizeFeedItem, type ItemRow } from "../lib/supervision/collect/normalize";
import { addPagePhotos } from "../lib/supervision/collect/photos";

const NOW = new Date("2026-12-16T08:00:00Z");
const item = (url: string, imageUrl: string | null) => ({ title: "Attaque au Nigeria", url, domain: new URL(url).hostname, publishedAt: "2026-12-16T06:00:00Z", imageUrl, excerpt: "" });
const row = (url: string, extra: Partial<ItemRow> = {}): ItemRow => ({ url_canonical: url, url, title: "t", excerpt: null, source_kind: "rss", source_name: null, published_at: "2026-12-16T06:00:00Z", ...extra });

test("la photo donnée par le flux est gardée, rien n'est ajouté quand il n'y en a pas", () => {
  const withPhoto = normalizeFeedItem(item("https://media.example/a", "https://media.example/p.jpg"), { kind: "rss", now: NOW, maxAgeDays: 30 });
  const without = normalizeFeedItem(item("https://media.example/b", null), { kind: "rss", now: NOW, maxAgeDays: 30 });
  assert.equal(withPhoto.ok && withPhoto.row.image_url, "https://media.example/p.jpg");
  assert.equal(without.ok && "image_url" in without.row, false);
});

test("la photo de la page complète la publication ; les liens Google Actualités ne sont pas lus", async () => {
  const read: string[] = [];
  const rows = [row("https://media.example/a"), row("https://news.google.com/rss/articles/abc"), row("https://media.example/c", { image_url: "https://media.example/deja.jpg" })];
  const found = await addPagePhotos(rows, async (url) => {
    read.push(url);
    return { ok: true, status: 200, url, text: '<meta property="og:image" content="/une.jpg">' };
  });
  assert.equal(found, 1);
  assert.deepEqual(read, ["https://media.example/a"]);
  assert.equal(rows[0].image_url, "https://media.example/une.jpg");
  assert.equal(rows[1].image_url, undefined);
});

test("une page illisible ou un lecteur qui échoue n'interrompt rien", async () => {
  const rows = [row("https://media.example/a"), row("https://media.example/b")];
  const found = await addPagePhotos(rows, async (url) => {
    if (url.endsWith("a")) throw new Error("réseau");
    return { ok: false, status: 403, url, text: "" };
  });
  assert.equal(found, 0);
});
