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
