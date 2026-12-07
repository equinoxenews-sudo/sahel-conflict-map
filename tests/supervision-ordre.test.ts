import assert from "node:assert/strict";
import test from "node:test";
import type { BoardEvent } from "../lib/supervision/dashboard/fixtures";
import { byRecency, dedupeEvents } from "../lib/supervision/data/dedupe";

// Des signalements partagent la même date et la même adresse : le représentant ne doit pas dépendre de l'ordre rendu par la base,
// sinon l'identifiant d'une alerte change et elle peut être notifiée une seconde fois.
test("dédoublonnage : même résultat quel que soit l'ordre d'arrivée", () => {
  const signal = (id: string, url: string): BoardEvent => ({ id, kind: "signal", title: id, at: "2026-11-09T00:00:00.000Z", url, place: "", theme: "securite", priority: "importante", verification: "signalement", publications: 15, domains: [] });
  const events = [signal("e-1", "https://a.org/x"), signal("e-2", "https://a.org/x"), signal("e-3", "https://a.org/x"), signal("e-4", "https://a.org/y")];
  const ids = (list: BoardEvent[]) => dedupeEvents([...list].sort(byRecency)).events.map((event) => event.id);
  const expected = ids(events);
  for (const order of [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]]) assert.deepEqual(ids(order.map((i) => events[i])), expected);
});
