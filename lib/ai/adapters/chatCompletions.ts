// Cœur commun des adaptateurs au format « chat completions » (OpenAI, Mistral, et tout serveur compatible comme le futur GMKtec).
// Chaque fournisseur n'écrit que ses différences (adresse, nom du champ de limite, rôle système, réflexion) dans un « profil ».
// Phase 2 (21/12/2026) : sources = documentation officielle de chaque fournisseur, relevée le 21/12/2026 ; ce qu'elle ne confirme pas
// est signalé par « non confirmé » et couvert par le test de fumée réel (tests/ai-smoke.test.ts, désactivé par défaut).
import { estimateCostUsd, pricingFromEnv } from "../../aiBudget";
import { retryDelayMs, type ApiErrorKind } from "../../anthropicErrors";
import { wellFormed } from "../../wellFormed";
import { ProviderCallError, type GenerateRequest, type GenerateResult, type GenerateUsage, type ModelRef, type Provider, type ReasoningLevel } from "../types";

export interface ChatProfile {
  provider: Provider;
  /** Nom lisible pour les messages d'erreur. */
  label: string;
  /** Adresse complète du point d'accès « chat completions ». */
  url: (req: GenerateRequest) => string;
  /** Champ de limite de sortie : OpenAI exige max_completion_tokens (réflexion comprise), Mistral et les serveurs libres max_tokens. */
  tokenField: "max_completion_tokens" | "max_tokens";
  /** Rôle du message système : « developer » dans les exemples d'OpenAI, « system » ailleurs. */
  systemRole: "system" | "developer";
  /** Paramètres de réflexion à ajouter à la requête pour ce niveau et ce modèle (vide si le modèle n'en a pas). */
  reasoning: (level: ReasoningLevel | undefined, model: string) => Record<string, unknown>;
  /** En-tête d'authentification ; absent si le serveur n'en demande pas (serveur local). */
  authorization: (req: GenerateRequest) => Record<string, string>;
  /** Coût nul pour un serveur à soi (le matériel est un coût fixe suivi ailleurs). */
  free?: boolean;
}

interface ChatData {
  id?: string;
  choices?: {
    message?: { content?: unknown; refusal?: unknown };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number } | null;
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const DEFAULT_TIMEOUT_MS = 120_000;

/** Texte de la réponse : une chaîne, ou une liste de morceaux (Mistral avec réflexion : « thinking » écarté, « text » gardé). */
export function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((chunk) => (chunk && typeof chunk === "object" && (chunk as { type?: unknown }).type === "text" ? String((chunk as { text?: unknown }).text ?? "") : ""))
    .join("");
}

function finishReasonOf(reason: string | null | undefined): GenerateResult["finishReason"] {
  if (reason === "length" || reason === "model_length") return "length";
  if (reason === "content_filter" || reason === "error") return "error";
  return "stop";
}

/** Reprise après une pause : 429 de débit, surcharge ou erreur du service ; jamais pour un plafond de dépenses ni une erreur de requête. */
export function classifyChatError(status: number, code: string | null, type: string | null, message: string | null): ApiErrorKind {
  const haystack = `${code ?? ""} ${type ?? ""} ${message ?? ""}`;
  if (status === 402) return "spend_limit";
  if (status === 429) return /spend_limit|credit_balance|usage_limit|insufficient_quota|quota|billing/i.test(haystack) ? "spend_limit" : "rate_limited";
  if ([500, 502, 503, 504, 529].includes(status)) return "overloaded";
  return "other";
}

interface ChatErrorInfo {
  status: number;
  code: string | null;
  type: string | null;
  message: string | null;
  retryAfterMs: number | null;
}

/** Délai demandé par le service : Retry-After-Ms (OpenAI, millisecondes) puis Retry-After (secondes). */
function retryAfterOf(res: Response): number | null {
  const ms = Number(res.headers.get("retry-after-ms"));
  if (res.headers.get("retry-after-ms") && Number.isFinite(ms) && ms >= 0) return Math.round(ms);
  const seconds = Number(res.headers.get("retry-after"));
  return res.headers.get("retry-after") && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
}

