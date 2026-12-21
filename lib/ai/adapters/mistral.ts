// Adaptateur Mistral (API chat completions de la plateforme). Source : docs.mistral.ai, relevé du 21/12/2026.
import type { GenerateRequest, GenerateResult, ReasoningLevel } from "../types";
import { chatCompletionsGenerate, type ChatProfile } from "./chatCompletions";

const MISTRAL_CHAT_URL = "https://api.mistral.ai/v1/chat/completions";

/** Mistral Small 4 (alias compris) et Medium 3.5 : « none » ou « high » (valeurs documentées pour ces deux modèles). */
const SMALL_OR_MEDIUM = /^(mistral-small-(2603|4-0-26-03|latest)|mistral-medium-3-5)$/i;
/** Mistral Large 4 ne comprend plus « none » : son minimum est « low ». */
const LARGE_4 = /^mistral-large-4/i;

/**
 * « off » : « none » sur Small 4 / Medium 3.5 (la doc précise que le modèle réfléchit alors « minimalement » et que la trace est omise),
 * « low » sur Large 4. Autre niveau : « high », seule autre valeur documentée pour Small 4. Modèle inconnu : rien n'est envoyé.
 */
export function mistralReasoning(level: ReasoningLevel | undefined, model: string): Record<string, unknown> {
  if (level === undefined) return {};
  if (SMALL_OR_MEDIUM.test(model)) return { reasoning_effort: level === "off" ? "none" : "high" };
  if (LARGE_4.test(model)) return { reasoning_effort: level === "off" ? "low" : level === "high" ? "high" : level };
  return {};
}

const profile: ChatProfile = {
  provider: "mistral",
  label: "Mistral",
  url: () => MISTRAL_CHAT_URL,
  tokenField: "max_tokens",
  systemRole: "system",
  reasoning: mistralReasoning,
  authorization: (req) => ({ authorization: `Bearer ${req.apiKey}` }),
};

export function mistralGenerate(req: GenerateRequest): Promise<GenerateResult> {
  return chatCompletionsGenerate(profile, req, { provider: "mistral", model: req.model });
}
