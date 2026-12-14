-- Supervision : TOUTES les tables et fonctions pour la base du site, dans l'ordre. Fabriqué à partir des scripts par lot.
-- Le lot 3 (échantillon de préproduction) n'y est PAS et ne doit JAMAIS être exécuté sur la base du site.
-- Uniquement des ajouts (préfixe sv_). Peut être exécuté plusieurs fois sans dommage.

-- =================================================================
-- supabase/supervision-lot1.sql
-- =================================================================
-- Supervision V1, Lot 1 : modèle métier et sécurité.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT. Ne pas exécuter sur la production.
-- Tout est AJOUTÉ (tables et fonctions préfixées « sv_ ») : aucune table existante n'est lue ni modifiée, y compris les anciennes
-- tables du prototype de Supervision (supervisions, supervision_*), qui restent à part. Peut être exécuté plusieurs fois sans dommage.
--
-- Sécurité : RLS activé SANS aucune politique sur toutes les tables, droits retirés à anon et authenticated, fonctions réservées à
-- la clé de service. L'isolation entre comptes est assurée par le serveur : chaque fonction prend le propriétaire en argument et
-- ne touche jamais aux lignes d'un autre propriétaire (tests A/B dans tests/integration).
--
-- Concurrence : chaque fonction qui décide d'un quota prend d'abord un verrou consultatif PAR COMPTE (pg_advisory_xact_lock) :
-- deux demandes simultanées du même compte sont donc traitées l'une après l'autre, sans qu'aucune ne voie un état périmé.

-- ============================================================================================================================
-- 1. Tables
-- ============================================================================================================================

-- Une Supervision (la définition de ce qu'on surveille ; la disposition du tableau de bord viendra au Lot 2 intégré).
create table if not exists sv_supervisions (
  id                        uuid primary key default gen_random_uuid(),
  owner_id                  text not null,
  name                      text not null check (char_length(name) between 3 and 80),
  state                     text not null default 'draft'
                            check (state in ('draft', 'initializing', 'active', 'paused', 'error', 'read_only_grace', 'pending_deletion', 'deleted')),
  -- Version de périmètre en vigueur, version de RÉFÉRENCE (dernière création ou refonte majeure : base des comparaisons
  -- cumulatives) et version en attente d'un crédit (refonte majeure non confirmée).
  current_scope_version_id  uuid,
  reference_scope_version_id uuid,
  pending_scope_version_id  uuid,
  created_at                timestamptz not null default now(),
  activated_at              timestamptz,
  paused_at                 timestamptz,
  state_changed_at          timestamptz not null default now()
);
create index if not exists sv_supervisions_owner_idx on sv_supervisions (owner_id, state);

-- Versions de périmètre : IMMUABLES une fois créées (une analyse ou une collecte se rattache toujours à la version qui l'a produite).
create table if not exists sv_scope_versions (
  id              uuid primary key default gen_random_uuid(),
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  version_no      integer not null,
  scope           jsonb not null,
  estimate        jsonb not null default '{}'::jsonb,
  is_major        boolean not null default false,
  major_reasons   text[] not null default '{}',
  origin          text not null check (origin in ('creation', 'minor_change', 'major_change', 'duplicate')),
  -- Date d'entrée en vigueur ; vide tant que la version n'est pas activée (brouillon ou refonte en attente).
  effective_at    timestamptz,
  created_at      timestamptz not null default now(),
  unique (supervision_id, version_no)
);

create or replace function sv_scope_versions_immutable() returns trigger language plpgsql as $$
begin
  if new.scope is distinct from old.scope
     or new.estimate is distinct from old.estimate
     or new.is_major is distinct from old.is_major
     or new.major_reasons is distinct from old.major_reasons
     or new.origin is distinct from old.origin
     or new.version_no is distinct from old.version_no
     or new.supervision_id is distinct from old.supervision_id then
    raise exception 'sv_scope_versions : une version de périmètre est immuable';
  end if;
  if old.effective_at is not null and new.effective_at is distinct from old.effective_at then
    raise exception 'sv_scope_versions : la date d''entrée en vigueur ne change plus une fois posée';
  end if;
  return new;
end $$;
drop trigger if exists sv_scope_versions_immutable_trg on sv_scope_versions;
create trigger sv_scope_versions_immutable_trg before update on sv_scope_versions for each row execute function sv_scope_versions_immutable();

-- Journal des opérations : idempotence (une clé = une opération, même après un double clic ou une relance) et décompte des crédits.
create table if not exists sv_operation_ledger (
  id               uuid primary key default gen_random_uuid(),
  owner_id         text not null,
  supervision_id   uuid references sv_supervisions (id) on delete set null,
  op_type          text not null check (op_type in ('activate_new', 'major_change', 'minor_change', 'pause', 'resume')),
  idempotency_key  text not null,
  -- pending : crédit réservé, en attente de confirmation ; committed : validé ; cancelled : annulé ou expiré (crédit rendu).
  status           text not null check (status in ('pending', 'committed', 'cancelled')),
  consumes_credit  boolean not null default false,
  scope_version_id uuid,
  details          jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  committed_at     timestamptz,
  cancelled_at     timestamptz,
  unique (owner_id, idempotency_key)
);
create index if not exists sv_operation_ledger_credit_idx on sv_operation_ledger (owner_id, consumes_credit, created_at);

-- Droits d'abonnement (décision D1 : posés à la main pendant le développement et la bêta ; pas de paiement pour l'instant).
create table if not exists sv_entitlements (
  id                uuid primary key default gen_random_uuid(),
  owner_id          text not null,
  plan              text not null check (plan in ('owner', 'plus', 'intelligence', 'pro', 'enterprise')),
  -- Surcharges facultatives des limites de l'offre (null : valeur de l'offre) ; credit_unlimited : aucun plafond de créations.
  active_limit      integer check (active_limit is null or active_limit >= 0),
  paused_limit      integer check (paused_limit is null or paused_limit >= 0),
  credit_limit      integer check (credit_limit is null or credit_limit >= 0),
  credit_unlimited  boolean not null default false,
  effective_at      timestamptz not null default now(),
  expires_at        timestamptz,
  source            text not null default 'manual',
  note              text,
  created_at        timestamptz not null default now()
);
create index if not exists sv_entitlements_owner_idx on sv_entitlements (owner_id, effective_at desc);

-- Périodes de grâce (résiliation, rétrogradation) : structure prête, logique complète au Lot 6.
create table if not exists sv_grace_periods (
  id                          uuid primary key default gen_random_uuid(),
  owner_id                    text not null,
  reason                      text not null check (reason in ('cancellation', 'downgrade')),
  starts_at                   timestamptz not null,
  expires_at                  timestamptz not null,
  protected_supervision_ids   uuid[] not null default '{}',
  notices                     jsonb not null default '[]'::jsonb,
  created_at                  timestamptz not null default now()
);
create index if not exists sv_grace_periods_owner_idx on sv_grace_periods (owner_id, expires_at);

-- Registre du coût IA par abonnement : réservation AVANT l'appel, règlement après (voir sv_reserve_ai_budget).
create table if not exists sv_ai_ledger (
  id              uuid primary key default gen_random_uuid(),
  owner_id        text not null,
  supervision_id  uuid,
  operation_id    text not null,
  job             text not null,
  model           text not null,
  status          text not null check (status in ('reserved', 'settled', 'released')),
  reserved_usd    numeric(12, 5) not null check (reserved_usd >= 0),
  actual_usd      numeric(12, 5) check (actual_usd is null or actual_usd >= 0),
  input_tokens    integer,
  output_tokens   integer,
  ok              boolean,
  created_at      timestamptz not null default now(),
  settled_at      timestamptz,
  unique (owner_id, operation_id)
);
create index if not exists sv_ai_ledger_owner_idx on sv_ai_ledger (owner_id, created_at);

-- Journal d'audit (qui a fait quoi, avec quel résultat).
create table if not exists sv_audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text not null,
  owner_id   text,
  action     text not null,
  object     text,
  result     text not null,
  details    jsonb not null default '{}'::jsonb
);
create index if not exists sv_audit_log_owner_idx on sv_audit_log (owner_id, at desc);

