import assert from "node:assert/strict";
import test from "node:test";
import { formatUpdated, tileLines } from "../lib/supervision/summaryFormat";

test("la date d'actualisation est écrite en heure de Paris, jour, mois abrégé, année et heure", () => {
  assert.equal(formatUpdated("2026-12-17T06:17:00Z"), "17 déc. 2026 07h17");
  assert.equal(formatUpdated("2026-07-03T10:05:00Z"), "3 juil. 2026 12h05");
  assert.equal(formatUpdated("pas une date"), "");
});

test("la vignette dit combien d'infos sont à traiter, dont combien d'importantes et de critiques", () => {
  const lines = tileLines("active", { iso2: "NG", toProcess: 17, important: 12, critical: 5, updatedAt: "2026-12-17T06:17:00Z" });
  assert.equal(lines.toProcess, "17 infos à traiter");
  assert.equal(lines.important, "12 importantes");
  assert.equal(lines.critical, "5 critiques");
  assert.equal(lines.updated, "Actualisé le 17 déc. 2026 07h17");
});

test("singulier, rien à traiter, brouillon et résumé pas encore chargé", () => {
  assert.equal(tileLines("active", { iso2: null, toProcess: 1, important: 0, critical: 1, updatedAt: null }).toProcess, "1 info à traiter");
  assert.equal(tileLines("active", { iso2: null, toProcess: 1, important: 0, critical: 1, updatedAt: null }).critical, "1 critique");
  const none = tileLines("paused", { iso2: null, toProcess: 0, important: 0, critical: 0, updatedAt: null });
  assert.equal(none.toProcess, "Rien à traiter");
  assert.equal(none.important, "");
  assert.equal(none.updated, "Pas encore actualisée");
  const draft = tileLines("draft", { iso2: null, toProcess: 0, important: 0, critical: 0, updatedAt: null });
  assert.equal(draft.toProcess, "");
  const loading = tileLines("active", undefined);
  assert.deepEqual(loading, { toProcess: "", important: "", critical: "", updated: "" });
});
