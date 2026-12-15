-- Partage d'un dossier à un autre compte, par pseudo + IDcode, sans fichier (copie envoyée, acceptée par le destinataire).
-- Tout est AJOUTÉ : aucune table existante n'est modifiée. Peut être exécuté plusieurs fois sans dommage.
-- À coller dans le SQL Editor de Supabase. Suppose que add-sharing.sql (table account_codes) a déjà été exécuté.
--
-- Sécurité : RLS activé SANS aucune politique, donc la clé publique (anon) n'a accès à rien. Seul le serveur du site
-- (clé de service) lit et écrit ces tables. Le contenu d'un dossier envoyé (share_chunks) est SUPPRIMÉ dès que le destinataire
-- l'accepte ou le refuse, ou que l'expéditeur annule : la base ne garde que des envois en attente.

-- 1. Un envoi : de qui, pour qui, quel dossier, et où il en est (uploading : en cours d'envoi ; pending : attend la réponse).
create table if not exists shares (
  id           uuid primary key,
  from_id      text not null,
  from_name    text not null,
  to_id        text not null,
  to_name      text not null,
  dossier_name text not null,
  size_bytes   integer not null check (size_bytes > 0),
  total_chunks integer not null check (total_chunks between 1 and 20),
  status       text not null default 'uploading'
               check (status in ('uploading', 'pending', 'accepted', 'declined', 'cancelled', 'expired')),
  created_at   timestamptz not null default now(),
  answered_at  timestamptz
);
create index if not exists shares_to_idx on shares (to_id, status);
create index if not exists shares_from_idx on shares (from_id, created_at desc);
alter table shares enable row level security;

-- 2. Le contenu du dossier, découpé en morceaux d'au plus 3 millions de caractères (limite de taille d'une requête sur l'hébergeur).
create table if not exists share_chunks (
  share_id uuid not null references shares (id) on delete cascade,
  seq      integer not null check (seq >= 0),
  data     text not null,
  primary key (share_id, seq)
);
alter table share_chunks enable row level security;

-- 3. Essais ratés de pseudo + IDcode, par expéditeur et par heure (freine la recherche d'un IDcode au hasard).
create table if not exists share_limits (
  key        text primary key,
  count      integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table share_limits enable row level security;
