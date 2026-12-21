// Lecture et validation du JSON renvoyé par un modèle (commune à tous les fournisseurs, consigne §4).
import type { ZodType } from "zod";

/** Extrait un objet ou une liste JSON d'une réponse, même entourée de texte ou d'une clôture ```json. */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.search(/[[{]/);
    const end = Math.max(trimmed.lastIndexOf("}"), trimmed.lastIndexOf("]"));
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("réponse sans JSON lisible");
  }
}

export type JsonCheck = { ok: true; value: unknown } | { ok: false; error: string };

export function validateJson(text: string, schema: ZodType): JsonCheck {
  let parsed: unknown;
  try {
    parsed = parseJsonLoose(text);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "JSON illisible" };
  }
  const result = schema.safeParse(parsed);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, error: result.error.issues.slice(0, 5).map((issue) => `${issue.path.join(".") || "(racine)"} : ${issue.message}`).join(" ; ") };
}

/** Message de réparation : renvoie la sortie fautive et l'erreur de validation (une seule relance, consigne §4). */
export function repairPrompt(error: string): string {
  return `Ta réponse précédente est invalide : ${error}. Renvoie uniquement le JSON corrigé, sans texte autour.`;
}
