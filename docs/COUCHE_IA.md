# Couche IA commune (`lib/ai`)

Tous les appels aux modèles passent par `lib/ai` ; aucun autre fichier ne connaît l'adresse ou les en-têtes d'un fournisseur
(verrou : `tests/ai-lock.test.ts` et la règle ESLint `no-restricted-imports`).

## Points d'entrée

| Fonction | Usage |
|---|---|
| `run(req)` | Appel routé : liste de routes par tâche et profil, repli, disjoncteur, validation JSON. À utiliser par défaut. |
| `generate(req)` | Appel direct d'une route précise (`fournisseur:modèle`), sans repli. Scripts d'essai. |
| `generateWithTools(req)` | Recherche web avec reprise après pause. Anthropic seulement. |
| `openMessageStream(req, signal)` | Réponse en flux (brèves). Anthropic seulement. |

Fournisseurs : `anthropic`, `openai`, `mistral`, `openai-compatible` (serveur à soi, adresse dans `AI_COMPATIBLE_BASE_URL`).

## Choisir les routes d'une tâche (du plus prioritaire au moins prioritaire)

1. **Table `ai_routes`** (`supabase/add-ai-routes.sql`), mise en cache 60 s : se change sans redéploiement.
2. **Variable `AI_ROUTE_<TÂCHE>`** (`AI_ROUTE_TRI`, `AI_ROUTE_BREVES`…, suffixe `_SOUVERAIN` pour le profil souverain) :
   `anthropic:claude-haiku-5-5,mistral:mistral-small-2603`.
3. **Route par défaut du code** : celle que l'appelant passe dans `model`. Sans configuration, c'est donc le comportement d'avant.

`BRIEFS_MODEL` continue de fonctionner : il remplace la première route des brèves.

## Clés

`ANTHROPIC_API_KEY` (clés existantes, une par tâche), `OPENAI_API_KEY`, `MISTRAL_API_KEY`, `AI_COMPATIBLE_API_KEY` (facultative).
Une clé absente désactive simplement les routes de ce fournisseur.

## Profils et données de client

- `standard` : tous les fournisseurs.
- `souverain` : Mistral ou le point d'accès désigné, jamais Anthropic ni OpenAI. Réglé par compte (`accounts.ai_profile`), jamais par le client.
- Données de client (`dataClass: "client_confidential"`) : seuls les fournisseurs autorisés pour lui servent ; sans route autorisée, l'appel est refusé
  (`AiRouteRefusedError`) : jamais de repli vers un fournisseur non autorisé.

## Repli et disjoncteur

On passe à la route suivante sur : erreur 5xx, 429 (débit ou plafond de dépenses du fournisseur), délai dépassé, coupure réseau, sortie JSON coupée
par la limite de jetons, JSON invalide après une réparation. Une erreur de requête (4xx) n'est jamais contournée : c'est un défaut à corriger.
Disjoncteur par fournisseur : `AI_BREAKER_FAILURES` échecs (5) en `AI_BREAKER_WINDOW_MIN` minutes (10) écartent le fournisseur
`AI_BREAKER_COOLDOWN_MIN` minutes (15). L'état est celui du processus.

## Brèves, synthèses de zone, PSIT

Ces trois traitements passent par `generate*`/`openMessageStream` (flux et recherche web propres à Anthropic) : ils n'ont pas encore de repli.
Le tri, les traductions et synthèses de la Supervision, la veille et la traduction OSINT passent par `run`.
