// Point d'entrée unique des appels IA d'Équinoxe. Le code métier importe d'ici, jamais d'un fournisseur ni de lib/ai/adapters/.
// Phase 1 : adaptateur Anthropic seul (voir lib/ai/types.ts pour les écarts avec la consigne « fournisseur interchangeable »).
import { anthropicGenerate, anthropicToolLoop, openMessageStream as anthropicOpenStream } from "./adapters/anthropic";
import { mistralGenerate } from "./adapters/mistral";
import { openaiCompatibleGenerate } from "./adapters/openaiCompatible";
import { openaiGenerate } from "./adapters/openai";
import { parseModelSpec, requireAnthropic } from "./router";
import type { GenerateRequest, GenerateResult, ToolLoopRequest, ToolLoopResult } from "./types";

export type {
  ChatMessage, GenerateRequest, GenerateResult, GenerateUsage, ModelRef, ProviderBlock, Provider, ReasoningLevel,
  TaskName, ToolLoopRequest, ToolLoopResult, WebSearchOptions,
} from "./types";
export { ProviderRequestError } from "./types";
export { parseModelSpec } from "./router";
export { readApiError, usesThinkingByDefault } from "./adapters/anthropic";

/**
 * Une requête, une réponse texte, avec reprises sur refus passager. La route (fournisseur:modèle) décide de l'adaptateur.
 * Phase 2 : OpenAI, Mistral et « openai-compatible » existent mais aucune route de production ne les utilise encore.
 */
export async function generate(req: GenerateRequest): Promise<GenerateResult> {
  const route = parseModelSpec(req.model);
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
  return anthropicOpenStream({ ...req, model: requireAnthropic(parseModelSpec(req.model)) }, signal);
}

/** Type des fonctions injectables dans les tests (les appelants n'utilisent que le texte et les jetons). */
export type TextGenerator = (req: GenerateRequest) => Promise<Pick<GenerateResult, "text" | "usage">>;
