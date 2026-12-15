import type { InvestigationStorage } from "./investigation/storage";
import { MAX_SHARE_CHARS, joinChunks, splitText } from "./sharingChunks";

// Partage d'un dossier, côté navigateur : envoi par morceaux, réception, import de la copie. Les erreurs portent un code stable.

export const SHARE_MESSAGES: Record<string, string> = {
  invalid_recipient: "Pseudo ou IDcode incorrect.",
  self: "Tu ne peux pas te partager un dossier à toi-même.",
  limited: "Trop d'essais ratés : réessaie dans une heure.",
  too_large: "Ce dossier est trop lourd pour être partagé (40 Mo au plus, images comprises).",
  recipient_full: "Cette personne a déjà plusieurs invitations en attente : elle doit d'abord y répondre.",
  too_many: "Tu as déjà plusieurs envois en cours : attends qu'ils soient acceptés ou annule-en un.",
  invalid_input: "Les informations saisies sont incomplètes.",
  not_found: "Cet envoi n'existe plus.",
  bad_state: "Cet envoi a déjà reçu une réponse.",
  incomplete: "L'envoi n'est pas complet : réessaie.",
  not_installed: "Le partage n'est pas encore activé sur le serveur.",
  locked: "Connexion requise.",
  network: "Réseau interrompu : réessaie.",
  server: "Le serveur a un problème : réessaie dans quelques minutes.",
};

export class ShareError extends Error {
  constructor(readonly code: string) {
    super(SHARE_MESSAGES[code] ?? SHARE_MESSAGES.server);
  }
}

async function call(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new ShareError("network");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { code?: string };
    throw new ShareError(body.code ?? "server");
  }
  return response;
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Taille d'envoi d'un dossier, avant d'envoyer quoi que ce soit. */
export async function measureDossier(storage: InvestigationStorage, dossierId: string): Promise<number> {
  return (await storage.exportDossier(dossierId)).length;
}

export async function sendDossier(storage: InvestigationStorage, input: { dossierId: string; dossierName: string; pseudo: string; code: string }, onProgress: (done: number, total: number) => void): Promise<void> {
  const text = await storage.exportDossier(input.dossierId);
  if (text.length > MAX_SHARE_CHARS) throw new ShareError("too_large");
  const chunks = splitText(text);
  const created = (await (await call("/api/shares", json({ pseudo: input.pseudo, code: input.code, dossierName: input.dossierName, totalChunks: chunks.length, sizeBytes: text.length }))).json()) as { id: string };
  try {
    for (const [seq, chunk] of chunks.entries()) {
      onProgress(seq, chunks.length);
      await call(`/api/shares/${created.id}/chunks/${seq}`, { method: "PUT", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: chunk });
    }
    await call(`/api/shares/${created.id}/complete`, { method: "POST" });
    onProgress(chunks.length, chunks.length);
  } catch (error) {
    // Un envoi inachevé ne doit pas rester ouvert : on l'annule, sans bloquer le message d'erreur.
    await call(`/api/shares/${created.id}/answer`, json({ action: "cancel" })).catch(() => undefined);
    throw error;
  }
}

export interface IncomingShare {
  id: string;
  fromName: string;
  dossierName: string;
  sizeBytes: number;
  totalChunks: number;
  createdAt: string;
}

export interface OutgoingShare {
  id: string;
  toName: string;
  dossierName: string;
  status: string;
  createdAt: string;
}

export async function loadShares(): Promise<{ incoming: IncomingShare[]; outgoing: OutgoingShare[] }> {
  return (await (await call("/api/shares")).json()) as { incoming: IncomingShare[]; outgoing: OutgoingShare[] };
}

/** Télécharge le dossier, l'ajoute à l'espace (copie « (de Pseudo) »), puis confirme l'acceptation : le serveur en supprime alors le contenu. */
export async function acceptShare(storage: InvestigationStorage, share: IncomingShare, onProgress: (done: number, total: number) => void): Promise<{ answered: boolean }> {
  const parts: string[] = [];
  for (let seq = 0; seq < share.totalChunks; seq++) {
    onProgress(seq, share.totalChunks);
    parts.push(await (await call(`/api/shares/${share.id}/chunks/${seq}`)).text());
  }
  await storage.importDossier(joinChunks(parts), { nameSuffix: ` (de ${share.fromName})` });
  try {
    await call(`/api/shares/${share.id}/answer`, json({ action: "accept" }));
    return { answered: true };
  } catch {
    return { answered: false };
  }
}

export async function declineShare(id: string): Promise<void> {
  await call(`/api/shares/${id}/answer`, json({ action: "decline" }));
}

export async function cancelShare(id: string): Promise<void> {
  await call(`/api/shares/${id}/answer`, json({ action: "cancel" }));
}
