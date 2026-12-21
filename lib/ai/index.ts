// Point d'entrée unique des appels IA d'Équinoxe. Le code métier importe d'ici, jamais d'un fournisseur ni de lib/ai/adapters/.
//  - `run` : appel routé (liste de routes par tâche et profil, repli, disjoncteur, validation JSON) : à utiliser par défaut ;
//  - `generate` : appel direct d'une route précise (essais, scripts) ;
//  - `generateWithTools` et `openMessageStream` : recherche web et flux, réservés à Anthropic.
import type { GenerateResult, RunRequest } from "./types";

export type {
  AiProfile, ChatMessage, GenerateRequest, GenerateResult, GenerateUsage, ModelRef, ProviderBlock, Provider, ReasoningLevel,
  RunRequest, TaskName, ToolLoopRequest, ToolLoopResult, WebSearchOptions,
} from "./types";
export { AiAllRoutesFailedError, AiRouteRefusedError, ProviderCallError, ProviderRequestError } from "./types";
export { parseModelSpec } from "./router";
export { readApiError, usesThinkingByDefault } from "./adapters/anthropic";
export { generate, generateWithTools, openMessageStream } from "./generate";
export { run } from "./run";

/** Type des fonctions injectables dans les tests (les appelants n'utilisent que le texte et les jetons). */
export type TextGenerator = (req: RunRequest) => Promise<Pick<GenerateResult, "text" | "usage">>;
