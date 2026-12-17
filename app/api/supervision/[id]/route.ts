import { getDashboard } from "@/lib/supervision/core/dashboards";
import { failure, isUuid, json, readJson, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { NAME_MAX, NAME_MIN } from "@/lib/supervision/core/scope";
import { deleteSupervision, getSupervision, renameSupervision } from "@/lib/supervision/core/store";

// Une Supervision DU COMPTE CONNECTÉ avec son tableau de bord. Pour tout autre compte : 404 (on ne révèle même pas qu'elle existe).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const { id } = await params;
  if (!isUuid(id)) return failure("not_found");
  try {
    const supervision = await getSupervision(owner.ownerId, id);
    if (!supervision) return failure("not_found");
    const dashboard = await getDashboard(owner.ownerId, id);
    return json({ supervision, dashboard });
  } catch (error) {
    return storeProblem(error);
  }
}

// Renommer une Supervision du compte connecté : { name }. Aucun effet sur le périmètre, la collecte ni les crédits.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const { id } = await params;
  if (!isUuid(id)) return failure("not_found");
  const body = await readJson(request, 1_000);
  if (!body.ok) return failure(body.code);
  const raw = typeof body.value === "object" && body.value !== null ? (body.value as { name?: unknown }).name : undefined;
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (name.length < NAME_MIN || name.length > NAME_MAX) return json({ error: "invalid_input", code: "invalid_input", errors: [`Le nom doit faire de ${NAME_MIN} à ${NAME_MAX} caractères.`] }, { status: 400 });
  try {
    const result = await renameSupervision(owner.ownerId, id, name);
    if (!result.ok) return failure(result.code, result.detail);
    return json({ name: result.name });
  } catch (error) {
    return storeProblem(error);
  }
}

// Suppression d'une Supervision du compte connecté : un brouillon, une Supervision en pause ou en erreur (une Supervision active doit d'abord
// être mise en pause). Elle sort de la liste et libère sa place ; ses données ne sont pas effacées de la base.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const { id } = await params;
  if (!isUuid(id)) return failure("not_found");
  try {
    const result = await deleteSupervision(owner.ownerId, id);
    if (!result.ok) return failure(result.code, result.detail);
    return json({ state: "deleted" });
  } catch (error) {
    return storeProblem(error);
  }
}
