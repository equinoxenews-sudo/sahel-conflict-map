import assert from "node:assert/strict";
import test from "node:test";
import { dedupeByEdition } from "../lib/situationReport";
import { capForSources, normalizeConfidence } from "../lib/confidence";
import { searchIndex, indexEntry } from "../lib/search";

test("un seul point de situation par numéro, le plus récent", () => {
  const reports = [
    { id: 3, period_end: "2026-12-14T07:00:00Z", created_at: "2026-12-15T05:00:00Z" },
    { id: 2, period_end: "2026-12-14T07:00:00Z", created_at: "2026-12-14T08:10:00Z" },
    { id: 1, period_end: "2026-12-10T07:00:00Z", created_at: "2026-12-10T08:10:00Z" },
  ];
  assert.deepEqual(dedupeByEdition(reports).map((r) => r.id), [3, 1]);
});

test("« Confirmé » demande deux sources", () => {
  assert.equal(capForSources(97, 1), 94);
  assert.equal(capForSources(97, 2), 97);
  assert.equal(capForSources(97, null), 97);
  assert.equal(normalizeConfidence(97, "Confirmé", null, 1).label, "Hautement probable");
  assert.equal(normalizeConfidence(97, "Confirmé", null, 2).label, "Confirmé");
  assert.equal(normalizeConfidence(65, "Revendiqué", "JNIM", 1).label, "Revendiqué");
});

test("la recherche « Mali » ne trouve pas Somalie", () => {
  const index = ["Mali", "Somalie", "Malien"].map((title) => indexEntry({ kind: "pays", label: "Pays", title, detail: "", href: "/" }));
  assert.deepEqual(searchIndex(index, "mali").map((r) => r.title), ["Mali", "Malien"]);
});
