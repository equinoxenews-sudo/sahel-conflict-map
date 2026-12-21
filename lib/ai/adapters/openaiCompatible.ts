// Adaptateur générique « compatible OpenAI » : un serveur à soi (vLLM, llama.cpp, Ollama, le futur GMKtec) ou une instance chez un client.
// L'adresse vient de la configuration (req.baseUrl, par exemple http://machine:8000/v1) ; jamais écrite dans le code.
// Aucun paramètre de réflexion n'est envoyé : chaque serveur a le sien, à régler au déploiement. Coût estimé nul (matériel en coût fixe).
import type { GenerateRequest, GenerateResult } from "../types";
import { chatCompletionsGenerate, type ChatProfile } from "./chatCompletions";

function endpointOf(req: GenerateRequest): string {
  const base = req.baseUrl?.trim().replace(/\/+$/, "");
  if (!base) throw new Error("Route « openai-compatible » : adresse du serveur absente (baseUrl).");
  return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
}

const profile: ChatProfile = {
  provider: "openai-compatible",
  label: "serveur compatible OpenAI",
  url: endpointOf,
  tokenField: "max_tokens",
  systemRole: "system",
  reasoning: () => ({}),
  authorization: (req) => {
    const headers: Record<string, string> = {};
    if (req.apiKey) headers.authorization = `Bearer ${req.apiKey}`;
    return headers;
  },
  free: true,
};

export function openaiCompatibleGenerate(req: GenerateRequest): Promise<GenerateResult> {
  return chatCompletionsGenerate(profile, req, { provider: "openai-compatible", model: req.model, baseUrl: req.baseUrl });
}
