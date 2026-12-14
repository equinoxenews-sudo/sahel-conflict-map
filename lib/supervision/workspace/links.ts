// Liens entre une Supervision et les dossiers (notes, graph) : logique pure, testée. Sans réseau ni React.

/** Longueur maximale d'un nom d'entité repris d'une sélection. */
export const ENTITY_NAME_MAX = 80;

const CHECKBOX = /^(\s*)(?:[-*]\s+)?\[( |x|X)?\]\s+(.*)$/;

export interface NoteLine {
  index: number;
  /** null : ligne ordinaire ; sinon case à cocher, cochée ou non. */
  checked: boolean | null;
  text: string;
}

/** Lignes d'une note : « [ ] … » ou « - [ ] … » sont des cases à cocher. */
export function noteLines(body: string): NoteLine[] {
  return body.split(/\r?\n/).map((line, index) => {
    const box = CHECKBOX.exec(line);
    return box ? { index, checked: box[2]?.toLowerCase() === "x", text: box[3] } : { index, checked: null, text: line };
  });
}

/** Coche ou décoche la ligne donnée ; le reste de la note n'est pas touché. */
export function toggleLine(body: string, index: number): string {
  const lines = body.split("\n");
  const box = CHECKBOX.exec(lines[index]?.replace(/\r$/, "") ?? "");
  if (!box) return body;
  lines[index] = `${box[1]}- [${box[2]?.toLowerCase() === "x" ? " " : "x"}] ${box[3]}`;
  return lines.join("\n");
}

/** Ajoute une case vide en fin de texte. */
export const addCheckbox = (body: string): string => `${body}${body === "" || body.endsWith("\n") ? "" : "\n"}- [ ] `;

export type Segment = { term: false; text: string } | { term: true; text: string };

/** Découpe un texte sur ses [termes entre crochets]. Les liens [[…]] et les cases vides ne sont pas des termes. */
export function bracketSegments(text: string): Segment[] {
  const out: Segment[] = [];
  const pattern = /(?<!\[)\[([^\[\]\n]{2,80})\](?!\])/g;
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    if (!match[1].trim()) continue;
    if (match.index > from) out.push({ term: false, text: text.slice(from, match.index) });
    out.push({ term: true, text: match[1].trim() });
    from = match.index + match[0].length;
  }
  if (from < text.length) out.push({ term: false, text: text.slice(from) });
  return out;
}

/** Sélection utilisable : sur une ligne, sans ponctuation autour ; "" si elle est vide ou trop courte. */
export function cleanSelection(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim().replace(/^[\s"'«»“”()\[\]{},;:.!?–—-]+|[\s"'«»“”()\[\]{},;:.!?–—-]+$/g, "");
  return flat.length >= 2 ? flat : "";
}
