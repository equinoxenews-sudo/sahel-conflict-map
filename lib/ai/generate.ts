// Aiguillage des appels directs : la route (fournisseur:modèle) du nom du modèle décide de l'adaptateur. Pas de repli ici : voir run.ts.
import { anthropicGenerate, anthropicToolLoop, openMessageStream as anthropicOpenStream } from "./adapters/anthropic";
import { mistralGenerate } from "./adapters/mistral";
import { openaiCompatibleGenerate } from "./adapters/openaiCompatible";
import { openaiGenerate } from "./adapters/openai";
import { parseModelSpec, requireAnthropic } from "./router";
import { assertInstanceAllows } from "./sovereign";
import type { GenerateRequest, GenerateResult, ToolLoopRequest, ToolLoopResult } from "./types";

/**
 * Une requête, une réponse texte, avec reprises sur refus passager. La route (fournisseur:modèle) décide de l'adaptateur.
 * Phase 2 : OpenAI, Mistral et « openai-compatible » existent mais aucune route de production ne les utilise encore.
 */
export async function generate(req: GenerateRequest): Promise<GenerateResult> {
  const route = parseModelSpec(req.model);
  assertInstanceAllows(route.provider, req.task);
  const routed = { ...req, model: route.model };
  switch (route.provider) {
    case "anthropic":
      return anthropicGenerate(routed);
    case "openai":
      return openaiGenerate(routed);
    case "mistral":
      return mistralGenerate(routed);
    case "openai-compatible":
      return openaiCompatibleGenerate(routed);
  }
}

/** Appel avec outils (recherche web, reprise après pause). Utilisé par les synthèses de zone et les points de situation. */
export async function generateWithTools(req: ToolLoopRequest): Promise<ToolLoopResult> {
  assertInstanceAllows("anthropic", req.task);
  return anthropicToolLoop({ ...req, model: requireAnthropic(parseModelSpec(req.model)) });
}

/**
 * Ouvre une réponse en flux. La lecture du flux, la coupure pour inactivité et les reprises restent dans
 * lib/synthesizeBriefs.ts (elles dépendent de son budget de temps) : seule la requête passe par ici.
 */
export async function openMessageStream(
  req: Pick<GenerateRequest, "model" | "apiKey" | "maxOutputTokens" | "reasoning" | "system" | "messages">,
  signal: AbortSignal,
): Promise<Response> {
  assertInstanceAllows("anthropic", undefined);
  return anthropicOpenStream({ ...req, model: requireAnthropic(parseModelSpec(req.model)) }, signal);
}
