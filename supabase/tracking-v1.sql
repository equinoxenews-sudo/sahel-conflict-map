-- Tracking V1 : watchlist (avions, plus tard navires), zones à surveiller et alertes. Aucun appel IA.
-- Propriétaire (owner) : même convention que account_prefs ("_fondateur" pour le compte du fondateur, l'identifiant du compte sinon).
-- RLS activé SANS politique : seul le serveur du site (clé de service) lit et écrit, après vérification du compte.
-- À coller dans le SQL Editor de Supabase : PRÉPRODUCTION d'abord, puis production quand tu l'auras décidé.

create table if not exists tr_watch (
  id uuid primary key default gen_random_uuid(),
  owner text not null,
  kind text not null check (kind in ('aircraft', 'vessel')),
  -- Avion : code OACI de l'appareil (hex, 6 caractères). Navire : MMSI (9 chiffres).
  key text not null,
  label text not null,
  registration text,
  callsign text,
  type_code text,
  -- Dernier relevé : sert à détecter un déplacement, une apparition, une entrée dans une zone.
  last_state text check (last_state in ('seen', 'unseen')),
  last_lat double precision,
  last_lon double precision,
  last_alt integer,
  last_speed integer,
  last_heading integer,
  last_squawk text,
  last_seen_at timestamptz,
  last_checked_at timestamptz,
  last_zone_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (owner, kind, key)
);

create table if not exists tr_zone (
  id uuid primary key default gen_random_uuid(),
  owner text not null,
  name text not null,
  -- circle : { center: [lat, lon], radiusKm } ; rect : { south, west, north, east } ; place : cercle autour d'un aéroport ou d'un port.
  shape_kind text not null check (shape_kind in ('circle', 'rect', 'place')),
  shape jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists tr_event (
  id uuid primary key default gen_random_uuid(),
  owner text not null,
  watch_id uuid references tr_watch (id) on delete cascade,
  zone_id uuid references tr_zone (id) on delete set null,
  type text not null check (type in ('moved', 'enter', 'exit', 'appeared', 'lost', 'emergency')),
  message text not null,
  lat double precision,
  lon double precision,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists tr_watch_owner_idx on tr_watch (owner);
create index if not exists tr_zone_owner_idx on tr_zone (owner);
create index if not exists tr_event_owner_idx on tr_event (owner, created_at desc);

alter table tr_watch enable row level security;
alter table tr_zone enable row level security;
alter table tr_event enable row level security;