async function readChatError(res: Response): Promise<ChatErrorInfo> {
  let code: string | null = null;
  let type: string | null = null;
  let message: string | null = null;
  try {
    const body = (await res.json()) as { error?: { code?: unknown; type?: unknown; message?: unknown }; message?: unknown; type?: unknown; detail?: unknown };
    const error = body?.error;
    if (typeof error?.code === "string") code = error.code;
    if (typeof error?.type === "string") type = error.type;
    else if (typeof body?.type === "string") type = body.type;
    if (typeof error?.message === "string") message = error.message;
    else if (typeof body?.message === "string") message = body.message;
    else if (typeof body?.detail === "string") message = body.detail;
  } catch {
    // Corps absent ou illisible : le statut suffit.
  }
  return { status: res.status, code, type, message, retryAfterMs: retryAfterOf(res) };
}

export function buildChatBody(profile: ChatProfile, req: GenerateRequest): Record<string, unknown> {
  const messages: { role: string; content: string }[] = [];
  if (req.system) messages.push({ role: profile.systemRole, content: wellFormed(req.system) });
  for (const message of req.messages) messages.push({ role: message.role, content: wellFormed(message.content) });
  return {
    model: req.model,
    [profile.tokenField]: req.maxOutputTokens,
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...profile.reasoning(req.reasoning, req.model),
    ...(req.output?.kind === "json" ? { response_format: { type: "json_object" } } : {}),
    messages,
  };
}

function usageOf(data: ChatData): GenerateUsage {
  // Les jetons de réflexion sont déjà comptés dans completion_tokens (facturés comme de la sortie).
  // prompt_tokens comprend les jetons lus en cache : le coût estimé reste donc prudent (le cache coûte moins cher).
  return {
    inputTokens: num(data.usage?.prompt_tokens),
    outputTokens: num(data.usage?.completion_tokens),
    webSearches: 0,
    cacheReadTokens: num(data.usage?.prompt_tokens_details?.cached_tokens),
    cacheWriteTokens: 0,
  };
}

/** Une requête, une réponse texte, avec les mêmes reprises que l'adaptateur Anthropic (deux au plus, sur refus passager). */
export async function chatCompletionsGenerate(profile: ChatProfile, req: GenerateRequest, route: ModelRef): Promise<GenerateResult> {
  const started = Date.now();
  const url = profile.url(req);
  const body = JSON.stringify(buildChatBody(profile, req));
  for (let retry = 1; ; retry++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...profile.authorization(req) },
      body,
      signal: AbortSignal.timeout(req.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = (await res.json()) as ChatData;
      const choice = data.choices?.[0];
      const refusal = typeof choice?.message?.refusal === "string" && choice.message.refusal ? choice.message.refusal : undefined;
      const usage = usageOf(data);
      return {
        text: contentText(choice?.message?.content),
        usage,
        costUsd: profile.free ? 0 : estimateCostUsd(usage, pricingFromEnv(process.env, req.model)),
        route,
        latencyMs: Date.now() - started,
        // En-tête x-request-id (OpenAI) ; à défaut l'identifiant de la réponse (Mistral : en-tête non confirmé).
        providerRequestId: res.headers.get("x-request-id") ?? data.id ?? null,
        finishReason: refusal ? "error" : finishReasonOf(choice?.finish_reason),
        ...(refusal ? { refusal } : {}),
      };
    }
    const info = await readChatError(res);
    const kind = classifyChatError(info.status, info.code, info.type, info.message);
    const pause = retryDelayMs(kind, retry, info.retryAfterMs);
    if (pause === null) {
      const label = info.code ?? info.type;
      throw new ProviderCallError(
        `API ${profile.label} : ${info.status}${label ? ` (${label})` : ""}${kind === "spend_limit" ? " — plafond de dépenses ou crédit épuisé" : ""}`,
        profile.provider,
        info.status,
        kind,
      );
    }
    req.onRetry?.(info.status, kind, pause);
    await sleep(pause);
  }
}
