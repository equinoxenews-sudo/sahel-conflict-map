process.env.EQUINOXE_FAKE_DB = "1";

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { getOrCreateCode } from "../lib/accountCodes";
import { answerShare, completeShare, createShare, FAILED_ATTEMPTS_PER_HOUR, listShares, MAX_PENDING_PER_RECIPIENT, PENDING_DAYS, putChunk, readChunk } from "../lib/sharing";
import { joinChunks, readableSize, splitText } from "../lib/sharingChunks";
import { getSupabaseAdmin } from "../lib/supabaseAdmin";
import { resetFakeDb } from "../lib/testing/fakeSupabase";

const db = () => getSupabaseAdmin();
const ALICE = { id: "test-alice", name: "Test-Alice" };
const BRUNO = { id: "test-bruno", name: "Test-Bruno" };
const FOUNDER = "nicof";
const NOW = new Date("2026-12-15T10:00:00Z");

let brunoCode = "";
beforeEach(async () => {
  resetFakeDb();
  brunoCode = await getOrCreateCode(BRUNO.id);
});

const request = (extra: Record<string, unknown> = {}) => ({ pseudo: "Test-Bruno", code: `#${brunoCode.toLowerCase()}`, dossierName: "AFRICAN PARKS", totalChunks: 2, sizeBytes: 3_000_000, ...extra });

async function send(extra: Record<string, unknown> = {}) {
  const created = await createShare(db(), ALICE, request(extra), FOUNDER, NOW);
  assert.ok(created.ok);
  const id = created.id;
  assert.ok((await putChunk(db(), ALICE.id, id, 0, "premier ")).ok);
  assert.ok((await putChunk(db(), ALICE.id, id, 1, "second")).ok);
  assert.ok((await completeShare(db(), ALICE.id, id)).ok);
  return id;
}

test("partage : envoi en morceaux, réception, acceptation ; le contenu disparaît ensuite", async () => {
  const id = await send();
  const inbox = await listShares(db(), BRUNO.id, NOW);
  assert.deepEqual(inbox.incoming.map((share) => [share.id, share.fromName, share.dossierName]), [[id, "Test-Alice", "AFRICAN PARKS"]]);
  const parts = [];
  for (const seq of [0, 1]) {
    const chunk = await readChunk(db(), BRUNO.id, id, seq);
    assert.ok(chunk.ok);
    parts.push(chunk.data);
  }
  assert.equal(joinChunks(parts), "premier second");
  assert.ok((await answerShare(db(), BRUNO.id, id, "accept", NOW)).ok);
  assert.equal((await listShares(db(), BRUNO.id, NOW)).incoming.length, 0);
  assert.equal((await listShares(db(), ALICE.id, NOW)).outgoing[0].status, "accepted");
  assert.equal(((await db().from("share_chunks").select("*")).data ?? []).length, 0);
  assert.equal((await readChunk(db(), BRUNO.id, id, 0)).ok, false);
});

test("partage : pseudo ou IDcode faux = même refus, essais limités, soi-même et comptes suspendus refusés", async () => {
  const wrongCode = await createShare(db(), ALICE, request({ code: "AAAAAAAA" }), FOUNDER, NOW);
  const unknown = await createShare(db(), ALICE, request({ pseudo: "personne" }), FOUNDER, NOW);
  assert.deepEqual([wrongCode, unknown], [{ ok: false, code: "invalid_recipient" }, { ok: false, code: "invalid_recipient" }]);
  assert.deepEqual(await createShare(db(), BRUNO, request({ pseudo: "test-bruno" }), FOUNDER, NOW), { ok: false, code: "self" });
  for (let i = 0; i < FAILED_ATTEMPTS_PER_HOUR; i++) await createShare(db(), ALICE, request({ code: "AAAAAAAA" }), FOUNDER, NOW);
  assert.deepEqual(await createShare(db(), ALICE, request(), FOUNDER, NOW), { ok: false, code: "limited" });
  // L'heure suivante, la limite est levée.
  assert.ok((await createShare(db(), ALICE, request(), FOUNDER, new Date(NOW.getTime() + 3_700_000))).ok);
  await db().from("accounts").upsert({ identifier: "test-bruno", disabled: true });
  assert.deepEqual(await createShare(db(), ALICE, request(), FOUNDER, new Date(NOW.getTime() + 8_000_000)), { ok: false, code: "invalid_recipient" });
});

