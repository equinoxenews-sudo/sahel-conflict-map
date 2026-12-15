-- Préférences d'un compte, retrouvées sur tous ses appareils :
--   « layout:<identifiant de la veille> » = disposition des panneaux de la Supervision,
--   « deleted-dossiers »                   = dossiers supprimés (pour qu'aucun autre appareil ne les remette en ligne).
-- RLS activé SANS politique : seul le serveur du site (clé de service) lit et écrit, après vérification du compte.
-- À coller dans le SQL Editor de Supabase (préproduction d'abord, puis production).

create table if not exists account_prefs (
  owner text not null,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (owner, key)
);

alter table account_prefs enable row level security;
