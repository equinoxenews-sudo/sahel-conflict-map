// Découpe d'un dossier exporté en morceaux pour l'envoi (une requête ne dépasse pas ~4,5 Mo sur l'hébergeur). Pur, testé.

/** Taille d'un morceau, en caractères : sous la limite d'une requête, base64 des images comprise. */
export const CHUNK_CHARS = 2_500_000;
/** Taille maximale d'un dossier envoyé, en caractères. */
export const MAX_SHARE_CHARS = 40_000_000;

/** Coupe le texte sans jamais séparer deux moitiés d'un caractère (paire de substitution) : chaque morceau reste un texte valide. */
export function splitText(text: string, size: number = CHUNK_CHARS): string[] {
  if (text.length === 0) return [""];
  const out: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const code = text.charCodeAt(end);
      if (code >= 0xdc00 && code <= 0xdfff) end = end - 1 > start ? end - 1 : end + 1;
    }
    out.push(text.slice(start, end));
    start = end;
  }
  return out;
}

export const joinChunks = (chunks: readonly string[]): string => chunks.join("");

/** « 3,2 Mo » : taille lisible d'un envoi (un caractère ≈ un octet, les images étant en base64). */
export function readableSize(chars: number): string {
  if (chars < 1_000_000) return `${Math.max(1, Math.round(chars / 1000))} Ko`;
  return `${(chars / 1_000_000).toFixed(1).replace(".", ",")} Mo`;
}
