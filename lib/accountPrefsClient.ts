// Préférences du compte côté navigateur (voir app/api/account-prefs). Toutes les erreurs sont rendues en « null / false » :
// une préférence qui ne se synchronise pas ne doit jamais gêner l'usage, le navigateur garde sa copie locale.
import { ACCOUNT_HEADER } from "./accountScope";
import { getExpectedAccount } from "./investigation/scope";

async function call(init?: RequestInit, query = ""): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(`/api/account-prefs${query}`, {
      ...init,
      headers: { "content-type": "application/json", [ACCOUNT_HEADER]: getExpectedAccount() ?? "" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** ok = false quand le serveur n'a pas répondu : on ne confond pas « rien d'enregistré » et « injoignable ». */
export async function readRemotePref(key: string): Promise<{ ok: boolean; value: unknown | null }> {
  const body = await call(undefined, `?key=${encodeURIComponent(key)}`);
  return body ? { ok: true, value: body.value ?? null } : { ok: false, value: null };
}

export async function writeRemotePref(key: string, value: unknown): Promise<boolean> {
  return (await call({ method: "PUT", body: JSON.stringify({ key, value }) })) !== null;
}

/** Photos des Supervisions du compte ({ id : image }). null si le serveur n'a pas répondu. */
export async function readSupervisionCovers(): Promise<Record<string, string> | null> {
  const body = await call(undefined, "?covers=1");
  return body && body.covers && typeof body.covers === "object" ? (body.covers as Record<string, string>) : null;
}

/** Enregistre (ou retire, avec null) la photo d'une Supervision. */
export async function writeSupervisionCover(id: string, image: string | null): Promise<boolean> {
  return writeRemotePref(`supervision-cover:${id}`, image);
}

/** Dossiers supprimés par ce compte, sur n'importe quel appareil. null si la liste n'a pas pu être lue. */
export async function readDeletedDossiers(): Promise<string[] | null> {
  const body = await call(undefined, "?key=deleted-dossiers");
  return body && Array.isArray(body.value) ? (body.value as string[]) : null;
}

export async function markDossierDeletedRemote(dossierId: string): Promise<boolean> {
  return (await call({ method: "PUT", body: JSON.stringify({ key: "deleted-dossiers", add: dossierId }) })) !== null;
}
