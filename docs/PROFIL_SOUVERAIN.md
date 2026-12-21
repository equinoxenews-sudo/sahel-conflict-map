# Profil souverain : une instance d'Équinoxe sans fournisseur d'IA non européen

Objectif : montrer à un partenaire (défense, institution) qu'**aucune donnée ne part chez Anthropic, OpenAI ni un autre fournisseur d'IA non européen**.
Les appels IA ne vont que chez Mistral (entreprise française) ou chez un serveur désigné (`openai-compatible`, par exemple hébergé chez le client).

## Ce que le code garantit

- `AI_INSTANCE_PROFILE=souverain` verrouille l'instance. Le contrôle est à l'aiguillage (`lib/ai/generate.ts`) : **aucun** point d'entrée
  (`generate`, `generateWithTools`, `openMessageStream`, `run`) n'envoie vers un fournisseur interdit, quel que soit le profil du compte ou de l'appelant.
- Un traitement sans version souveraine est **refusé**, pas redirigé : les brèves de zone, les synthèses de zone et les points de situation
  (flux et recherche web, propres à Anthropic aujourd'hui) ne tournent pas dans une instance souveraine.
- Le tri, les traductions, synthèses et suggestions de la Supervision, la veille OSINT et la traduction OSINT passent par `run` et suivent les routes
  souveraines configurées. Sans route souveraine, la tâche est refusée (erreur claire).
- Vérifié par des tests (`tests/ai-souverain.test.ts`) : réseau coupé, aucun appel ne part ; `npm run ai:souverain` affiche, tâche par tâche, ce qui partirait et chez qui.

## Mettre en place l'instance de démonstration

1. **Un déploiement à part** (projet Vercel et base Supabase de démonstration, jamais la production). À créer par Nicolas.
2. **Variables d'environnement de cette instance** (Vercel et, si des tâches planifiées y tournent, secrets GitHub) :
   - `AI_INSTANCE_PROFILE=souverain`
   - `MISTRAL_API_KEY` : clé de l'espace de travail Mistral **payant** (le plan gratuit « Experiment » peut servir à entraîner leurs modèles : à ne pas utiliser)
   - une route par tâche : variables `AI_ROUTE_TRI_SOUVERAIN=mistral:mistral-small-2603`, `AI_ROUTE_SUPERVISION_SOUVERAIN=…`, `AI_ROUTE_VEILLE_OSINT_SOUVERAIN=…`,
     `AI_ROUTE_TRADUCTION_OSINT_SOUVERAIN=…` (ou des lignes `profile = 'souverain'` dans la table `ai_routes`)
   - ne **pas** renseigner `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` : une clé absente rend l'interdiction vérifiable à l'œil.
3. **Contrôle** : `npm run ai:souverain` (aucun appel IA) doit afficher « Rien ne peut partir chez Anthropic ni OpenAI ».
4. **Évaluation** : `npm run ai:eval -- --task tri --route mistral:mistral-small-2603 --reference "…" --go 0.5` ; seuil de la consigne : zones ≥ 90 %,
   gravité à un cran près ≥ 90 %, écart trop haut / trop bas ≤ 15 points, JSON valide ≥ 99 %. Mistral Small 4 a été mesuré le 21/12/2026 (95 % à un cran près,
   95 % de zones, 22 trop hauts pour 22 trop bas) ; à refaire sur la route réellement configurée.
5. **Test de fumée** : `AI_SMOKE=1 MISTRAL_API_KEY=… npx tsx --test tests/ai-smoke.test.ts`.

## Ce que cette garantie ne couvre pas (à dire au partenaire)

- Elle porte sur **les fournisseurs d'IA**. L'hébergement du site (Vercel) et de la base (Supabase), les flux d'actualité et les services de cartographie
  sont d'autres sous-traitants : leur région et leur nationalité sont à documenter séparément.
- Mistral héberge l'inférence ; vérifier dans leur contrat (DPA) le lieu de traitement et la durée de conservation, et la région d'inférence choisie (un supplément de 10 % est indiqué pour une région dédiée).
- Les brèves, synthèses de zone et PSIT n'ont pas de version Mistral : il faudrait un flux et une recherche web côté Mistral (ou renoncer à la recherche web) avant de les proposer.
- La qualité sur les brèves et les PSIT n'a pas été évaluée automatiquement : relecture à l'aveugle à faire (`npm run ai:eval -- --task review …`).