-- ============================================================================================================================
-- 2. Fonctions (toutes réservées à la clé de service)
-- ============================================================================================================================

-- Verrou consultatif par compte, tenu jusqu'à la fin de la transaction.
create or replace function sv_lock_owner(p_owner text) returns void language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('sv:' || p_owner, 0));
end $$;

-- Annule une ligne du journal encore en attente et remet la Supervision dans son état d'avant (le crédit est rendu : une ligne
-- annulée ne compte plus).
create or replace function sv_cancel_ledger_row(p_id uuid, p_now timestamptz, p_reason text) returns void language plpgsql as $$
declare l sv_operation_ledger%rowtype;
begin
  select * into l from sv_operation_ledger where id = p_id for update;
  if not found or l.status <> 'pending' then return; end if;
  update sv_operation_ledger set status = 'cancelled', cancelled_at = p_now, details = details || jsonb_build_object('cancel_reason', p_reason) where id = p_id;
  if l.op_type = 'activate_new' then
    update sv_supervisions set state = 'draft', state_changed_at = p_now where id = l.supervision_id and state = 'initializing';
  elsif l.op_type = 'major_change' then
    update sv_supervisions set pending_scope_version_id = null where id = l.supervision_id and pending_scope_version_id = l.scope_version_id;
  end if;
end $$;

