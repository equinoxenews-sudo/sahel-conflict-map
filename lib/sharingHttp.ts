import { NextResponse } from "next/server";
import { accountId, normalizeIdentifier, spaceAccount } from "./adminAuth";
import { getSupabaseAdmin } from "./supabaseAdmin";
import type { ShareFailure } from "./sharing";

// Aide commune aux routes /api/shares : le compte vient de la session (jamais de la requête) ; les erreurs ont un code stable.

const STATUS: Record<ShareFailure, number> = { invalid_input: 400, invalid_recipient: 404, self: 400, limited: 429, too_large: 413, recipient_full: 409, too_many: 409, not_found: 404, bad_state: 409, incomplete: 409 };

export async function shareActor() {
  const space = await spaceAccount();
  if (!space) return { ok: false as const, response: NextResponse.json({ error: "Connexion requise.", code: "locked" }, { status: 401 }) };
  return { ok: true as const, id: space.account.id, name: space.account.name, founderId: normalizeIdentifier(accountId()), db: getSupabaseAdmin() };
}

export const failure = (code: ShareFailure) => NextResponse.json({ error: code, code }, { status: STATUS[code], headers: { "Cache-Control": "no-store" } });
export const ok = (body: object = {}) => NextResponse.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });

/** Tables pas encore créées (script SQL non exécuté) : message clair ; sinon erreur serveur sans détail. */
export function problem(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/shares|share_chunks|share_limits|account_codes|relation|does not exist|schema cache/i.test(message)) return NextResponse.json({ error: "not_installed", code: "not_installed" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  console.error("partage :", message.slice(0, 200));
  return NextResponse.json({ error: "server", code: "server" }, { status: 500, headers: { "Cache-Control": "no-store" } });
}
