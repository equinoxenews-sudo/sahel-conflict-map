import assert from "node:assert/strict";
import test from "node:test";
import { translatePublications } from "../lib/supervision/translate/run";
import type { Db } from "../lib/supervision/core/store";

const CONFIG = { apiKey: "test", monthlyCapUsd: 5 };
const CONTEXT = { ownerId: "o", supervisionId: "s", runId: "r" };
const rows = [
  { ai_important: false, sv_items: { id: "a", title: "A", excerpt: null, title_fr: null, published_at: "2026-12-16T06:00:00Z" } },
  { ai_important: true, sv_items: { id: "b", title: "B", excerpt: null, title_fr: null, published_at: "2026-12-10T06:00:00Z" } },
  { ai_important: true, sv_items: { id: "c", title: "C", excerpt: null, title_fr: "déjà", published_at: "2026-12-16T06:00:00Z" } },
];

/** Base minimale : une lecture, des mises à jour notées, le registre de budget accepte ou refuse. */
function fakeDb(options: { allow?: boolean; readError?: string } = {}) {
  const updates: [string, unknown][] = [];
  const reservations: Record<string, unknown>[] = [];
  const chain = () => {
    const query: Record<string, unknown> = {};
    for (const name of ["select", "eq", "is", "order"]) query[name] = () => query;
    query.limit = async () => (options.readError ? { data: null, error: { message: options.readError } } : { data: rows, error: null });
    query.update = (value: unknown) => ({ eq: async (_: string, id: string) => (updates.push([id, value]), { error: null }) });
    return query;
  };
  const db = {
    from: chain,
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "sv_reserve_ai_budget") reservations.push(args);
      return { data: { ok: options.allow !== false }, error: null };
    },
  } as unknown as Db;
  return { db, updates, reservations };
}

const answer = async () => ({ text: '[{"n":1,"titre":"B fr","resume":null},{"n":2,"titre":"A fr","resume":null}]', usage: { inputTokens: 100, outputTokens: 50 } });

test("les importantes d'abord, jamais deux fois, et 30 % du plafond restent à la veille", async () => {
  const { db, updates, reservations } = fakeDb();
  const out = await translatePublications(CONTEXT, CONFIG, db, { call: answer as never });
  assert.equal(out.translated, 2);
  assert.deepEqual(updates.map(([id]) => id), ["b", "a"]);
  assert.equal(reservations[0].p_service_reserve, 1.5);
  assert.equal(reservations[0].p_essential, false);
});

test("part réservée atteinte, ou colonne absente : aucun appel", async () => {
  const never = async () => assert.fail("aucun appel attendu");
  const refused = await translatePublications(CONTEXT, CONFIG, fakeDb({ allow: false }).db, { call: never as never });
  assert.equal(refused.translated, 0);
  const missing = await translatePublications(CONTEXT, CONFIG, fakeDb({ readError: "column sv_items.title_fr does not exist" }).db, { call: never as never });
  assert.deepEqual(missing, { translated: 0, costUsd: 0, stopped: null, more: false });
});
