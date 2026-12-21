// Adaptateur OpenAI (API Chat Completions). Source : developers.openai.com, relevé du 21/12/2026.
// OpenAI recommande désormais l'API Responses pour les modèles de raisonnement ; Chat Completions reste prise en charge et sert ici
// de format commun avec Mistral et les serveurs libres. À rouvrir si OpenAI retire des fonctions de Chat Completions
// (déjà vrai pour les appels de fonctions avec GPT-6 Astra et GPT-6.1 Sol, dont nous n'avons pas l'usage).
import type { GenerateRequest, GenerateResult, ReasoningLevel } from "../types";
import { chatCompletionsGenerate, type ChatProfile } from "./chatCompletions";

const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";

/** Familles qui acceptent « none » (GPT-6 Luna et Terra) ; Astra et Sol répondent 400 à « none » : leur minimum est « low ». */
const ACCEPTS_NONE = /gpt-6(\.\d+)?-(luna|terra)/i;

/** Niveau de réflexion le plus bas permis par le modèle (consigne §4). Par défaut « low », accepté par toute la famille de raisonnement. */
export function lowestOpenAiEffort(model: string): "none" | "low" {
  return ACCEPTS_NONE.test(model) ? "none" : "low";
}

const profile: ChatProfile = {
  provider: "openai",
  label: "OpenAI",
  url: () => OPENAI_CHAT_URL,
  tokenField: "max_completion_tokens",
  // Les exemples de la référence utilisent « developer » ; « system » n'est pas confirmé pour GPT-6.
  systemRole: "developer",
  reasoning: (level: ReasoningLevel | undefined, model: string) => {
    if (level === undefined) return {};
    return { reasoning_effort: level === "off" ? lowestOpenAiEffort(model) : level };
  },
  authorization: (req) => ({ authorization: `Bearer ${req.apiKey}` }),
};

export function openaiGenerate(req: GenerateRequest): Promise<GenerateResult> {
  return chatCompletionsGenerate(profile, req, { provider: "openai", model: req.model });
}
