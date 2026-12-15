import { createDraft, listSupervisions } from "@/lib/supervision/core/store";
import { ALERT_BRIEF_MAX, applyScopeEdit, validateScopeEdit } from "@/lib/supervision/core/scopeEdit";
import { failure, json, readJson, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { getPolicy } from "@/lib/supervision/core/policy";
import { initialScope, validateCreateInput } from "@/lib/supervision/core/scope";

// Liste et création (en brouillon) des Supervisions DU COMPTE CONNECTÉ. Un brouillon ne consomme aucun crédit.
export async function GET() {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  try {
    const [supervisions, access] = await Promise.all([listSupervisions(owner.ownerId), owner.access()]);
    return json({ supervisions, access: { plan: access.plan, mode: access.mode, activeLimit: access.activeLimit, pausedLimit: access.pausedLimit, creditLimit: access.creditLimit } });
  } catch (error) {
    return storeProblem(error);
  }
}

export async function POST(request: Request) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const body = await readJson(request, 10_000);
  if (!body.ok) return failure(body.code);
  const input = validateCreateInput(body.value);
  if (!input.ok) return json({ error: "invalid_input", code: "invalid_input", errors: input.errors }, { status: 400 });
  try {
    // Création assistée : mots-clés, entités, exclusions, critère d'alerte et sources passent par la même validation qu'une modification.
    const extras = (typeof body.value === "object" && body.value !== null ? body.value : {}) as Record<string, unknown>;
    let snapshot = initialScope(input.value);
    if (["keywords", "entities", "exclusions", "sources", "alertBrief", "brief"].some((key) => extras[key] !== undefined)) {
      const brief = typeof extras.brief === "string" ? extras.brief : "";
      const edit = validateScopeEdit({ countries: [input.value.country], objective: input.value.objective, objectives: input.value.objectives ?? [input.value.objective], keywords: extras.keywords, entities: extras.entities, exclusions: extras.exclusions, sources: extras.sources, alertBrief: typeof extras.alertBrief === "string" && extras.alertBrief.trim() ? extras.alertBrief : brief.slice(0, ALERT_BRIEF_MAX) });
      if (!edit.ok) return json({ error: "invalid_input", code: "invalid_input", errors: edit.errors }, { status: 400 });
      snapshot = applyScopeEdit(snapshot, edit.value);
    }
    const result = await createDraft(owner.ownerId, input.value.name, snapshot, getPolicy());
    if (!result.ok) return failure(result.code, result.detail);
    return json({ id: result.supervision_id }, { status: 201 });
  } catch (error) {
    return storeProblem(error);
  }
}