test("partage : le fondateur peut recevoir, avec son IDcode", async () => {
  const code = await getOrCreateCode(FOUNDER);
  const created = await createShare(db(), ALICE, request({ pseudo: "Nicof", code }), FOUNDER, NOW);
  assert.ok(created.ok);
});

test("partage : personne d'autre ne lit, n'accepte ni n'écrase ; chacun son rôle", async () => {
  const id = await send();
  assert.deepEqual(await readChunk(db(), "test-carol", id, 0), { ok: false, code: "not_found" });
  assert.deepEqual(await readChunk(db(), ALICE.id, id, 0), { ok: false, code: "not_found" });
  assert.deepEqual(await answerShare(db(), ALICE.id, id, "accept", NOW), { ok: false, code: "not_found" });
  assert.deepEqual(await answerShare(db(), BRUNO.id, id, "cancel", NOW), { ok: false, code: "not_found" });
  assert.deepEqual(await putChunk(db(), BRUNO.id, id, 0, "x"), { ok: false, code: "not_found" });
  assert.deepEqual(await putChunk(db(), ALICE.id, id, 0, "x"), { ok: false, code: "bad_state" });
  assert.deepEqual(await answerShare(db(), BRUNO.id, id, "autre", NOW), { ok: false, code: "invalid_input" });
  // L'expéditeur annule : le destinataire ne voit plus rien.
  assert.ok((await answerShare(db(), ALICE.id, id, "cancel", NOW)).ok);
  assert.equal((await listShares(db(), BRUNO.id, NOW)).incoming.length, 0);
});

test("partage : un envoi incomplet n'arrive pas ; plafonds de taille et de file d'attente", async () => {
  const created = await createShare(db(), ALICE, request(), FOUNDER, NOW);
  assert.ok(created.ok);
  await putChunk(db(), ALICE.id, created.id, 0, "seulement le premier");
  assert.deepEqual(await completeShare(db(), ALICE.id, created.id), { ok: false, code: "incomplete" });
  assert.equal((await listShares(db(), BRUNO.id, NOW)).incoming.length, 0);
  assert.deepEqual(await createShare(db(), ALICE, request({ sizeBytes: 99_000_000, totalChunks: 20 }), FOUNDER, NOW), { ok: false, code: "too_large" });
  assert.deepEqual(await createShare(db(), ALICE, request({ dossierName: "  " }), FOUNDER, NOW), { ok: false, code: "invalid_input" });
  // Au plus 5 envois en attente chez le même destinataire.
  for (let i = 0; i < MAX_PENDING_PER_RECIPIENT; i++) {
    const other = { id: `expediteur-${i}`, name: `Exp ${i}` };
    const share = await createShare(db(), other, request(), FOUNDER, NOW);
    if (!share.ok) break;
    await putChunk(db(), other.id, share.id, 0, "a");
    await putChunk(db(), other.id, share.id, 1, "b");
    await completeShare(db(), other.id, share.id);
  }
  assert.deepEqual(await createShare(db(), { id: "expediteur-x", name: "X" }, request(), FOUNDER, NOW), { ok: false, code: "recipient_full" });
});

test("partage : un envoi resté sans réponse expire et son contenu est supprimé", async () => {
  const id = await send();
  const later = new Date(NOW.getTime() + (PENDING_DAYS + 1) * 86_400_000);
  assert.equal((await listShares(db(), BRUNO.id, later)).incoming.length, 0);
  assert.equal((await listShares(db(), ALICE.id, later)).outgoing[0].status, "expired");
  assert.equal(((await db().from("share_chunks").select("*").eq("share_id", id)).data ?? []).length, 0);
});

test("découpe : jamais au milieu d'un caractère, et le texte se reconstitue à l'identique", () => {
  const text = "ab😀cd😀ef".repeat(50);
  for (const size of [1, 2, 3, 5, 7, 100]) {
    const chunks = splitText(text, size);
    assert.equal(joinChunks(chunks), text);
    for (const chunk of chunks) assert.equal(chunk, Buffer.from(chunk, "utf8").toString("utf8"));
  }
  assert.deepEqual(splitText(""), [""]);
  assert.equal(readableSize(3_250_000), "3,3 Mo");
  assert.equal(readableSize(420_000), "420 Ko");
});
