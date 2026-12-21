-- Couche IA commune, phase 3 (21/12/2026) : routes par tâche et profil, profil d'IA des comptes, colonnes de suivi des appels.
-- Tout est AJOUTÉ (tables et colonnes nouvelles) ; aucune donnée existante n'est modifiée. Peut être exécuté plusieurs fois sans dommage.
-- À coller dans le SQL Editor de Supabase : D'ABORD sur la préproduction (equinoxe-staging), ensuite en production.
-- Sans ce script, tout continue comme avant : le code retombe sur les variables d'environnement et sur la route par défaut,
-- et le journal des appels s'enregistre sans les nouvelles colonnes.

-- 1. Routes : pour une tâche et un profil, la liste ordonnée des modèles à essayer (le premier, puis les replis).
create table if not exists ai_routes (
  id          bigint generated always as identity primary key,
  task        text not null,                         -- tri | breves | synthese-zone | psit | veille-osint | supervision | traduction-osint
  profile     text not null default 'standard' check (profile in ('standard', 'souverain')),
  chain       jsonb not null check (jsonb_typeof(chain) = 'array' and jsonb_array_length(chain) > 0),
                                                     -- ["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"]
  enabled     boolean not null default true,
  timeout_ms  integer check (timeout_ms is null or timeout_ms > 0),
  note        text,
  updated_at  timestamptz not null default now(),
  unique (task, profile)
);
alter table ai_routes enable row level security;
-- Volontairement aucune politique : seule la clé de service (serveur et GitHub Actions) y accède.

-- Exemples (à exécuter seulement quand la clé du fournisseur de repli existe dans Vercel et GitHub) :
--   insert into ai_routes (task, profile, chain, note) values
--     ('tri', 'standard', '["anthropic:claude-haiku-5-5", "mistral:mistral-small-2603"]', 'Mistral en repli du tri'),
--     ('tri', 'souverain', '["mistral:mistral-small-2603"]', 'Profil souverain : Mistral seul');
--   update ai_routes set enabled = false where task = 'tri';   -- couper la règle sans la supprimer

-- 2. Profil d'IA d'un compte (réglé par Nicolas, jamais par le client) : standard, ou souverain (Mistral seul, aucune donnée chez Anthropic ni OpenAI).
alter table accounts add column if not exists ai_profile text not null default 'standard' check (ai_profile in ('standard', 'souverain'));
-- Passer un client en souverain :  update accounts set ai_profile = 'souverain' where identifier = '...';

-- 3. Journal des appels : fournisseur, profil, routes essayées avant celle qui a répondu, fin de génération, jetons de cache.
alter table ai_usage add column if not exists provider text;
alter table ai_usage add column if not exists profile text;
alter table ai_usage add column if not exists fallback_from jsonb;
alter table ai_usage add column if not exists finish_reason text;
alter table ai_usage add column if not exists cache_read_tokens integer not null default 0;
alter table ai_usage add column if not exists cache_write_tokens integer not null default 0;

-- Contrôle du taux de repli sur 24 h (alerte au-dessus de 5 % : lib/ai/alerts.ts) :
--   select job, count(*) as appels, count(*) filter (where jsonb_array_length(coalesce(fallback_from, '[]'::jsonb)) > 0) as replis
--   from ai_usage where created_at > now() - interval '24 hours' group by job order by job;