-- Une opération jamais confirmée (plantage pendant l'initialisation) libère son crédit au bout de p_ttl_minutes.
create or replace function sv_expire_pending(p_owner text, p_now timestamptz, p_ttl_minutes integer) returns void language plpgsql as $$
declare r record;
begin
  for r in select id from sv_operation_ledger
           where owner_id = p_owner and status = 'pending' and created_at < p_now - make_interval(mins => p_ttl_minutes)
  loop
    perform sv_cancel_ledger_row(r.id, p_now, 'expired');
  end loop;
end $$;

-- Crédit : combien d'opérations comptent dans la fenêtre glissante, et quand le prochain crédit se libère.
create or replace function sv_credit_status(p_owner text, p_credit_limit integer, p_window_days integer, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare v_used integer; v_next timestamptz;
begin
  select count(*) into v_used from sv_operation_ledger
   where owner_id = p_owner and consumes_credit and status in ('pending', 'committed')
     and coalesce(committed_at, created_at) > p_now - make_interval(days => p_window_days);
  if p_credit_limit is not null and v_used >= p_credit_limit then
    select coalesce(committed_at, created_at) + make_interval(days => p_window_days) into v_next from sv_operation_ledger
     where owner_id = p_owner and consumes_credit and status in ('pending', 'committed')
       and coalesce(committed_at, created_at) > p_now - make_interval(days => p_window_days)
     order by coalesce(committed_at, created_at) asc offset (v_used - p_credit_limit) limit 1;
  end if;
  return jsonb_build_object('used', v_used, 'limit', p_credit_limit, 'available', p_credit_limit is null or v_used < p_credit_limit, 'next_eligible_at', v_next);
end $$;

-- Brouillon : aucun crédit consommé, mais le nombre de brouillons est borné.
create or replace function sv_create_draft(p_owner text, p_name text, p_scope jsonb, p_estimate jsonb, p_max_drafts integer)
returns jsonb language plpgsql as $$
declare v_id uuid; v_ver uuid; v_drafts integer;
begin
  perform sv_lock_owner(p_owner);
  select count(*) into v_drafts from sv_supervisions where owner_id = p_owner and state = 'draft';
  if v_drafts >= p_max_drafts then
    return jsonb_build_object('ok', false, 'code', 'draft_limit_reached', 'limit', p_max_drafts);
  end if;
  insert into sv_supervisions (owner_id, name) values (p_owner, p_name) returning id into v_id;
  insert into sv_scope_versions (supervision_id, version_no, scope, estimate, origin)
    values (v_id, 1, p_scope, coalesce(p_estimate, '{}'::jsonb), 'creation') returning id into v_ver;
  update sv_supervisions set current_scope_version_id = v_ver where id = v_id;
  return jsonb_build_object('ok', true, 'supervision_id', v_id, 'scope_version_id', v_ver);
end $$;

-- Première activation : réserve un crédit (statut « pending ») et passe la Supervision en « initializing ».
-- Le crédit n'est définitivement consommé qu'à sv_confirm_operation ; un échec technique l'annule (sv_cancel_operation).
-- Idempotente : rejouer la même clé (double clic, relance) renvoie le même résultat sans rien consommer de plus.
create or replace function sv_activate(
  p_owner text, p_supervision_id uuid, p_key text,
  p_active_limit integer, p_credit_limit integer, p_window_days integer, p_ttl_minutes integer,
  p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare s sv_supervisions%rowtype; l sv_operation_ledger%rowtype; v_active integer; v_credit jsonb; v_id uuid;
begin
  perform sv_lock_owner(p_owner);
  perform sv_expire_pending(p_owner, p_now, p_ttl_minutes);

  select * into l from sv_operation_ledger where owner_id = p_owner and idempotency_key = p_key;
  if found then
    if l.supervision_id is distinct from p_supervision_id then
      return jsonb_build_object('ok', false, 'code', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'replay', true, 'operation_id', l.id, 'status', l.status);
  end if;

  select * into s from sv_supervisions where id = p_supervision_id and owner_id = p_owner for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if s.state not in ('draft', 'error') then return jsonb_build_object('ok', false, 'code', 'invalid_state', 'state', s.state); end if;

  select count(*) into v_active from sv_supervisions where owner_id = p_owner and state in ('active', 'initializing');
  if v_active >= p_active_limit then
    return jsonb_build_object('ok', false, 'code', 'active_limit_reached', 'limit', p_active_limit);
  end if;

  v_credit := sv_credit_status(p_owner, p_credit_limit, p_window_days, p_now);
  if not (v_credit ->> 'available')::boolean then
    return jsonb_build_object('ok', false, 'code', 'credit_exhausted') || v_credit;
  end if;

  insert into sv_operation_ledger (owner_id, supervision_id, op_type, idempotency_key, status, consumes_credit, scope_version_id, created_at)
    values (p_owner, p_supervision_id, 'activate_new', p_key, 'pending', true, s.current_scope_version_id, p_now) returning id into v_id;
  update sv_supervisions set state = 'initializing', state_changed_at = p_now where id = p_supervision_id;
  return jsonb_build_object('ok', true, 'replay', false, 'operation_id', v_id, 'status', 'pending');
end $$;

-- Confirme une opération en attente (initialisation réussie) : le crédit est consommé, la Supervision devient active ou la refonte
-- majeure entre en vigueur. Idempotente.
create or replace function sv_confirm_operation(p_owner text, p_key text, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare l sv_operation_ledger%rowtype;
begin
  perform sv_lock_owner(p_owner);
  select * into l from sv_operation_ledger where owner_id = p_owner and idempotency_key = p_key for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if l.status = 'committed' then return jsonb_build_object('ok', true, 'replay', true, 'status', 'committed'); end if;
  if l.status = 'cancelled' then return jsonb_build_object('ok', false, 'code', 'cancelled'); end if;

  update sv_operation_ledger set status = 'committed', committed_at = p_now where id = l.id;
  if l.op_type = 'activate_new' then
    update sv_supervisions set state = 'active', activated_at = coalesce(activated_at, p_now), state_changed_at = p_now,
           reference_scope_version_id = current_scope_version_id
     where id = l.supervision_id;
    update sv_scope_versions set effective_at = p_now where id = l.scope_version_id and effective_at is null;
  elsif l.op_type = 'major_change' then
    update sv_scope_versions set effective_at = p_now where id = l.scope_version_id and effective_at is null;
    update sv_supervisions set current_scope_version_id = l.scope_version_id, reference_scope_version_id = l.scope_version_id,
           pending_scope_version_id = null where id = l.supervision_id;
  end if;
  return jsonb_build_object('ok', true, 'replay', false, 'status', 'committed');
end $$;

-- Annule une opération en attente (échec technique d'activation) : le crédit est rendu et la Supervision revient en brouillon.
create or replace function sv_cancel_operation(p_owner text, p_key text, p_reason text, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare l sv_operation_ledger%rowtype;
begin
  perform sv_lock_owner(p_owner);
  select * into l from sv_operation_ledger where owner_id = p_owner and idempotency_key = p_key for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if l.status = 'cancelled' then return jsonb_build_object('ok', true, 'replay', true, 'status', 'cancelled'); end if;
  if l.status = 'committed' then return jsonb_build_object('ok', false, 'code', 'already_committed'); end if;
  perform sv_cancel_ledger_row(l.id, p_now, coalesce(p_reason, 'cancelled'));
  return jsonb_build_object('ok', true, 'replay', false, 'status', 'cancelled');
end $$;

-- Pause : arrêt de tout traitement, libère un emplacement actif, consomme un emplacement « en pause » (borné). Aucun crédit.
create or replace function sv_pause(p_owner text, p_supervision_id uuid, p_key text, p_paused_limit integer, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare s sv_supervisions%rowtype; l sv_operation_ledger%rowtype; v_paused integer;
begin
  perform sv_lock_owner(p_owner);
  select * into l from sv_operation_ledger where owner_id = p_owner and idempotency_key = p_key;
  if found then
    if l.supervision_id is distinct from p_supervision_id then return jsonb_build_object('ok', false, 'code', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', true, 'replay', true, 'status', l.status);
  end if;
  select * into s from sv_supervisions where id = p_supervision_id and owner_id = p_owner for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if s.state <> 'active' then return jsonb_build_object('ok', false, 'code', 'invalid_state', 'state', s.state); end if;
  select count(*) into v_paused from sv_supervisions where owner_id = p_owner and state = 'paused';
  if v_paused >= p_paused_limit then return jsonb_build_object('ok', false, 'code', 'paused_limit_reached', 'limit', p_paused_limit); end if;
  update sv_supervisions set state = 'paused', paused_at = p_now, state_changed_at = p_now where id = p_supervision_id;
  insert into sv_operation_ledger (owner_id, supervision_id, op_type, idempotency_key, status, consumes_credit, created_at, committed_at)
    values (p_owner, p_supervision_id, 'pause', p_key, 'committed', false, p_now, p_now);
  return jsonb_build_object('ok', true, 'replay', false, 'status', 'committed');
end $$;

-- Réactivation d'une Supervision en pause, inchangée : aucun crédit, mais un emplacement actif doit être libre.
create or replace function sv_resume(p_owner text, p_supervision_id uuid, p_key text, p_active_limit integer, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare s sv_supervisions%rowtype; l sv_operation_ledger%rowtype; v_active integer;
begin
  perform sv_lock_owner(p_owner);
  select * into l from sv_operation_ledger where owner_id = p_owner and idempotency_key = p_key;
  if found then
    if l.supervision_id is distinct from p_supervision_id then return jsonb_build_object('ok', false, 'code', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', true, 'replay', true, 'status', l.status);
  end if;
  select * into s from sv_supervisions where id = p_supervision_id and owner_id = p_owner for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if s.state <> 'paused' then return jsonb_build_object('ok', false, 'code', 'invalid_state', 'state', s.state); end if;
  select count(*) into v_active from sv_supervisions where owner_id = p_owner and state in ('active', 'initializing');
  if v_active >= p_active_limit then return jsonb_build_object('ok', false, 'code', 'active_limit_reached', 'limit', p_active_limit); end if;
  update sv_supervisions set state = 'active', paused_at = null, state_changed_at = p_now where id = p_supervision_id;
  insert into sv_operation_ledger (owner_id, supervision_id, op_type, idempotency_key, status, consumes_credit, created_at, committed_at)
    values (p_owner, p_supervision_id, 'resume', p_key, 'committed', false, p_now, p_now);
  return jsonb_build_object('ok', true, 'replay', false, 'status', 'committed');
end $$;

-- Changement de périmètre. La classification (mineur / majeur) est faite par le serveur (lib/supervision/core/majorChange.ts) :
-- mineur = nouvelle version immédiate, sans crédit ; majeur = crédit réservé (« pending »), version en attente jusqu'à confirmation.
create or replace function sv_apply_scope_change(
  p_owner text, p_supervision_id uuid, p_key text,
  p_scope jsonb, p_estimate jsonb, p_is_major boolean, p_reasons text[],
  p_credit_limit integer, p_window_days integer, p_ttl_minutes integer,
  p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare s sv_supervisions%rowtype; l sv_operation_ledger%rowtype; v_credit jsonb; v_no integer; v_ver uuid; v_op uuid; v_major boolean;
begin
  perform sv_lock_owner(p_owner);
  perform sv_expire_pending(p_owner, p_now, p_ttl_minutes);

  select * into l from sv_operation_ledger where owner_id = p_owner and idempotency_key = p_key;
  if found then
    if l.supervision_id is distinct from p_supervision_id then return jsonb_build_object('ok', false, 'code', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', true, 'replay', true, 'operation_id', l.id, 'status', l.status, 'scope_version_id', l.scope_version_id);
  end if;

  select * into s from sv_supervisions where id = p_supervision_id and owner_id = p_owner for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if s.state not in ('draft', 'error', 'active', 'paused') then return jsonb_build_object('ok', false, 'code', 'invalid_state', 'state', s.state); end if;
  if s.pending_scope_version_id is not null then return jsonb_build_object('ok', false, 'code', 'change_pending'); end if;

  -- Un brouillon ou une Supervision en erreur n'a pas encore de périmètre « de référence » : toute modification est libre.
  v_major := coalesce(p_is_major, false) and s.state in ('active', 'paused');

  if v_major then
    v_credit := sv_credit_status(p_owner, p_credit_limit, p_window_days, p_now);
    if not (v_credit ->> 'available')::boolean then
      return jsonb_build_object('ok', false, 'code', 'credit_exhausted') || v_credit;
    end if;
  end if;

  select coalesce(max(version_no), 0) + 1 into v_no from sv_scope_versions where supervision_id = p_supervision_id;
  insert into sv_scope_versions (supervision_id, version_no, scope, estimate, is_major, major_reasons, origin, effective_at)
    values (p_supervision_id, v_no, p_scope, coalesce(p_estimate, '{}'::jsonb), v_major, coalesce(p_reasons, '{}'),
            case when v_major then 'major_change' else 'minor_change' end,
            case when v_major then null else p_now end)
    returning id into v_ver;

  if v_major then
    insert into sv_operation_ledger (owner_id, supervision_id, op_type, idempotency_key, status, consumes_credit, scope_version_id, created_at)
      values (p_owner, p_supervision_id, 'major_change', p_key, 'pending', true, v_ver, p_now) returning id into v_op;
    update sv_supervisions set pending_scope_version_id = v_ver where id = p_supervision_id;
    return jsonb_build_object('ok', true, 'replay', false, 'major', true, 'operation_id', v_op, 'status', 'pending', 'scope_version_id', v_ver);
  end if;

  insert into sv_operation_ledger (owner_id, supervision_id, op_type, idempotency_key, status, consumes_credit, scope_version_id, created_at, committed_at)
    values (p_owner, p_supervision_id, 'minor_change', p_key, 'committed', false, v_ver, p_now, p_now) returning id into v_op;
  update sv_supervisions set current_scope_version_id = v_ver where id = p_supervision_id;
  return jsonb_build_object('ok', true, 'replay', false, 'major', false, 'operation_id', v_op, 'status', 'committed', 'scope_version_id', v_ver);
end $$;

-- Dépense IA du mois : règlements + réservations encore valides (une réservation jamais réglée expire au bout de p_stale_minutes).
create or replace function sv_ai_spent(p_owner text, p_month_start timestamptz, p_stale_minutes integer, p_now timestamptz default now())
returns numeric language sql stable as $$
  select coalesce(sum(case
           when status = 'settled' then actual_usd
           when status = 'reserved' and created_at > p_now - make_interval(mins => p_stale_minutes) then reserved_usd
           else 0 end), 0)
    from sv_ai_ledger where owner_id = p_owner and created_at >= p_month_start;
$$;

-- Réservation de budget IA, ATOMIQUE : verrou par compte, vérification du plafond et écriture de la réservation dans la même
-- transaction. Deux traitements simultanés ne peuvent donc pas dépasser ensemble le plafond (défaut de l'ancien mécanisme).
-- Réserve de service : une tâche non essentielle n'a droit qu'au plafond moins la réserve. Idempotente par p_op.
create or replace function sv_reserve_ai_budget(
  p_owner text, p_op text, p_supervision uuid, p_job text, p_model text,
  p_estimate numeric, p_cap numeric, p_service_reserve numeric, p_essential boolean,
  p_month_start timestamptz, p_stale_minutes integer default 120, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare r sv_ai_ledger%rowtype; v_spent numeric; v_cap numeric; v_id uuid;
begin
  perform sv_lock_owner(p_owner);
  select * into r from sv_ai_ledger where owner_id = p_owner and operation_id = p_op;
  if found then return jsonb_build_object('ok', true, 'replay', true, 'ledger_id', r.id, 'status', r.status); end if;

  v_spent := sv_ai_spent(p_owner, p_month_start, p_stale_minutes, p_now);
  if p_cap is not null then
    v_cap := case when p_essential then p_cap else greatest(0, p_cap - coalesce(p_service_reserve, 0)) end;
    if v_spent + p_estimate > v_cap + 0.000000001 then
      return jsonb_build_object('ok', false, 'code', 'budget_exceeded', 'spent', v_spent, 'effective_cap', v_cap, 'remaining', greatest(0, v_cap - v_spent));
    end if;
  end if;

  insert into sv_ai_ledger (owner_id, supervision_id, operation_id, job, model, status, reserved_usd, created_at)
    values (p_owner, p_supervision, p_op, p_job, p_model, 'reserved', p_estimate, p_now) returning id into v_id;
  return jsonb_build_object('ok', true, 'replay', false, 'ledger_id', v_id, 'status', 'reserved', 'spent', v_spent + p_estimate);
end $$;

-- Règle le coût réel d'un appel (remplace la réservation). Ne lève jamais d'erreur métier : le journal ne doit pas bloquer le travail.
create or replace function sv_settle_ai_budget(p_owner text, p_op text, p_actual numeric, p_input integer, p_output integer, p_ok boolean, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare r sv_ai_ledger%rowtype;
begin
  perform sv_lock_owner(p_owner);
  select * into r from sv_ai_ledger where owner_id = p_owner and operation_id = p_op for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if r.status = 'settled' then return jsonb_build_object('ok', true, 'replay', true, 'status', 'settled'); end if;
  if r.status = 'released' then return jsonb_build_object('ok', false, 'code', 'released'); end if;
  update sv_ai_ledger set status = 'settled', actual_usd = p_actual, input_tokens = p_input, output_tokens = p_output, ok = p_ok, settled_at = p_now where id = r.id;
  return jsonb_build_object('ok', true, 'replay', false, 'status', 'settled');
end $$;

-- Libère une réservation (appel annulé avant d'avoir coûté quoi que ce soit).
create or replace function sv_release_ai_budget(p_owner text, p_op text, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare r sv_ai_ledger%rowtype;
begin
  perform sv_lock_owner(p_owner);
  select * into r from sv_ai_ledger where owner_id = p_owner and operation_id = p_op for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if r.status = 'released' then return jsonb_build_object('ok', true, 'replay', true, 'status', 'released'); end if;
  if r.status = 'settled' then return jsonb_build_object('ok', false, 'code', 'already_settled'); end if;
  update sv_ai_ledger set status = 'released', settled_at = p_now where id = r.id;
  return jsonb_build_object('ok', true, 'replay', false, 'status', 'released');
end $$;

-- ============================================================================================================================
-- 3. Sécurité : RLS sans politique, aucun droit pour les clés publiques, fonctions réservées à la clé de service
-- ============================================================================================================================

alter table sv_supervisions enable row level security;
alter table sv_scope_versions enable row level security;
alter table sv_operation_ledger enable row level security;
alter table sv_entitlements enable row level security;
alter table sv_grace_periods enable row level security;
alter table sv_ai_ledger enable row level security;
alter table sv_audit_log enable row level security;

revoke all on sv_supervisions, sv_scope_versions, sv_operation_ledger, sv_entitlements, sv_grace_periods, sv_ai_ledger, sv_audit_log from anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =================================================================
-- supabase/supervision-lot2-dashboards.sql
-- =================================================================
-- Supervision V1, Lot 2 intégré : tableau de bord enregistré côté serveur, avec contrôle de révision.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supabase/supervision-lot1.sql.
-- Tout est AJOUTÉ (préfixe « sv_ »). Peut être exécuté plusieurs fois sans dommage.

-- Le tableau de bord d'une Supervision : modules, dispositions (ordinateur, tablette, téléphone) et filtres globaux, tels que les
-- produit l'éditeur (lib/supervision/dashboard/state.ts). Une seule ligne par Supervision, avec un numéro de RÉVISION.
create table if not exists sv_dashboards (
  supervision_id  uuid primary key references sv_supervisions (id) on delete cascade,
  owner_id        text not null,
  revision        integer not null default 0 check (revision >= 0),
  state           jsonb not null default '{}'::jsonb,
  saved_at        timestamptz not null default now()
);

-- Dernières révisions conservées : « restauration du dernier état fiable en cas de conflit ou de panne ».
create table if not exists sv_dashboard_revisions (
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  revision        integer not null,
  state           jsonb not null,
  saved_at        timestamptz not null default now(),
  primary key (supervision_id, revision)
);

-- Enregistrement avec CONTRÔLE DE RÉVISION (verrouillage optimiste) : on n'écrit que si la révision que le client avait lue est
-- toujours la révision courante. Sinon (autre onglet, autre appareil), rien n'est écrasé : la fonction renvoie « revision_conflict »
-- avec la version du serveur, et c'est à l'utilisateur de choisir.
create or replace function sv_save_dashboard(
  p_owner text, p_supervision_id uuid, p_expected_revision integer, p_state jsonb,
  p_keep integer default 20, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare s sv_supervisions%rowtype; d sv_dashboards%rowtype; v_current integer; v_next integer; v_has boolean;
begin
  perform sv_lock_owner(p_owner);
  select * into s from sv_supervisions where id = p_supervision_id and owner_id = p_owner for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  -- Lecture seule : grâce, suppression en cours, supprimée. (Brouillon, active, en pause, en erreur : le tableau reste modifiable.)
  if s.state in ('read_only_grace', 'pending_deletion', 'deleted') then
    return jsonb_build_object('ok', false, 'code', 'read_only', 'state', s.state);
  end if;

  select * into d from sv_dashboards where supervision_id = p_supervision_id for update;
  v_has := found;
  v_current := coalesce(d.revision, 0);
  if p_expected_revision is distinct from v_current then
    return jsonb_build_object('ok', false, 'code', 'revision_conflict', 'current_revision', v_current,
                              'current_state', case when v_has then d.state else null end, 'saved_at', d.saved_at);
  end if;

  v_next := v_current + 1;
  insert into sv_dashboards (supervision_id, owner_id, revision, state, saved_at)
    values (p_supervision_id, p_owner, v_next, p_state, p_now)
    on conflict (supervision_id) do update set revision = excluded.revision, state = excluded.state, saved_at = excluded.saved_at;
  insert into sv_dashboard_revisions (supervision_id, revision, state, saved_at) values (p_supervision_id, v_next, p_state, p_now);
  delete from sv_dashboard_revisions where supervision_id = p_supervision_id and revision <= v_next - p_keep;
  return jsonb_build_object('ok', true, 'revision', v_next, 'saved_at', p_now);
end $$;

-- Sécurité : comme le reste du modèle (RLS sans politique, droits retirés aux clés publiques, fonctions réservées à la clé de service).
alter table sv_dashboards enable row level security;
alter table sv_dashboard_revisions enable row level security;
revoke all on sv_dashboards, sv_dashboard_revisions from anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =================================================================
-- supabase/supervision-lot4-collection.sql
-- =================================================================
-- Supervision V1, Lot 4 (collecte sans IA) : publications collectées, rattachement aux Supervisions, journal des collectes.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot1.sql.
-- Tout est AJOUTÉ (préfixe « sv_ »). Peut être exécuté plusieurs fois sans dommage.

-- Publications collectées (articles de presse repérés par une recherche ou un flux). Contenu PUBLIC et PARTAGÉ : une même publication
-- n'est rangée qu'une fois (adresse canonique unique) quel que soit le nombre de Supervisions qu'elle intéresse.
create table if not exists sv_items (
  id             uuid primary key default gen_random_uuid(),
  url_canonical  text not null unique,
  url            text not null,
  title          text not null,
  excerpt        text,
  source_kind    text not null check (source_kind in ('gnews', 'rss')),
  source_name    text,
  published_at   timestamptz,
  first_seen_at  timestamptz not null default now()
);
create index if not exists sv_items_published_idx on sv_items (published_at desc);

-- Rattachement d'une publication à UNE Supervision, avec la raison écrite (la correspondance est déterministe : aucun appel IA).
create table if not exists sv_matches (
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  item_id         uuid not null references sv_items (id) on delete cascade,
  score           smallint not null,
  reason          text not null,
  terms           text[] not null default '{}',
  theme           text not null,
  matched_at      timestamptz not null default now(),
  primary key (supervision_id, item_id)
);
create index if not exists sv_matches_supervision_idx on sv_matches (supervision_id, matched_at desc);

-- Journal des collectes : qui a lancé quoi, quand, avec quel résultat. Une ligne par passage.
create table if not exists sv_collection_runs (
  id              uuid primary key default gen_random_uuid(),
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  trigger         text not null check (trigger in ('manual', 'scheduled')),
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  status          text not null check (status in ('running', 'ok', 'partial', 'failed')),
  stats           jsonb not null default '{}'::jsonb,
  queries         text[] not null default '{}',
  error           text
);
create index if not exists sv_collection_runs_idx on sv_collection_runs (supervision_id, started_at desc);

-- Ouverture d'un passage, ATOMIQUE : sous verrou propre à la Supervision, on vérifie qu'elle appartient au compte, qu'elle n'est pas en
-- lecture seule, qu'aucun passage n'est déjà en cours (moins de 10 minutes) et que le dernier passage réussi n'est pas trop récent.
-- Deux clics simultanés ne lancent donc jamais deux collectes.
create or replace function sv_begin_collection(
  p_owner text, p_supervision_id uuid, p_trigger text, p_min_interval_minutes integer default 15, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_state   text;
  v_running uuid;
  v_last    timestamptz;
  v_id      uuid;
  v_next    timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('sv_collect:' || p_supervision_id::text));

  select state into v_state from sv_supervisions where id = p_supervision_id and owner_id = p_owner;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_state in ('read_only_grace', 'pending_deletion', 'deleted') then return jsonb_build_object('ok', false, 'code', 'read_only'); end if;

  select id into v_running from sv_collection_runs
    where supervision_id = p_supervision_id and status = 'running' and started_at > p_now - interval '10 minutes' limit 1;
  if found then return jsonb_build_object('ok', false, 'code', 'already_running', 'run_id', v_running); end if;

  select max(started_at) into v_last from sv_collection_runs where supervision_id = p_supervision_id and status in ('ok', 'partial');
  if v_last is not null then
    v_next := v_last + make_interval(mins => p_min_interval_minutes);
    if v_next > p_now then
      return jsonb_build_object('ok', false, 'code', 'too_soon', 'retry_after_seconds', ceil(extract(epoch from (v_next - p_now)))::integer);
    end if;
  end if;

  insert into sv_collection_runs (supervision_id, trigger, started_at, status) values (p_supervision_id, p_trigger, p_now, 'running') returning id into v_id;
  return jsonb_build_object('ok', true, 'run_id', v_id);
end $$;

-- Sécurité : comme le reste du modèle (RLS sans politique, droits retirés aux clés publiques, fonctions réservées à la clé de service).
alter table sv_items enable row level security;
alter table sv_matches enable row level security;
alter table sv_collection_runs enable row level security;
revoke all on sv_items, sv_matches, sv_collection_runs from anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =================================================================
-- supabase/supervision-lot4b-gazetteer.sql
-- =================================================================
-- Supervision V1, Lot 4b (localisation sans IA) : dictionnaire de lieux et position des publications collectées.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot4-collection.sql.
-- Tout est AJOUTÉ (préfixe « sv_ »). Peut être exécuté plusieurs fois sans dommage.
--
-- Données géographiques © GeoNames (https://www.geonames.org), licence Creative Commons Attribution 4.0 : la mention est OBLIGATOIRE
-- partout où une position issue de ce dictionnaire est affichée (elle l'est dans le panneau « sources et preuves » et sous la carte).

-- Noms de lieux, une ligne par variante de nom (nom principal ou nom alternatif). On ne garde que des LOCALITÉS (classe P) et des
-- régions administratives (ADM1 à ADM3) : les puits, cours d'eau, collines, etc. de GeoNames donneraient de fausses positions.
create table if not exists sv_place_names (
  geoname_id    bigint not null,
  name_key      text not null,            -- nom sans accents, en minuscules, mots séparés par une espace
  name          text not null,            -- nom d'affichage
  country       text not null,            -- code ISO 3166-1 alpha-2
  latitude      double precision not null,
  longitude     double precision not null,
  feature_code  text not null,            -- PPL, PPLA, ADM1, ADM2…
  population    integer not null default 0,
  is_main       boolean not null default false,
  primary key (geoname_id, name_key)
);
create index if not exists sv_place_names_lookup_idx on sv_place_names (country, name_key);

-- Position d'une publication rattachée, DÉDUITE DU TEXTE (jamais inventée) : aucun lieu reconnu ou lieu ambigu = pas de position.
alter table sv_matches add column if not exists place_name    text;
alter table sv_matches add column if not exists latitude      double precision;
alter table sv_matches add column if not exists longitude     double precision;
alter table sv_matches add column if not exists geo_precision text check (geo_precision in ('ville', 'zone'));
alter table sv_matches add column if not exists geo_source    text;

-- Sécurité : comme le reste du modèle (RLS sans politique, droits retirés aux clés publiques).
alter table sv_place_names enable row level security;
revoke all on sv_place_names from anon, authenticated;

-- =================================================================
-- supabase/supervision-lot5-reevaluation.sql
-- =================================================================
-- Supervision V1, Lot 5b : ré-évaluation des publications déjà rattachées (périmètre modifié ou règle corrigée).
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot4-collection.sql.
-- Tout est AJOUTÉ. Peut être exécuté plusieurs fois sans dommage.
--
-- Une publication qui ne correspond plus au périmètre est MASQUÉE (hidden_at renseigné, avec la raison écrite), jamais supprimée :
-- si la règle est assouplie plus tard, elle est rétablie à la collecte suivante. Les tableaux ne lisent que les rattachements visibles.

alter table sv_matches add column if not exists hidden_at     timestamptz;
alter table sv_matches add column if not exists hidden_reason text;

-- Les lectures du tableau ne portent que sur les rattachements visibles.
create index if not exists sv_matches_visible_idx on sv_matches (supervision_id) where hidden_at is null;

-- =================================================================
-- supabase/supervision-lot7-notes.sql
-- =================================================================
-- Supervision V1, Lot 7 : notes enregistrées (sans IA, aucun coût).
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot1.sql.
-- Tout est AJOUTÉ (préfixe « sv_ »). Peut être exécuté plusieurs fois sans dommage.
--
-- Une note appartient à UNE Supervision (donc à son propriétaire) et peut être attachée à une publication précise (event_ref, avec le
-- titre au moment de la note, pour la retrouver même si la publication est masquée plus tard). Une note supprimée est MASQUÉE
-- (deleted_at), jamais effacée. Une note modifiée garde un numéro de révision : deux onglets ne s'écrasent pas en silence.

create table if not exists sv_notes (
  id              uuid primary key default gen_random_uuid(),
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  -- Clé d'opération choisie par le navigateur : un double clic ou une relance ne crée jamais deux notes.
  client_key      text not null check (client_key ~ '^[A-Za-z0-9_-]{8,80}$'),
  event_ref       text check (event_ref is null or event_ref ~ '^[a-z]-[A-Za-z0-9-]{1,80}$'),
  event_title     text check (event_title is null or char_length(event_title) <= 300),
  body            text not null check (char_length(btrim(body)) between 1 and 4000),
  revision        integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (supervision_id, client_key)
);
create index if not exists sv_notes_supervision_idx on sv_notes (supervision_id, created_at desc) where deleted_at is null;
create index if not exists sv_notes_event_idx on sv_notes (supervision_id, event_ref) where deleted_at is null and event_ref is not null;

-- Représentation d'une note renvoyée au serveur applicatif.
create or replace function sv_note_json(n sv_notes) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', n.id, 'event_ref', n.event_ref, 'event_title', n.event_title, 'body', n.body,
                            'revision', n.revision, 'created_at', n.created_at, 'updated_at', n.updated_at)
$$;

-- Ajout ATOMIQUE : sous verrou propre à la Supervision on vérifie le propriétaire, la lecture seule et le plafond de notes.
-- Rejouer la même clé renvoie la note déjà créée (replay), sans doublon.
create or replace function sv_add_note(
  p_owner text, p_supervision_id uuid, p_key text, p_body text, p_event_ref text, p_event_title text,
  p_max integer default 500, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_state    text;
  v_existing sv_notes;
  v_count    integer;
  v_note     sv_notes;
begin
  perform pg_advisory_xact_lock(hashtext('sv_notes:' || p_supervision_id::text));

  select state into v_state from sv_supervisions where id = p_supervision_id and owner_id = p_owner;
  if not found or v_state = 'deleted' then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_state in ('read_only_grace', 'pending_deletion') then return jsonb_build_object('ok', false, 'code', 'read_only'); end if;

  select * into v_existing from sv_notes where supervision_id = p_supervision_id and client_key = p_key;
  if found then
    if v_existing.body <> btrim(p_body) or v_existing.event_ref is distinct from p_event_ref then
      return jsonb_build_object('ok', false, 'code', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'replay', true, 'note', sv_note_json(v_existing));
  end if;

  select count(*) into v_count from sv_notes where supervision_id = p_supervision_id and deleted_at is null;
  if v_count >= p_max then return jsonb_build_object('ok', false, 'code', 'limit_reached', 'limit', p_max); end if;

  insert into sv_notes (supervision_id, client_key, event_ref, event_title, body, created_at, updated_at)
    values (p_supervision_id, p_key, p_event_ref, p_event_title, btrim(p_body), p_now, p_now)
    returning * into v_note;
  return jsonb_build_object('ok', true, 'replay', false, 'note', sv_note_json(v_note));
end $$;

-- Modification avec verrou optimiste : la révision lue par le navigateur doit être la révision actuelle.
create or replace function sv_update_note(
  p_owner text, p_supervision_id uuid, p_note_id uuid, p_body text, p_revision integer, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_state text;
  v_note  sv_notes;
begin
  perform pg_advisory_xact_lock(hashtext('sv_notes:' || p_supervision_id::text));

  select state into v_state from sv_supervisions where id = p_supervision_id and owner_id = p_owner;
  if not found or v_state = 'deleted' then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_state in ('read_only_grace', 'pending_deletion') then return jsonb_build_object('ok', false, 'code', 'read_only'); end if;

  select * into v_note from sv_notes where id = p_note_id and supervision_id = p_supervision_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_note.revision <> p_revision then
    return jsonb_build_object('ok', false, 'code', 'revision_conflict', 'current_revision', v_note.revision, 'note', sv_note_json(v_note));
  end if;

  update sv_notes set body = btrim(p_body), revision = revision + 1, updated_at = p_now where id = p_note_id returning * into v_note;
  return jsonb_build_object('ok', true, 'replay', false, 'note', sv_note_json(v_note));
end $$;

-- Suppression : la note est masquée, jamais effacée. Supprimer deux fois est sans effet.
create or replace function sv_delete_note(p_owner text, p_supervision_id uuid, p_note_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_state text;
  v_note  sv_notes;
begin
  perform pg_advisory_xact_lock(hashtext('sv_notes:' || p_supervision_id::text));

  select state into v_state from sv_supervisions where id = p_supervision_id and owner_id = p_owner;
  if not found or v_state = 'deleted' then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_state in ('read_only_grace', 'pending_deletion') then return jsonb_build_object('ok', false, 'code', 'read_only'); end if;

  select * into v_note from sv_notes where id = p_note_id and supervision_id = p_supervision_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_note.deleted_at is not null then return jsonb_build_object('ok', true, 'replay', true); end if;

  update sv_notes set deleted_at = p_now where id = p_note_id;
  return jsonb_build_object('ok', true, 'replay', false);
end $$;

-- Sécurité : comme le reste du modèle (RLS sans politique, droits retirés aux clés publiques, fonctions réservées à la clé de service).
alter table sv_notes enable row level security;
revoke all on sv_notes from anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =================================================================
-- supabase/supervision-lot8-alerts.sql
-- =================================================================
-- Supervision V1, Lot 8 : décisions de l'utilisateur sur les alertes du tableau de bord (lue, conservée, masquée). Sans IA, aucun coût.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot1.sql.
-- Tout est AJOUTÉ (préfixe « sv_ »). Peut être exécuté plusieurs fois sans dommage.
--
-- Une alerte n'est pas stockée : elle se déduit des événements du tableau (priorité « critique » ou « importante »). On n'enregistre que
-- la DÉCISION de l'utilisateur, avec le niveau qu'avait l'alerte à ce moment-là : si l'alerte monte de niveau plus tard, elle redevient
-- « à traiter ». « Rétablir » supprime la ligne : l'alerte est de nouveau à traiter.

create table if not exists sv_alert_states (
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  event_ref       text not null check (event_ref ~ '^[a-z]-[A-Za-z0-9-]{1,80}$'),
  status          text not null check (status in ('read', 'kept', 'hidden')),
  level           text not null check (level in ('importante', 'critique')),
  updated_at      timestamptz not null default now(),
  primary key (supervision_id, event_ref)
);

-- p_items : tableau JSON [{ "event_ref": "a-12", "level": "critique" }, …]. p_status : read, kept, hidden ou new (rétablir).
create or replace function sv_set_alert_states(
  p_owner text, p_supervision_id uuid, p_status text, p_items jsonb, p_max integer default 2000, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_state text;
  v_count integer;
  v_new   integer;
  v_item  jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('sv_alerts:' || p_supervision_id::text));

  select state into v_state from sv_supervisions where id = p_supervision_id and owner_id = p_owner;
  if not found or v_state = 'deleted' then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_state in ('read_only_grace', 'pending_deletion') then return jsonb_build_object('ok', false, 'code', 'read_only'); end if;
  if p_status not in ('read', 'kept', 'hidden', 'new') or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 100 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_status = 'new' then
    delete from sv_alert_states where supervision_id = p_supervision_id and event_ref in (select e->>'event_ref' from jsonb_array_elements(p_items) e);
    return jsonb_build_object('ok', true, 'applied', jsonb_array_length(p_items));
  end if;

  select count(*) into v_count from sv_alert_states where supervision_id = p_supervision_id;
  select count(*) into v_new from jsonb_array_elements(p_items) e
    where not exists (select 1 from sv_alert_states s where s.supervision_id = p_supervision_id and s.event_ref = e->>'event_ref');
  if v_count + v_new > p_max then return jsonb_build_object('ok', false, 'code', 'limit_reached', 'limit', p_max); end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into sv_alert_states (supervision_id, event_ref, status, level, updated_at)
      values (p_supervision_id, v_item->>'event_ref', p_status, v_item->>'level', p_now)
      on conflict (supervision_id, event_ref) do update set status = excluded.status, level = excluded.level, updated_at = excluded.updated_at;
  end loop;
  return jsonb_build_object('ok', true, 'applied', jsonb_array_length(p_items));
end $$;

-- Sécurité : comme le reste du modèle (RLS sans politique, droits retirés aux clés publiques, fonctions réservées à la clé de service).
alter table sv_alert_states enable row level security;
revoke all on sv_alert_states from anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =================================================================
-- supabase/supervision-lot9-notifications.sql
-- =================================================================
-- Supervision V1, Lot 9 : notifications par e-mail (préférences, file d'envoi, journal). Sans IA.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot1.sql.
-- Tout est AJOUTÉ (préfixe « sv_ »). Peut être exécuté plusieurs fois sans dommage.
--
-- Aucun e-mail réel ne part depuis la préproduction : le code force le mode « sans envoi » (les messages sont écrits dans le journal avec
-- le statut dry_run) sauf pour des destinataires de test explicitement autorisés.
--  - sv_notification_rules : les préférences d'UNE Supervision (niveaux d'e-mail immédiat, digest, destinataire et sa confirmation).
--  - sv_email_outbox : la file d'envoi ET le journal. Une ligne par message à envoyer ; la clé de déduplication empêche d'envoyer deux fois
--    la même alerte ou le même digest, même si la tâche planifiée est relancée.

create table if not exists sv_notification_rules (
  supervision_id      uuid primary key references sv_supervisions (id) on delete cascade,
  enabled             boolean not null default false,
  immediate_levels    text[] not null default '{}' check (immediate_levels <@ array['critique', 'importante']),
  digest              text not null default 'off' check (digest in ('off', 'daily', 'weekly')),
  recipient           text check (recipient is null or (char_length(recipient) <= 254 and recipient ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  recipient_verified  boolean not null default false,
  -- Date d'activation des notifications : seules les alertes plus récentes sont envoyées (pas d'avalanche d'historique à l'activation).
  enabled_at          timestamptz,
  revision            integer not null default 1,
  updated_at          timestamptz not null default now()
);

create table if not exists sv_email_outbox (
  id              uuid primary key default gen_random_uuid(),
  supervision_id  uuid not null references sv_supervisions (id) on delete cascade,
  kind            text not null check (kind in ('immediate', 'digest', 'test', 'confirm')),
  dedupe_key      text not null check (char_length(dedupe_key) between 1 and 200),
  to_email        text not null check (char_length(to_email) <= 254),
  payload         jsonb not null default '{}'::jsonb,
  status          text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'dry_run', 'skipped')),
  attempts        integer not null default 0,
  subject         text,
  send_after      timestamptz not null default now(),
  claimed_at      timestamptz,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  provider_id     text,
  error           text,
  unique (supervision_id, dedupe_key)
);
create index if not exists sv_email_outbox_due_idx on sv_email_outbox (send_after) where status in ('pending', 'sending');
create index if not exists sv_email_outbox_journal_idx on sv_email_outbox (supervision_id, created_at desc);

-- Préférences : contrôle du propriétaire et de la lecture seule, sous verrou. Changer d'adresse annule la confirmation.
create or replace function sv_set_notification_rules(
  p_owner text, p_supervision_id uuid, p_enabled boolean, p_levels text[], p_digest text, p_recipient text, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_state text;
  v_old   sv_notification_rules;
  v_new   sv_notification_rules;
  v_ver   boolean;
  v_at    timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('sv_notify:' || p_supervision_id::text));

  select state into v_state from sv_supervisions where id = p_supervision_id and owner_id = p_owner;
  if not found or v_state = 'deleted' then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_state in ('read_only_grace', 'pending_deletion') then return jsonb_build_object('ok', false, 'code', 'read_only'); end if;
  if p_digest not in ('off', 'daily', 'weekly') or not (p_levels <@ array['critique', 'importante']) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select * into v_old from sv_notification_rules where supervision_id = p_supervision_id;
  v_ver := coalesce(v_old.recipient_verified, false) and v_old.recipient is not distinct from p_recipient;
  v_at := case when p_enabled and not coalesce(v_old.enabled, false) then p_now else v_old.enabled_at end;

  insert into sv_notification_rules (supervision_id, enabled, immediate_levels, digest, recipient, recipient_verified, enabled_at, revision, updated_at)
    values (p_supervision_id, p_enabled, p_levels, p_digest, p_recipient, v_ver, v_at, 1, p_now)
  on conflict (supervision_id) do update set
    enabled = excluded.enabled, immediate_levels = excluded.immediate_levels, digest = excluded.digest, recipient = excluded.recipient,
    recipient_verified = excluded.recipient_verified, enabled_at = excluded.enabled_at,
    revision = sv_notification_rules.revision + 1, updated_at = excluded.updated_at
  returning * into v_new;

  return jsonb_build_object('ok', true, 'rules', jsonb_build_object(
    'enabled', v_new.enabled, 'immediate_levels', v_new.immediate_levels, 'digest', v_new.digest, 'recipient', v_new.recipient,
    'recipient_verified', v_new.recipient_verified, 'enabled_at', v_new.enabled_at, 'revision', v_new.revision));
end $$;

-- Confirmation de l'adresse (appelée par le serveur APRÈS vérification de la signature du lien) : valable seulement si l'adresse
-- confirmée est encore celle des préférences.
create or replace function sv_confirm_recipient(p_supervision_id uuid, p_email text, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_rows integer;
begin
  update sv_notification_rules set recipient_verified = true, revision = revision + 1, updated_at = p_now
    where supervision_id = p_supervision_id and recipient = p_email and not recipient_verified;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then return jsonb_build_object('ok', true, 'confirmed', true); end if;
  if exists (select 1 from sv_notification_rules where supervision_id = p_supervision_id and recipient = p_email and recipient_verified) then
    return jsonb_build_object('ok', true, 'confirmed', false, 'already', true);
  end if;
  return jsonb_build_object('ok', false, 'code', 'not_found');
end $$;

-- Mise en file : une seule ligne par clé de déduplication (rejouer ne duplique rien).
create or replace function sv_enqueue_email(
  p_supervision_id uuid, p_kind text, p_dedupe_key text, p_to text, p_payload jsonb, p_send_after timestamptz, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_id uuid;
begin
  insert into sv_email_outbox (supervision_id, kind, dedupe_key, to_email, payload, send_after, created_at)
    values (p_supervision_id, p_kind, p_dedupe_key, p_to, coalesce(p_payload, '{}'::jsonb), p_send_after, p_now)
  on conflict (supervision_id, dedupe_key) do nothing
  returning id into v_id;
  return jsonb_build_object('ok', true, 'inserted', v_id is not null, 'id', v_id);
end $$;

-- Réserve les messages dus (deux tâches simultanées ne prennent jamais le même) ; un message réservé depuis plus de p_stale minutes
-- sans résultat est repris. Au bout de 3 tentatives il passe en « failed » (voir sv_finish_email).
create or replace function sv_claim_due_emails(p_limit integer, p_now timestamptz default now(), p_stale_minutes integer default 10, p_only uuid[] default null)
returns jsonb language plpgsql as $$
declare
  v_rows jsonb;
begin
  with due as (
    select id from sv_email_outbox
      where ((status = 'pending' and send_after <= p_now and attempts < 3)
         or (status = 'sending' and claimed_at < p_now - make_interval(mins => p_stale_minutes) and attempts < 3))
        and (p_only is null or supervision_id = any(p_only))
      order by send_after
      limit p_limit
      for update skip locked
  ), claimed as (
    update sv_email_outbox o set status = 'sending', claimed_at = p_now, attempts = o.attempts + 1
      from due where o.id = due.id
      returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'supervision_id', supervision_id, 'kind', kind, 'dedupe_key', dedupe_key, 'to_email', to_email, 'payload', payload,
    'attempts', attempts, 'created_at', created_at) order by send_after), '[]'::jsonb)
  into v_rows from claimed;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end $$;

-- Résultat d'un envoi. Un échec RÉESSAYABLE avant la 3e tentative remet le message en file (reprise au prochain passage) ; un échec
-- définitif (p_final : adresse refusée, clé invalide…) est enregistré tel quel.
create or replace function sv_finish_email(
  p_id uuid, p_status text, p_provider_id text, p_error text, p_subject text, p_now timestamptz default now(), p_final boolean default false)
returns jsonb language plpgsql as $$
declare
  v_attempts integer;
  v_final    text;
begin
  if p_status not in ('sent', 'failed', 'dry_run', 'skipped') then return jsonb_build_object('ok', false, 'code', 'invalid_input'); end if;
  select attempts into v_attempts from sv_email_outbox where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  v_final := case when p_status = 'failed' and v_attempts < 3 and not p_final then 'pending' else p_status end;
  update sv_email_outbox set
    status = v_final, provider_id = p_provider_id, error = left(p_error, 300), subject = coalesce(p_subject, subject),
    sent_at = case when p_status in ('sent', 'dry_run') then p_now else sent_at end, claimed_at = null
    where id = p_id;
  return jsonb_build_object('ok', true, 'status', v_final);
end $$;

-- Sécurité : comme le reste du modèle (RLS sans politique, droits retirés aux clés publiques, fonctions réservées à la clé de service).
alter table sv_notification_rules enable row level security;
alter table sv_email_outbox enable row level security;
revoke all on sv_notification_rules, sv_email_outbox from anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =================================================================
-- supabase/supervision-lot10-notification-filters.sql
-- =================================================================
-- Supervision V1, Lot 10 : règles d'alerte choisies par l'utilisateur (thèmes, mots-clés, exclusions) pour les e-mails. Sans IA.
-- À coller dans le SQL Editor de la PRÉPRODUCTION (equinoxe-staging) UNIQUEMENT, APRÈS supervision-lot9-notifications.sql.
-- Tout est AJOUTÉ ou REMPLACÉ. Peut être exécuté plusieurs fois sans dommage.
--
-- Les règles RESTREIGNENT ce qui est envoyé (elles n'ajoutent jamais une alerte). Une valeur vide = aucune restriction.

alter table sv_notification_rules add column if not exists filters jsonb not null default '{}'::jsonb;

-- Garde-fou côté base : un objet JSON, trois listes au plus, 10 termes de 60 caractères au plus chacune.
alter table sv_notification_rules drop constraint if exists sv_notification_rules_filters_check;
alter table sv_notification_rules add constraint sv_notification_rules_filters_check check (
  jsonb_typeof(filters) = 'object'
  and octet_length(filters::text) <= 4000
  and (not filters ? 'themes' or (jsonb_typeof(filters -> 'themes') = 'array' and jsonb_array_length(filters -> 'themes') <= 4))
  and (not filters ? 'keywords' or (jsonb_typeof(filters -> 'keywords') = 'array' and jsonb_array_length(filters -> 'keywords') <= 10))
  and (not filters ? 'exclusions' or (jsonb_typeof(filters -> 'exclusions') = 'array' and jsonb_array_length(filters -> 'exclusions') <= 10))
);

-- La fonction d'enregistrement gagne un argument : l'ancienne version (sans règles) est retirée pour qu'aucun appel ne soit ambigu.
drop function if exists sv_set_notification_rules(text, uuid, boolean, text[], text, text, timestamptz);

create or replace function sv_set_notification_rules(
  p_owner text, p_supervision_id uuid, p_enabled boolean, p_levels text[], p_digest text, p_recipient text,
  p_filters jsonb default '{}'::jsonb, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  v_state text;
  v_old   sv_notification_rules;
  v_new   sv_notification_rules;
  v_ver   boolean;
  v_at    timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('sv_notify:' || p_supervision_id::text));

  select state into v_state from sv_supervisions where id = p_supervision_id and owner_id = p_owner;
  if not found or v_state = 'deleted' then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_state in ('read_only_grace', 'pending_deletion') then return jsonb_build_object('ok', false, 'code', 'read_only'); end if;
  if p_digest not in ('off', 'daily', 'weekly') or not (p_levels <@ array['critique', 'importante']) or jsonb_typeof(coalesce(p_filters, '{}'::jsonb)) <> 'object' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select * into v_old from sv_notification_rules where supervision_id = p_supervision_id;
  v_ver := coalesce(v_old.recipient_verified, false) and v_old.recipient is not distinct from p_recipient;
  v_at := case when p_enabled and not coalesce(v_old.enabled, false) then p_now else v_old.enabled_at end;

  insert into sv_notification_rules (supervision_id, enabled, immediate_levels, digest, recipient, recipient_verified, enabled_at, filters, revision, updated_at)
    values (p_supervision_id, p_enabled, p_levels, p_digest, p_recipient, v_ver, v_at, coalesce(p_filters, '{}'::jsonb), 1, p_now)
  on conflict (supervision_id) do update set
    enabled = excluded.enabled, immediate_levels = excluded.immediate_levels, digest = excluded.digest, recipient = excluded.recipient,
    recipient_verified = excluded.recipient_verified, enabled_at = excluded.enabled_at, filters = excluded.filters,
    revision = sv_notification_rules.revision + 1, updated_at = excluded.updated_at
  returning * into v_new;

  return jsonb_build_object('ok', true, 'rules', jsonb_build_object(
    'enabled', v_new.enabled, 'immediate_levels', v_new.immediate_levels, 'digest', v_new.digest, 'recipient', v_new.recipient,
    'recipient_verified', v_new.recipient_verified, 'enabled_at', v_new.enabled_at, 'filters', v_new.filters, 'revision', v_new.revision));
end $$;

-- Sécurité : comme le reste du modèle (fonctions réservées à la clé de service).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'sv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =================================================================
-- supabase/supervision-lot11-claim.sql
-- =================================================================
-- Supervision V1, Lot 11 : une seule tâche d'envoi réserve à la fois (PRÉPRODUCTION d'abord).
-- Constat : trois tâches lancées en même temps pouvaient se partager les messages d'une même Supervision et envoyer DEUX e-mails
-- au lieu d'un (aucun message en double, mais des alertes réparties sur deux envois). Le verrou rend la réservation successive.
-- Rejouable sans risque : seule la fonction est remplacée, aucune donnée n'est touchée.

create or replace function sv_claim_due_emails(p_limit integer, p_now timestamptz default now(), p_stale_minutes integer default 10, p_only uuid[] default null)
returns jsonb language plpgsql as $$
declare
  v_rows jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('sv:claim_emails', 0));
  with due as (
    select id from sv_email_outbox
      where ((status = 'pending' and send_after <= p_now and attempts < 3)
         or (status = 'sending' and claimed_at < p_now - make_interval(mins => p_stale_minutes) and attempts < 3))
        and (p_only is null or supervision_id = any(p_only))
      order by send_after
      limit p_limit
      for update skip locked
  ), claimed as (
    update sv_email_outbox o set status = 'sending', claimed_at = p_now, attempts = o.attempts + 1
      from due where o.id = due.id
      returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'supervision_id', supervision_id, 'kind', kind, 'dedupe_key', dedupe_key, 'to_email', to_email, 'payload', payload,
    'attempts', attempts, 'created_at', created_at) order by send_after), '[]'::jsonb)
  into v_rows from claimed;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end $$;

-- =================================================================
-- supabase/supervision-lot12-triage.sql
-- =================================================================
-- Supervision V1, Lot 12 : verdicts du tri par IA (PRÉPRODUCTION d'abord).
-- Quatre colonnes ajoutées aux rattachements. Rejouable sans risque : rien n'est supprimé ni modifié.

alter table sv_matches add column if not exists ai_key text;
alter table sv_matches add column if not exists ai_keep boolean;
alter table sv_matches add column if not exists ai_important boolean;
alter table sv_matches add column if not exists ai_nature text;

notify pgrst, 'reload schema';

-- =================================================================
-- supabase/supervision-lot13-synthesis.sql
-- =================================================================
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
