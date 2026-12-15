import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeCode } from "./accountProfile";
import { normalizeIdentifier } from "./accounts";
import { CHUNK_CHARS, MAX_SHARE_CHARS } from "./sharingChunks";

// Partage d'un dossier à un autre compte par pseudo + IDcode (tables `shares`, `share_chunks`, `share_limits`,
// supabase/add-share-copies.sql). Serveur uniquement. Le destinataire reçoit une COPIE, et seulement après avoir accepté.
// Règles : le propriétaire de chaque action vient de la session (jamais de la requête) ; un pseudo ou un IDcode faux donnent
// la même réponse (on ne révèle pas quels pseudos existent) ; les essais ratés sont limités ; le contenu est supprimé dès
// qu'il n'a plus d'utilité.

export const MAX_CHUNKS = 20;
export const MAX_PENDING_PER_RECIPIENT = 5;
export const MAX_OPEN_PER_SENDER = 5;
export const FAILED_ATTEMPTS_PER_HOUR = 8;
export const PENDING_DAYS = 30;
const UPLOAD_HOURS = 24;

export type ShareStatus = "uploading" | "pending" | "accepted" | "declined" | "cancelled" | "expired";

export interface ShareRow {
  id: string;
  from_id: string;
  from_name: string;
  to_id: string;
  to_name: string;
  dossier_name: string;
  size_bytes: number;
  total_chunks: number;
  status: ShareStatus;
  created_at: string;
  answered_at: string | null;
}

export type ShareFailure = "invalid_input" | "invalid_recipient" | "self" | "limited" | "too_large" | "recipient_full" | "too_many" | "not_found" | "bad_state" | "incomplete";
export type Outcome<T> = ({ ok: true } & T) | { ok: false; code: ShareFailure };

type Db = SupabaseClient;
const fail = (code: ShareFailure): { ok: false; code: ShareFailure } => ({ ok: false, code });

async function rows<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

const one = async <T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T | null> => (await rows<T>(query))[0] ?? null;

async function write(query: PromiseLike<{ error: { message: string } | null }>): Promise<void> {
  const { error } = await query;
  if (error) throw new Error(error.message);
}

const cleanName = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const name = value.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= 120 ? name : null;
};

const hourKey = (accountId: string, now: Date) => `${accountId}|${Math.floor(now.getTime() / 3_600_000)}`;

async function failedAttempts(db: Db, accountId: string, now: Date): Promise<number> {
  const row = await one<{ count: number }>(db.from("share_limits").select("count").eq("key", hourKey(accountId, now)).limit(1));
  return row?.count ?? 0;
}

async function countFailure(db: Db, accountId: string, now: Date): Promise<void> {
  const count = (await failedAttempts(db, accountId, now)) + 1;
  await write(db.from("share_limits").upsert({ key: hourKey(accountId, now), count, updated_at: now.toISOString() }));
}

export interface NewShare {
  pseudo: unknown;
  code: unknown;
  dossierName: unknown;
  totalChunks: unknown;
  sizeBytes: unknown;
}

/** Ouvre un envoi : vérifie le pseudo + IDcode du destinataire, les plafonds, puis réserve l'envoi. */
export async function createShare(db: Db, sender: { id: string; name: string }, input: NewShare, founderId: string, now: Date = new Date()): Promise<Outcome<{ id: string }>> {
  const dossierName = cleanName(input.dossierName);
  const total = input.totalChunks;
  const size = input.sizeBytes;
  if (!dossierName || typeof input.pseudo !== "string" || typeof total !== "number" || !Number.isInteger(total) || total < 1 || typeof size !== "number" || !Number.isInteger(size) || size < 1) return fail("invalid_input");
  if (size > MAX_SHARE_CHARS || total > MAX_CHUNKS || total * CHUNK_CHARS < size) return fail("too_large");

  if ((await failedAttempts(db, sender.id, now)) >= FAILED_ATTEMPTS_PER_HOUR) return fail("limited");
  const toId = normalizeIdentifier(input.pseudo);
  if (toId === sender.id) return fail("self");
  const code = normalizeCode(input.code);
  const known = code && /^[a-z0-9._-]{3,40}$/.test(toId) ? await one<{ code: string }>(db.from("account_codes").select("code").eq("owner_id", toId).limit(1)) : null;
  let toName = toId;
  let valid = Boolean(code && known && known.code === code);
  if (valid && toId !== founderId) {
    // Un compte suspendu ou supprimé ne reçoit plus rien.
    const account = await one<{ display_name: string; disabled: boolean }>(db.from("accounts").select("display_name, disabled").eq("identifier", toId).limit(1));
    valid = Boolean(account && !account.disabled);
    toName = account?.display_name ?? toId;
  }
  if (valid && toId === founderId) toName = "Nicof";
  if (!valid) {
    await countFailure(db, sender.id, now);
    return fail("invalid_recipient");
  }

  const incoming = await rows<ShareRow>(db.from("shares").select("*").eq("to_id", toId));
  if (incoming.filter((share) => share.status === "pending").length >= MAX_PENDING_PER_RECIPIENT) return fail("recipient_full");
  const mine = await rows<ShareRow>(db.from("shares").select("*").eq("from_id", sender.id));
  if (mine.filter((share) => share.status === "uploading" || share.status === "pending").length >= MAX_OPEN_PER_SENDER) return fail("too_many");

  const id = randomUUID();
  await write(db.from("shares").insert({ id, from_id: sender.id, from_name: sender.name, to_id: toId, to_name: toName, dossier_name: dossierName, size_bytes: size, total_chunks: total, status: "uploading", created_at: now.toISOString() }));
  return { ok: true, id };
}

