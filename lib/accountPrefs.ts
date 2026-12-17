// Préférences d'un compte (serveur uniquement, clé de service). Voir supabase/add-account-prefs.sql.
// Le propriétaire vient de la session (cloudOwnerOf), jamais de la requête : un compte ne lit que les siennes.
import type { CloudOwner } from "./investigationCloud";
import { getSupabaseAdmin } from "./supabaseAdmin";

const TABLE = "account_prefs";
/** Le fondateur (owner null) a son propre emplacement, distinct de tout identifiant de compte. */
const ownerKey = (owner: CloudOwner) => owner ?? "_fondateur";

export const DELETED_DOSSIERS_KEY = "deleted-dossiers";
const LAYOUT_KEY = /^layout:[A-Za-z0-9_-]{1,80}$/;
const COVER_PREFIX = "supervision-cover:";
const COVER_KEY = /^supervision-cover:[0-9a-f-]{36}$/;
const DOSSIER_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** Une disposition de panneaux pèse quelques centaines d'octets : une limite large suffit à refuser tout abus. */
export const MAX_PREF_CHARS = 20_000;
/** Photo d'une Supervision : petite image « data: » (quelques dizaines de Ko). */
export const MAX_COVER_CHARS = 90_000;
export const isCoverKey = (key: unknown): key is string => typeof key === "string" && COVER_KEY.test(key);
export const prefLimit = (key: string) => (isCoverKey(key) ? MAX_COVER_CHARS : MAX_PREF_CHARS);
const MAX_DELETED = 2_000;

export const isAllowedPrefKey = (key: unknown): key is string => typeof key === "string" && (key === DELETED_DOSSIERS_KEY || LAYOUT_KEY.test(key) || COVER_KEY.test(key));
export const isDossierId = (value: unknown): value is string => typeof value === "string" && DOSSIER_ID.test(value);

export interface Pref {
  value: unknown;
  updatedAt: string;
}

export async function getPref(owner: CloudOwner, key: string): Promise<Pref | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("value, updated_at").eq("owner", ownerKey(owner)).eq("key", key).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { value: unknown; updated_at: string } | null;
  return row ? { value: row.value, updatedAt: row.updated_at } : null;
}

export async function setPref(owner: CloudOwner, key: string, value: unknown): Promise<Pref> {
  const updatedAt = new Date().toISOString();
  const { error } = await getSupabaseAdmin().from(TABLE).upsert({ owner: ownerKey(owner), key, value, updated_at: updatedAt });
  if (error) throw new Error(error.message);
  return { value, updatedAt };
}

/** Toutes les photos de Supervision du compte : { identifiant de la Supervision : image }. Les photos retirées (null) sont omises. */
export async function listCovers(owner: CloudOwner): Promise<Record<string, string>> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("key, value").eq("owner", ownerKey(owner)).like("key", `${COVER_PREFIX}%`);
  if (error) throw new Error(error.message);
  const covers: Record<string, string> = {};
  for (const row of (data ?? []) as { key: string; value: unknown }[]) if (typeof row.value === "string") covers[row.key.slice(COVER_PREFIX.length)] = row.value;
  return covers;
}

export async function listDeletedDossiers(owner: CloudOwner): Promise<string[]> {
  const pref = await getPref(owner, DELETED_DOSSIERS_KEY);
  return Array.isArray(pref?.value) ? (pref.value as unknown[]).filter(isDossierId) : [];
}

/** Ajoute un dossier à la liste des supprimés (sans doublon, borné aux plus récents). */
export async function markDossierDeleted(owner: CloudOwner, dossierId: string): Promise<string[]> {
  const current = await listDeletedDossiers(owner);
  if (current.includes(dossierId)) return current;
  const next = [...current, dossierId].slice(-MAX_DELETED);
  await setPref(owner, DELETED_DOSSIERS_KEY, next);
  return next;
}
