import { lookup } from "node:dns/promises";
import { hostProblem, isPrivateAddress } from "./supervision/collect/sourceInput";

// Lecture d'une adresse FOURNIE PAR UN UTILISATEUR (flux d'un média, site à explorer). Serveur uniquement. Le serveur ne doit jamais
// pouvoir être utilisé pour lire son propre réseau interne : adresse vérifiée avant chaque lecture, redirections suivies à la main
// (chaque étape est revérifiée, 3 au plus), noms résolus et refusés s'ils pointent vers une adresse privée, taille et durée bornées.

export interface PublicText {
  ok: boolean;
  status: number;
  /** Adresse finale, après redirections. */
  url: string;
  text: string;
}

const MAX_REDIRECTS = 3;

export async function fetchPublicText(rawUrl: string, options: { timeoutMs?: number; maxBytes?: number; accept?: string } = {}): Promise<PublicText | null> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBytes = options.maxBytes ?? 2_000_000;
  const deadline = Date.now() + timeoutMs;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (hostProblem(url)) return null;
      const addresses = await lookup(url.hostname, { all: true });
      if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) return null;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      const res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(remaining),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; EquinoxeNewsBot/1.0)", Accept: options.accept ?? "*/*" },
        cache: "no-store",
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, url);
        continue;
      }
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let text = "";
      let size = 0;
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          break;
        }
        text += decoder.decode(value, { stream: true });
      }
      return { ok: res.ok, status: res.status, url: url.toString(), text };
    }
    return null;
  } catch {
    return null;
  }
}
