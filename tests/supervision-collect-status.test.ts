import assert from "node:assert/strict";
import test from "node:test";
import { fetchFeedChecked } from "../lib/rss";
import { fetchChannelChecked } from "../lib/telegram";
import { collectStatus } from "../lib/supervision/collect/run";

const EMPTY_RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Vide</title></channel></rss>`;
const ONE_ITEM_RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><item><title>Un titre</title><link>https://example.com/a</link></item></channel></rss>`;

async function withFetch<T>(impl: typeof fetch, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const originalError = console.error;
  globalThis.fetch = impl;
  console.error = () => undefined;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
    console.error = originalError;
  }
}

test("un flux lu sans article n'est pas une panne", async () => {
  const read = await withFetch((async () => new Response(EMPTY_RSS, { status: 200 })) as typeof fetch, () => fetchFeedChecked("https://example.com/rss"));
  assert.equal(read.error, null);
  assert.deepEqual(read.items, []);
});

test("un flux avec un article est lu sans erreur", async () => {
  const read = await withFetch((async () => new Response(ONE_ITEM_RSS, { status: 200 })) as typeof fetch, () => fetchFeedChecked("https://example.com/rss"));
  assert.equal(read.error, null);
  assert.equal(read.items.length, 1);
});

test("une réponse HTTP en erreur, un document illisible et une coupure réseau sont des pannes", async () => {
  const http = await withFetch((async () => new Response("", { status: 503 })) as typeof fetch, () => fetchFeedChecked("https://example.com/rss"));
  assert.equal(http.error, "HTTP 503");
  const html = await withFetch((async () => new Response("<html><body>Bloqué</body></html>", { status: 200 })) as typeof fetch, () => fetchFeedChecked("https://example.com/rss"));
  assert.equal(html.error, "document illisible");
  const down = await withFetch((async () => { throw new TypeError("fetch failed"); }) as typeof fetch, () => fetchFeedChecked("https://example.com/rss"));
  assert.equal(down.error, "réseau injoignable");
  assert.deepEqual(down.items, []);
});

test("une chaîne Telegram en erreur est une panne, une page lue sans message ne l'est pas", async () => {
  const blocked = await withFetch((async () => new Response("", { status: 429 })) as typeof fetch, () => fetchChannelChecked("chaine"));
  assert.equal(blocked.error, "HTTP 429");
  const empty = await withFetch((async () => new Response("<html><body>Aucun message</body></html>", { status: 200 })) as typeof fetch, () => fetchChannelChecked("chaine"));
  assert.equal(empty.error, null);
  assert.deepEqual(empty.posts, []);
});

test("statut d'un passage : une collecte sans nouveauté est terminée, une panne partielle ou totale ne l'est jamais", () => {
  assert.equal(collectStatus({ queries: 4, failedQueries: 0, failedSources: 0 }), "ok", "toutes les recherches ont répondu, même vides");
  assert.equal(collectStatus({ queries: 4, failedQueries: 1, failedSources: 0 }), "partial");
  assert.equal(collectStatus({ queries: 4, failedQueries: 0, failedSources: 2 }), "partial", "une source ajoutée en panne ne passe pas pour une réussite complète");
  assert.equal(collectStatus({ queries: 4, failedQueries: 4, failedSources: 0 }), "failed");
});
