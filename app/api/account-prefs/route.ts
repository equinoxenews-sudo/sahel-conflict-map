import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/adminAuth";
import { ACCOUNT_HEADER, cloudOwnerOf, requestMatchesAccount } from "@/lib/accountScope";
import { DELETED_DOSSIERS_KEY, getPref, isAllowedPrefKey, isDossierId, listCovers, listDeletedDossiers, markDossierDeleted, prefLimit, setPref } from "@/lib/accountPrefs";

// Préférences du compte connecté (disposition des panneaux, dossiers supprimés).
async function guard(request: Request) {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ error: "Connexion requise.", code: "locked" }, { status: 401 });
  if (!requestMatchesAccount(request.headers.get(ACCOUNT_HEADER), account)) {
    return NextResponse.json({ error: "Le compte connecté a changé : recharge la page.", code: "account_changed" }, { status: 409 });
  }
  return cloudOwnerOf(account);
}

const fail = (error: unknown) => NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });

export async function GET(request: Request) {
  const owner = await guard(request);
  if (owner instanceof NextResponse) return owner;
  const params = new URL(request.url).searchParams;
  // ?covers=1 : toutes les photos de Supervision du compte, en un seul appel (menu de Mon espace et liste).
  if (params.get("covers") === "1") {
    try {
      return NextResponse.json({ covers: await listCovers(owner) });
    } catch (error) {
      return fail(error);
    }
  }
  const key = params.get("key");
  if (!isAllowedPrefKey(key)) return NextResponse.json({ error: "Préférence inconnue." }, { status: 400 });
  try {
    if (key === DELETED_DOSSIERS_KEY) return NextResponse.json({ value: await listDeletedDossiers(owner) });
    const pref = await getPref(owner, key);
    return NextResponse.json({ value: pref?.value ?? null, updatedAt: pref?.updatedAt ?? null });
  } catch (error) {
    return fail(error);
  }
}

// { key, value } enregistre une disposition ; { key: "deleted-dossiers", add: id } ajoute un dossier à la liste des supprimés.
export async function PUT(request: Request) {
  const owner = await guard(request);
  if (owner instanceof NextResponse) return owner;
  const body = (await request.json().catch(() => null)) as { key?: unknown; value?: unknown; add?: unknown } | null;
  if (!body || !isAllowedPrefKey(body.key)) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  try {
    if (body.key === DELETED_DOSSIERS_KEY) {
      if (!isDossierId(body.add)) return NextResponse.json({ error: "Identifiant de dossier invalide." }, { status: 400 });
      return NextResponse.json({ value: await markDossierDeleted(owner, body.add) });
    }
    if (body.value === undefined || JSON.stringify(body.value).length > prefLimit(body.key)) return NextResponse.json({ error: "Valeur invalide." }, { status: 400 });
    return NextResponse.json(await setPref(owner, body.key, body.value));
  } catch (error) {
    return fail(error);
  }
}
