import assert from "node:assert/strict";
import test from "node:test";
import type { BoardEvent } from "../lib/supervision/dashboard/fixtures";
import { severityOfTitle } from "../lib/supervision/data/severity";
import { groupStories } from "../lib/supervision/data/stories";

// Titres réels collectés le 07/12/2026.

test("gravité : un bilan lourd remonte, les maisons et les récapitulatifs ne sont pas des morts", () => {
  assert.equal(severityOfTitle("Gunmen kill at least 80, mostly Christians, in house-to-house attacks").priority, "critique");
  assert.equal(severityOfTitle("Attaques dans le centre du Nigeria: le bilan grimpe à au moins 80 morts").deaths, 80);
  assert.equal(severityOfTitle("Armed group kills 13 soldiers in western Niger attack").priority, "importante");
  assert.equal(severityOfTitle("More than 30 killed, 1,000 houses burnt in attacks in central Nigeria").deaths, 30);
  assert.equal(severityOfTitle("Mali : 349 combattants russes tués en 3 ans").priority, "information");
  assert.equal(severityOfTitle("Nigeria's Tinubu calls for order after attacks").priority, "information");
  assert.equal(severityOfTitle("Dozens killed in attacks on villages").exact, false);
  assert.equal(severityOfTitle("In Nigeria, the number of victims of armed attacks has risen to 72").deaths, 72);
  assert.equal(severityOfTitle("Nine members of one family murdered, as Nigeria attack death toll claims nearly 100").deaths, 100);
});

const publication = (id: number, title: string, day = "07"): BoardEvent => ({ id: `p-${id}`, kind: "publication", title, at: `2026-12-${day}T12:00:00.000Z`, place: "", theme: "securite", priority: severityOfTitle(title).priority, verification: "signalement", publications: 1, domains: [] });

test("incident : un bilan qui monte reste un seul événement, priorité la plus haute, divergences gardées", () => {
  const { events } = groupStories([
    publication(1, "Nine killed as gunmen raid villages in Plateau State", "05"),
    publication(2, "At least 80 killed in three days of attacks in Nigeria's Plateau State", "06"),
    publication(3, "Death toll from attacks in Nigeria's Plateau state rises to 98", "07"),
    publication(4, "Christian Killed and Church Burned Down in Borno State, Nigeria", "07"),
  ]);
  assert.equal(events.length, 2);
  const plateau = events.find((event) => event.story)!;
  assert.equal(plateau.priority, "critique");
  assert.deepEqual(plateau.story?.tolls, { min: 9, max: 98 });
  assert.equal(plateau.verification, "signalement");
});

test("incident : des faits sans violence ou dans des zones différentes ne sont pas réunis", () => {
  const { events } = groupStories([publication(1, "Governor visits Plateau State market"), publication(2, "Plateau State announces new budget"), publication(3, "30 killed in Zamfara raid"), publication(4, "30 killed in Borno ambush")]);
  assert.equal(events.length, 4);
});
