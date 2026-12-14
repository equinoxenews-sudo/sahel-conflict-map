import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardEvent } from "../lib/supervision/dashboard/fixtures";
import { defaultPrefs, hiddenBlocks, hideBlock, mapSpots, moveBlock, parsePrefs, publicationCount, showBlock } from "../lib/supervision/workspace/workspace";

const event = (id: string, extra: Partial<BoardEvent> = {}): BoardEvent => ({ id, title: id, theme: "securite", priority: "information", verification: "signalement", at: "2026-12-14T00:00:00Z", place: "Mali", publications: 1, ...extra });

test("carte : sans position, rien n'est dessiné ; au même endroit, un seul repère avec la priorité la plus haute ; une région reste une région", () => {
  const spots = mapSpots([
    event("a", { lat: 12.6, lon: -8 }),
    event("b", { lat: 12.6, lon: -8, priority: "critique" }),
    event("c"),
    event("d", { lat: 14, lon: -4, geo: { source: "geonames", precision: "zone", name: "Mopti" } }),
  ]);
  assert.equal(spots.length, 2);
  const bamako = spots.find((spot) => !spot.zone)!;
  assert.deepEqual([bamako.events.length, bamako.priority], [2, "critique"]);
  assert.equal(spots.find((spot) => spot.zone)!.events[0].id, "d");
});

test("blocs : masquer, réafficher, déplacer ; des préférences abîmées ne cassent pas l'écran", () => {
  let prefs = hideBlock(defaultPrefs(), "summary");
  assert.ok(hiddenBlocks(prefs).includes("summary"));
  prefs = showBlock(prefs, "summary");
  assert.ok(!hiddenBlocks(prefs).includes("summary"));
  assert.deepEqual(moveBlock(defaultPrefs(), "timeline", "up").columns.a, ["timeline", "summary"]);
  assert.deepEqual(moveBlock(defaultPrefs(), "summary", "swap").columns, { a: ["timeline"], b: ["alerts", "notes", "summary"] });
  assert.deepEqual(parsePrefs("{abc"), defaultPrefs());
  const parsed = parsePrefs(JSON.stringify({ basemap: "x", periodDays: 3, columns: { a: ["summary", "summary", "inconnu"], b: ["summary"] } }));
  assert.deepEqual([parsed.basemap, parsed.periodDays, parsed.columns], ["sombre", 30, { a: ["summary"], b: [] }]);
  assert.equal(publicationCount(event("a", { publications: 3 })), 3);
});
