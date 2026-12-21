// Adaptateur Anthropic : le SEUL fichier du dépôt qui connaît l'adresse de l'API, ses en-têtes et la forme de ses requêtes.
// Verrouillé par tests/ai-lock.test.ts (aucune autre adresse de fournisseur hors de lib/ai/adapters/).
// Phase 1 (21/12/2026) : le comportement des trois appels existants est repris tel quel (reprises, délais, erreurs) ;
// seul l'emplacement du code change.
import { addUsage, EMPTY_USAGE, estimateCostUsd, pricingFromEnv, usageFromResponse, type AiUsage } from "../../aiBudget";
import { classifyApiError, parseRetryAfter, retryDelayMs, type ApiErrorInfo } from "../../anthropicErrors";
import { wellFormed } from "../../wellFormed";
import {
  ProviderCallError,
  ProviderRequestError,
  type GenerateRequest,
  type GenerateResult,
  type GenerateUsage,
  type ModelRef,
  type ProviderBlock,
  type ReasoningLevel,
  type ToolLoopRequest,
  type ToolLoopResult,
} from "../types";

export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_TIMEOUT_MS = 120_000;

/** Modèles de la famille 5 : la réflexion est active par défaut, il faut la désactiver pour un simple travail de rédaction. */
export function usesThinkingByDefault(model: string): boolean {
  return /(haiku|sonnet|opus)-5/i.test(model);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function routeOf(model: string): ModelRef {
  return { provider: "anthropic", model };
}

/** Traduction du niveau de réflexion commun : « off » est envoyé explicitement (sinon Haiku 5.5 consomme sa limite de sortie à réfléchir). */
function thinkingParam(reasoning: ReasoningLevel | undefined): { thinking: { type: "disabled" } } | Record<string, never> {
  if (reasoning === undefined) return {};
  if (reasoning === "off") return { thinking: { type: "disabled" } };
  throw new Error(`Niveau de réflexion « ${reasoning} » non pris en charge (phase 1 : seulement « off » ou le comportement par défaut du modèle).`);
}

interface BodyOptions {
  /** Réponse en flux (SSE). */
  stream?: boolean;
  /** Retire les moitiés de paires de substitution des textes (un emoji coupé en deux ferait refuser la requête, 400). */
  sanitize?: boolean;
}

function buildBody(req: Pick<GenerateRequest, "model" | "maxOutputTokens" | "reasoning" | "temperature" | "system" | "messages">, options: BodyOptions = {}) {
  const clean = options.sanitize ? wellFormed : (text: string) => text;
  return {
    model: req.model,
    max_tokens: req.maxOutputTokens,
    ...thinkingParam(req.reasoning),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.system ? { system: clean(req.system) } : {}),
    messages: req.messages.map((message) => ({ role: message.role, content: clean(message.content) })),
    ...(options.stream ? { stream: true } : {}),
  };
}

