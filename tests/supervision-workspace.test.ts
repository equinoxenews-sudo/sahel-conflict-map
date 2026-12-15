import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardEvent } from "../lib/supervision/dashboard/fixtures";
import { briefOf } from "../lib/supervision/synthesis/synthesis";
import { confidence, eventFlags, countryThumbnail, headlines, clampRect, defaultPrefs, defaultRect, hiddenPanels, hidePanel, isMajor, mapSpots, parsePrefs, placeThumbnail, publicationCount, raisePanel, shortSummary } from "../lib/supervision/workspace/workspace";

const event = (id: string, extra: Partial<BoardEvent> = {}): BoardEvent => ({ id, title: id, theme: "securite", priority: "information", verification: "signalement", at: "2026-12-14T00:00:00Z", place: "Mali", publications: 1, ...extra });

test("carte : sans position, rien n'est dessiné ; grosses et petites informations ; une région reste une région", () => {
  const spots = mapSpots([
    event("a", { lat: 12.6, lon: -8 }),
    event("b", { lat: 12.6, lon: -8, priority: "critique" }),
    event("c"),
    event("d", { lat: 14, lon: -4, geo: { source: "geonames", precision: "zone", name: "Mopti" } }),
  ]);
  assert.equal(spots.length, 2);
  const bamako = spots.find((spot) => !spot.zone)!;
  assert.deepEqual([bamako.events.length, bamako.priority, bamako.major], [2, "critique", true]);
  assert.equal(spots.find((spot) => spot.zone)!.major, false);
  assert.ok(isMajor(event("x", { kind: "article" })));
});

test("bulle et fiche : pas de résumé inventé quand la source ne donne que son titre ; vue du lieu seulement s'il y a un lieu", () => {
  const title = "Mali: army strikes armed groups near Mopti";
  assert.equal(shortSummary(event("a", { title, summary: `<a href="x">${title}</a>&nbsp;Mali Daily` })), null);
  assert.equal(shortSummary(event("a", { title, summary: "Les autorités indiquent que l'opération a duré deux jours dans la région de Mopti." }))?.startsWith("Les autorités"), true);
  assert.equal(placeThumbnail(event("a")), null);
  assert.match(placeThumbnail(event("a", { lat: 12.6, lon: -8 }))!, /World_Imagery\/MapServer\/tile\/13\/\d+\/\d+$/);
  assert.equal(publicationCount(event("a", { publications: 3 })), 3);
});

test("panneaux : masquer, réafficher devant les autres, rester dans la carte ; préférences abîmées sans effet", () => {
  const hidden = hidePanel(defaultPrefs(), "summary");
  assert.ok(hiddenPanels(hidden).includes("summary"));
  assert.equal(raisePanel(hidden, "summary").visible.at(-1), "summary");
  assert.ok(hidePanel(defaultPrefs(), "filters").visible.includes("filters"));
  assert.deepEqual(clampRect({ x: 5000, y: -30, w: 50, h: 9999 }, 1000, 600), { x: 820, y: 0, w: 180, h: 600 });
  for (const kind of defaultPrefs().visible) {
    const rect = defaultRect(kind, 1300, 700);
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= 1300 && rect.y + rect.h <= 700, kind);
  }
  assert.deepEqual(parsePrefs("{abc"), defaultPrefs());
  const parsed = parsePrefs(JSON.stringify({ basemap: "x", periodDays: 3, opacity: 0.1, visible: ["summary", "summary", "inconnu"], rects: { summary: { x: 1 } } }));
  assert.deepEqual([parsed.basemap, parsed.periodDays, parsed.opacity, parsed.visible, parsed.rects], ["satellite", 30, 0.55, ["filters", "summary"], {}]);
});

test("fiches à la une : les grosses d'abord, complétées jusqu'à cinq ; la synthèse a toujours un essentiel court", () => {
  const list = headlines([event("p1"), event("g", { priority: "critique" }), event("p2"), event("p3"), event("p4"), event("p5")]);
  assert.deepEqual(list.map((e) => e.id), ["g", "p1", "p2", "p3", "p4", "p5"]);
  // Confiance : médias distincts, plafonnée tant que rien n'est confirmé.
  assert.deepEqual(confidence(event("c1")), { score: 1, media: 1, label: "1 média" });
  assert.equal(confidence(event("c2", { domains: ["a.fr", "A.fr", "b.fr", "c.fr", "d.fr", "e.fr", "f.fr"] })).score, 4);
  assert.equal(confidence(event("c3", { verification: "confirme" })).score, 5);
  assert.deepEqual(eventFlags(event("f", { title: "Le Bénin et le Nigeria signent", place: "Niger" })).map((flag) => flag.iso2), ["BJ", "NG"]);
  assert.deepEqual(eventFlags(event("g2", { title: "Sans pays", place: "Niger" })).map((flag) => flag.iso2), ["NE"]);
  const old = { title: "t", situation: [{ text: "Une première phrase. Une seconde. " + "Longue ".repeat(60) + ".", sources: [1] }], changes: [], watch: [], limits: "", sources: [], basis: { count: 1, from: "", to: "" } };
  assert.equal(briefOf(old), "Une première phrase. Une seconde.");
  assert.equal(briefOf({ ...old, brief: "Essentiel." }), "Essentiel.");
  assert.match(countryThumbnail([-12, 10, 4, 25])!, /tile\/7\/\d+\/\d+$/);
});

test("nouveautés : moins de 24 h, ni plus ancien ni daté du futur lointain", async () => {
  const { isFresh } = await import("../lib/supervision/workspace/workspace");
  const now = Date.parse("2026-12-15T12:00:00Z");
  assert.equal(isFresh({ at: "2026-12-15T08:00:00Z" }, now), true);
  assert.equal(isFresh({ at: "2026-12-14T13:00:00Z" }, now), true);
  assert.equal(isFresh({ at: "2026-12-14T11:00:00Z" }, now), false);
  assert.equal(isFresh({ at: "2026-12-20T00:00:00Z" }, now), false);
  assert.equal(isFresh({ at: "n'importe quoi" }, now), false);
});

test("période : la frise de la Supervision remonte à 90 jours et ne va pas dans le futur ; celle du globe est inchangée", async () => {
  const { absoluteLimits, defaultBounds, defaultSelection, DAY_MS } = await import("../lib/globeTimeRange");
  const now = Date.parse("2026-12-15T12:00:00");
  const options = { pastDays: 90, futureDays: 0, spanDays: 30, selectedDays: 30 };
  const limits = absoluteLimits(now, options);
  assert.ok(Math.round((now - limits.start) / DAY_MS) >= 90 && Math.round((now - limits.start) / DAY_MS) <= 91);
  assert.ok(limits.end - now < DAY_MS, "pas de jours à venir");
  assert.equal(Math.round((defaultSelection(now, options).end - defaultBounds(now, options).start) / DAY_MS), 30);
  const globe = Math.round((now - absoluteLimits(now).start) / DAY_MS);
  assert.ok(globe >= 60 && globe <= 61, "60 jours d'historique pour le globe");
  assert.equal(Math.round((defaultBounds(now).end - defaultBounds(now).start) / DAY_MS), 10);
});
