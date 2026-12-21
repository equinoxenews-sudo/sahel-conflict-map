// Types communs de la couche IA (phase 1, 21/12/2026) : le code métier ne parle qu'à `lib/ai`, jamais à un fournisseur.
// Écarts voulus avec la consigne « fournisseur interchangeable » pour que la phase 1 ne change ni sorties ni coûts :
//  - `usage` garde la forme d'AiUsage (inputTokens, outputTokens, webSearches) que tout le suivi du budget lit déjà,
//    avec en plus les jetons de cache (toujours à 0 tant qu'aucun cache de prompt n'est demandé) ;
//  - `reasoning` absent = le modèle fait comme d'habitude (ce que faisaient les appels avant la couche commune) ;
//    "off" est envoyé explicitement au fournisseur.
import type { AiUsage } from "../aiBudget";

export type Provider = "anthropic" | "openai" | "mistral" | "openai-compatible";

export interface ModelRef {
  provider: Provider;
  model: string;
  baseUrl?: string;
}

/** Une tâche IA d'Équinoxe : sert à la journalisation et, plus tard, au routage par configuration. */
export type TaskName =
  | "breves"
  | "synthese-zone"
  | "psit"
  | "veille-osint"
  | "supervision"
  | "traduction-osint"
  | "essai";

export type ReasoningLevel = "off" | "low" | "medium" | "high";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface GenerateRequest {
  task: TaskName;
  /** Identifiant du modèle ; `anthropic:claude-haiku-5-5` et `claude-haiku-5-5` désignent la même route. */
  model: string;
  /** Clé du fournisseur (phase 1 : fournie par l'appelant, qui connaît sa tâche et son secret). Jamais journalisée. */
  apiKey: string;
  system?: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  /** Absent : réglage du fournisseur. Les modèles de raisonnement récents (OpenAI GPT-6) refusent parfois une température : n'en fixer que si nécessaire. */
  temperature?: number;
  reasoning?: ReasoningLevel;
  /** « json » demande au fournisseur le mode JSON ; la validation du contenu reste à l'appelant (le routeur s'en chargera en phase 3). */
  output?: { kind: "text" } | { kind: "json" };
  /** Adresse du point d'accès pour la route « openai-compatible » (par exemple `http://machine:8000/v1`) ; ignorée des autres. */
  baseUrl?: string;
  /** Données d'un client : seuls les fournisseurs autorisés pour lui pourront les recevoir (appliqué à partir de la phase 3). */
  dataClass: "public" | "client_confidential";
  timeoutMs?: number;
  /** Appelé avant chaque pause de reprise (journal du traitement). */
  onRetry?: (status: number, kind: string, pauseMs: number) => void;
}

export interface GenerateUsage extends AiUsage {
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface GenerateResult {
  text: string;
  usage: GenerateUsage;
  /** Estimation au tarif du modèle (lib/aiBudget.ts) ; la Console du fournisseur reste la référence. */
  costUsd: number;
  route: ModelRef;
  latencyMs: number;
  providerRequestId: string | null;
  /** "length" : la limite de jetons de sortie a été atteinte (réponse probablement coupée). "error" : refus du modèle ou filtre de contenu. */
  finishReason: "stop" | "length" | "error";
  /** Texte de refus du modèle, s'il a refusé de répondre (OpenAI). */
  refusal?: string;
}

/** Recherche web demandée au fournisseur (outil côté serveur, Anthropic seulement pour l'instant). */
export interface WebSearchOptions {
  maxUses: number;
  allowedDomains: readonly string[];
}

export interface ToolLoopRequest extends Omit<GenerateRequest, "messages" | "system" | "onRetry" | "timeoutMs"> {
  prompt: string;
  /** Recherche web ; absente = simple appel sans outil. */
  webSearch?: WebSearchOptions;
  /** Délai de chaque tour (une recherche longue peut être mise en pause et reprise). */
  turnTimeoutMs: number;
  /** Reprises après une pause du fournisseur (pause_turn). */
  maxContinuations: number;
}

/** Résultat d'un appel avec outils : en plus du texte, les blocs bruts du fournisseur (sources citées, recherches). */
export interface ToolLoopResult extends GenerateResult {
  /** Blocs de contenu du fournisseur, dans l'ordre. Leur lecture (sources du web) reste chez l'appelant tant qu'un seul fournisseur sait chercher. */
  blocks: ProviderBlock[];
  rawStopReason: string | null;
}

export type ProviderBlock = {
  type: string;
  text?: string;
  citations?: { url?: string; title?: string }[];
  content?: unknown;
};

/** Refus du fournisseur lors d'un appel avec outils : statut et corps conservés (le corps nomme les domaines refusés). */
export class ProviderRequestError extends Error {
  constructor(readonly status: number, readonly body: string) {
    super(`Anthropic API error: ${status} ${body.slice(0, 300)}`);
  }
}