/** L'unique envoi HTTP vers l'API Messages. */
export function postMessages(apiKey: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  return fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

/** Ouvre une réponse en flux ; la lecture, la surveillance d'inactivité et les reprises restent à l'appelant (lib/synthesizeBriefs.ts). */
export function openMessageStream(
  req: Pick<GenerateRequest, "model" | "apiKey" | "maxOutputTokens" | "reasoning" | "system" | "messages">,
  signal: AbortSignal,
): Promise<Response> {
  return postMessages(req.apiKey, buildBody(req, { stream: true }), signal);
}

/** Statut, type, message, délai demandé et identifiant d'une réponse d'erreur de l'API. */
export async function readApiError(res: Response): Promise<ApiErrorInfo> {
  let type: string | null = null;
  let message: string | null = null;
  try {
    const body = (await res.json()) as { error?: { type?: unknown; message?: unknown } };
    if (typeof body?.error?.type === "string") type = body.error.type;
    if (typeof body?.error?.message === "string") message = body.error.message;
  } catch {
    // Corps absent ou illisible : le statut suffit.
  }
  return {
    status: res.status,
    type,
    message,
    retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
    requestId: res.headers.get("request-id"),
  };
}

type MessageData = {
  content?: ProviderBlock[];
  stop_reason?: string | null;
  usage?: Record<string, unknown>;
};

function generateUsage(data: unknown): GenerateUsage {
  const raw = (data as MessageData | null)?.usage;
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  return { ...usageFromResponse(data), cacheReadTokens: num(raw?.cache_read_input_tokens), cacheWriteTokens: num(raw?.cache_creation_input_tokens) };
}

const finishReasonOf = (stopReason: string | null | undefined): GenerateResult["finishReason"] => (stopReason === "max_tokens" ? "length" : "stop");

function costOf(usage: AiUsage, model: string): number {
  return estimateCostUsd(usage, pricingFromEnv(process.env, model));
}

/**
 * Une requête, une réponse texte. Les refus passagers (surcharge, débit) sont retentés deux fois au plus, après une pause ;
 * un plafond de dépenses ou une erreur de requête ne l'est jamais.
 */
export async function anthropicGenerate(req: GenerateRequest): Promise<GenerateResult> {
  const started = Date.now();
  const body = buildBody(req, { sanitize: true });
  for (let retry = 1; ; retry++) {
    const res = await postMessages(req.apiKey, body, AbortSignal.timeout(req.timeoutMs ?? DEFAULT_TIMEOUT_MS));
    if (res.ok) {
      const data = (await res.json()) as MessageData;
      const usage = generateUsage(data);
      return {
        text: data.content?.find((block) => block.type === "text")?.text ?? "",
        usage,
        costUsd: costOf(usage, req.model),
        route: routeOf(req.model),
        latencyMs: Date.now() - started,
        providerRequestId: res.headers.get("request-id"),
        finishReason: finishReasonOf(data.stop_reason),
      };
    }
    const info = await readApiError(res);
    const kind = classifyApiError(info.status, info.type, info.message);
    const pause = retryDelayMs(kind, retry, info.retryAfterMs);
    if (pause === null) {
      throw new ProviderCallError(
        `API Anthropic : ${info.status}${info.type ? ` (${info.type})` : ""}${kind === "spend_limit" ? " — plafond de dépenses ou crédit épuisé" : ""}`,
        "anthropic",
        info.status,
        kind,
      );
    }
    req.onRetry?.(info.status, kind, pause);
    await sleep(pause);
  }
}

/**
 * Appel avec outils : une recherche web longue peut être mise en pause (pause_turn) ; on renvoie alors le contenu
 * déjà produit pour la reprendre là où elle s'était arrêtée. Sans reprise sur surcharge : le refus est levé tel quel
 * (statut et corps) pour que l'appelant sache quels domaines l'API a refusés.
 */
export async function anthropicToolLoop(req: ToolLoopRequest): Promise<ToolLoopResult> {
  const started = Date.now();
  const tools = req.webSearch
    ? [{ type: "web_search_20250305", name: "web_search", max_uses: req.webSearch.maxUses, allowed_domains: [...req.webSearch.allowedDomains] }]
    : undefined;

  const blocks: ProviderBlock[] = [];
  let assistantContent: ProviderBlock[] = [];
  let usage: AiUsage = { ...EMPTY_USAGE };
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let stopReason: string | null = null;
  let providerRequestId: string | null = null;

  for (let turn = 0; turn <= req.maxContinuations; turn++) {
    const messages: { role: string; content: unknown }[] = [{ role: "user", content: req.prompt }];
    if (assistantContent.length > 0) messages.push({ role: "assistant", content: assistantContent });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), req.turnTimeoutMs);
    try {
      const res = await postMessages(
        req.apiKey,
        { model: req.model, max_tokens: req.maxOutputTokens, ...thinkingParam(req.reasoning), tools, messages },
        controller.signal,
      );
      if (!res.ok) throw new ProviderRequestError(res.status, await res.text());
      const data = (await res.json()) as MessageData;
      const turnUsage = generateUsage(data);
      usage = addUsage(usage, turnUsage);
      cacheReadTokens += turnUsage.cacheReadTokens;
      cacheWriteTokens += turnUsage.cacheWriteTokens;
      stopReason = data.stop_reason ?? null;
      providerRequestId = res.headers.get("request-id") ?? providerRequestId;
      const content = data.content ?? [];
      blocks.push(...content);
      assistantContent = [...assistantContent, ...content];
      if (data.stop_reason !== "pause_turn") break;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    text: blocks.filter((block) => block.type === "text").map((block) => block.text ?? "").join(""),
    usage: { ...usage, cacheReadTokens, cacheWriteTokens },
    costUsd: costOf(usage, req.model),
    route: routeOf(req.model),
    latencyMs: Date.now() - started,
    providerRequestId,
    finishReason: finishReasonOf(stopReason),
    blocks,
    rawStopReason: stopReason,
  };
}