async function load(db: Db, id: string): Promise<ShareRow | null> {
  return /^[0-9a-f-]{36}$/i.test(id) ? one<ShareRow>(db.from("shares").select("*").eq("id", id).limit(1)) : null;
}

/** Un morceau du dossier, déposé par l'expéditeur pendant l'envoi. */
export async function putChunk(db: Db, senderId: string, id: string, seq: number, data: string): Promise<Outcome<object>> {
  const share = await load(db, id);
  if (!share || share.from_id !== senderId) return fail("not_found");
  if (share.status !== "uploading") return fail("bad_state");
  if (!Number.isInteger(seq) || seq < 0 || seq >= share.total_chunks || data.length < 1 || data.length > CHUNK_CHARS + 4) return fail("invalid_input");
  await write(db.from("share_chunks").upsert({ share_id: id, seq, data }));
  return { ok: true };
}

/** L'envoi est terminé : tous les morceaux sont là, il attend la réponse du destinataire. */
export async function completeShare(db: Db, senderId: string, id: string): Promise<Outcome<object>> {
  const share = await load(db, id);
  if (!share || share.from_id !== senderId) return fail("not_found");
  if (share.status !== "uploading") return fail("bad_state");
  const present = await rows<{ seq: number }>(db.from("share_chunks").select("seq").eq("share_id", id));
  if (new Set(present.map((chunk) => chunk.seq)).size !== share.total_chunks) return fail("incomplete");
  await write(db.from("shares").upsert({ ...share, status: "pending" }));
  return { ok: true };
}

const dropChunks = (db: Db, id: string) => write(db.from("share_chunks").delete().eq("share_id", id));

/** Les envois en attente d'une réponse trop longtemps (ou jamais terminés) sont clos, leur contenu supprimé. */
async function expire(db: Db, all: ShareRow[], now: Date): Promise<ShareRow[]> {
  const kept: ShareRow[] = [];
  for (const share of all) {
    const age = now.getTime() - Date.parse(share.created_at);
    const old = (share.status === "pending" && age > PENDING_DAYS * 86_400_000) || (share.status === "uploading" && age > UPLOAD_HOURS * 3_600_000);
    if (!old) {
      kept.push(share);
      continue;
    }
    await dropChunks(db, share.id);
    const closed: ShareRow = { ...share, status: "expired", answered_at: now.toISOString() };
    await write(db.from("shares").upsert(closed));
    kept.push(closed);
  }
  return kept;
}

export interface ShareLists {
  incoming: { id: string; fromName: string; dossierName: string; sizeBytes: number; totalChunks: number; createdAt: string }[];
  outgoing: { id: string; toName: string; dossierName: string; status: ShareStatus; createdAt: string }[];
}

export async function listShares(db: Db, accountId: string, now: Date = new Date()): Promise<ShareLists> {
  const incoming = await expire(db, await rows<ShareRow>(db.from("shares").select("*").eq("to_id", accountId)), now);
  const outgoing = await expire(db, await rows<ShareRow>(db.from("shares").select("*").eq("from_id", accountId)), now);
  const byDate = (a: ShareRow, b: ShareRow) => b.created_at.localeCompare(a.created_at);
  return {
    incoming: incoming.filter((share) => share.status === "pending").sort(byDate).map((share) => ({ id: share.id, fromName: share.from_name, dossierName: share.dossier_name, sizeBytes: share.size_bytes, totalChunks: share.total_chunks, createdAt: share.created_at })),
    outgoing: outgoing.sort(byDate).slice(0, 20).map((share) => ({ id: share.id, toName: share.to_name, dossierName: share.dossier_name, status: share.status, createdAt: share.created_at })),
  };
}

/** Un morceau, lu par le destinataire tant que l'envoi attend sa réponse. */
export async function readChunk(db: Db, accountId: string, id: string, seq: number): Promise<Outcome<{ data: string }>> {
  const share = await load(db, id);
  if (!share || share.to_id !== accountId) return fail("not_found");
  if (share.status !== "pending") return fail("bad_state");
  if (!Number.isInteger(seq) || seq < 0 || seq >= share.total_chunks) return fail("invalid_input");
  const chunk = await one<{ data: string }>(db.from("share_chunks").select("data").eq("share_id", id).eq("seq", seq).limit(1));
  return chunk ? { ok: true, data: chunk.data } : fail("incomplete");
}

/** Le destinataire accepte (après avoir importé la copie) ou refuse ; l'expéditeur peut annuler. Le contenu est supprimé. */
export async function answerShare(db: Db, accountId: string, id: string, action: unknown, now: Date = new Date()): Promise<Outcome<object>> {
  const share = await load(db, id);
  if (!share) return fail("not_found");
  let status: ShareStatus;
  if (action === "accept" || action === "decline") {
    if (share.to_id !== accountId) return fail("not_found");
    if (share.status !== "pending") return fail("bad_state");
    status = action === "accept" ? "accepted" : "declined";
  } else if (action === "cancel") {
    if (share.from_id !== accountId) return fail("not_found");
    if (share.status !== "pending" && share.status !== "uploading") return fail("bad_state");
    status = "cancelled";
  } else return fail("invalid_input");
  await dropChunks(db, id);
  await write(db.from("shares").upsert({ ...share, status, answered_at: now.toISOString() }));
  return { ok: true };
}
