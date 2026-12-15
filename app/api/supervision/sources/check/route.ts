import { failure, json, readJson, storeProblem, supervisionOwner } from "@/lib/supervision/core/http";
import { checkSource } from "@/lib/supervision/collect/sources";

export const maxDuration = 30;

// Vérifie une source avant de l'ajouter à une veille : chaîne Telegram publique, flux RSS, ou site dont on retrouve le flux.
// Sans IA. Les adresses sont lues par le serveur avec les protections de lib/safeFetch.ts.
export async function POST(request: Request) {
  const owner = await supervisionOwner();
  if (!owner.ok) return owner.response;
  const body = await readJson(request, 2_000);
  if (!body.ok) return failure(body.code);
  const input = typeof body.value === "object" && body.value !== null ? (body.value as { input?: unknown }).input : undefined;
  if (typeof input !== "string") return failure("invalid_input");
  try {
    return json(await checkSource(input));
  } catch (error) {
    return storeProblem(error);
  }
}
