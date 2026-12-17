process.env.EQUINOXE_FAKE_DB = "1";

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { getPref, isAllowedPrefKey, listDeletedDossiers, markDossierDeleted, setPref } from "../lib/accountPrefs";
import { resetFakeDb } from "../lib/testing/fakeSupabase";

beforeEach(() => resetFakeDb());

test("une disposition enregistrée se relit, et se remplace", async () => {
  assert.equal(await getPref("alice", "layout:v1"), null);
  await setPref("alice", "layout:v1", { a: 1 });
  await setPref("alice", "layout:v1", { a: 2 });
  assert.deepEqual((await getPref("alice", "layout:v1"))?.value, { a: 2 });
});

test("chaque compte ne voit que ses préférences, le fondateur a les siennes", async () => {
  await setPref("alice", "layout:v1", { who: "alice" });
  await setPref(null, "layout:v1", { who: "fondateur" });
  assert.deepEqual((await getPref("alice", "layout:v1"))?.value, { who: "alice" });
  assert.deepEqual((await getPref(null, "layout:v1"))?.value, { who: "fondateur" });
  assert.equal(await getPref("bruno", "layout:v1"), null);
});

test("les dossiers supprimés s'accumulent sans doublon, par compte", async () => {
  await markDossierDeleted("alice", "d1");
  await markDossierDeleted("alice", "d2");
  await markDossierDeleted("alice", "d1");
  assert.deepEqual(await listDeletedDossiers("alice"), ["d1", "d2"]);
  assert.deepEqual(await listDeletedDossiers("bruno"), []);
  assert.deepEqual(await listDeletedDossiers(null), []);
});

test("seules les clés prévues sont acceptées", () => {
  assert.equal(isAllowedPrefKey("layout:490fa946-e98e"), true);
  assert.equal(isAllowedPrefKey("deleted-dossiers"), true);
  assert.equal(isAllowedPrefKey("autre"), false);
  assert.equal(isAllowedPrefKey("layout:../x"), false);
});

test("la photo d'une Supervision : clé reconnue, limite plus large, lecture groupée par compte, photo retirée omise", async () => {
  const { isCoverKey, listCovers, prefLimit, MAX_COVER_CHARS, MAX_PREF_CHARS } = await import("../lib/accountPrefs");
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";
  assert.equal(isAllowedPrefKey(`supervision-cover:${a}`), true);
  assert.equal(isAllowedPrefKey("supervision-cover:../x"), false);
  assert.equal(isCoverKey(`supervision-cover:${a}`), true);
  assert.equal(prefLimit(`supervision-cover:${a}`), MAX_COVER_CHARS);
  assert.equal(prefLimit("layout:v1"), MAX_PREF_CHARS);
  await setPref("alice", `supervision-cover:${a}`, "data:image/png;base64,AAAA");
  await setPref("alice", `supervision-cover:${b}`, null);
  await setPref("bruno", `supervision-cover:${b}`, "data:image/png;base64,BBBB");
  assert.deepEqual(await listCovers("alice"), { [a]: "data:image/png;base64,AAAA" });
  assert.deepEqual(await listCovers("bruno"), { [b]: "data:image/png;base64,BBBB" });
  assert.deepEqual(await listCovers(null), {});
});
