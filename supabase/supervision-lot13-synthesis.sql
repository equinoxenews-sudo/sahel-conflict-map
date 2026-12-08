-- Supervision V1, Lot 13 : synthèses rédigées conservées.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot1.sql.
-- Tout est AJOUTÉ. Peut être exécuté plusieurs fois sans dommage.

create table if not exists sv_syntheses (
  id              uuid primary key default gen_random_uuid(),
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  created_at      timestamptz not null default now(),
  model           text not null,
  cost_usd        numeric(12, 5) not null default 0,
  content         jsonb not null
);
create index if not exists sv_syntheses_supervision_idx on sv_syntheses (supervision_id, created_at desc);

-- Sécurité : comme le reste du modèle (RLS sans politique, droits retirés aux clés publiques).
alter table sv_syntheses enable row level security;
revoke all on sv_syntheses from anon, authenticated;
