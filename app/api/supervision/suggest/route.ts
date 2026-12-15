import { COUNTRY_CODES } from "@/lib/countryCodes";
import { failure, json, readJson, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { OBJECTIVES, objectiveLabels, readObjectives } from "@/lib/supervision/core/scope";
import { adminDb } from "@/lib/supervision/core/store";
import { BRIEF_MAX, BRIEF_MIN, suggestForBrief } from "@/lib/supervision/suggest/suggest";
import { triageConfig } from "@/lib/supervision/triage/run";

export const maxDuration = 60;

// Création assistée : à partir du texte libre de l'utilisateur, propose mots-clés, entités, exclusions, critère d'alerte et sources
// VÉRIFIÉES. Un appel IA court (moins d'un centime), réservé dans le registre de budget. Rien n'est créé ni enregistré ici.
export async function POST(request: Request) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const body = await readJson(request, 5_000);
  if (!body.ok) return failure(body.code);
  const input = (typeof body.value === "object" && body.value !== null ? body.value : {}) as Record<string, unknown>;
  const brief = typeof input.brief === "string" ? input.brief.replace(/\s+/g, " ").trim() : "";
  const country = COUNTRY_CODES.find((entry) => entry.iso3 === (typeof input.country === "string" ? input.country.toUpperCase() : ""));
  const objectives = readObjectives(input);
  if (brief.length < BRIEF_MIN || brief.length > BRIEF_MAX || !country || objectives.length === 0) return json({ error: "invalid_input", code: "invalid_input", min: BRIEF_MIN, max: BRIEF_MAX }, { status: 400 });
  const config = triageConfig();
  if (!config) return json({ code: "no_ai" }, { status: 409 });
  try {
    const outcome = await suggestForBrief({ ownerId: owner.ownerId }, { brief, country: country.name, objectives: objectiveLabels(objectives.length ? objectives : [OBJECTIVES[0].key]) }, config, adminDb());
    if (!outcome.ok) return json({ code: outcome.code }, { status: outcome.code === "budget" ? 429 : 502 });
    return json({ suggestions: outcome.suggestions, sources: outcome.sources, unverified: outcome.unverified });
  } catch (error) {
    return storeProblem(error);
  }
}
