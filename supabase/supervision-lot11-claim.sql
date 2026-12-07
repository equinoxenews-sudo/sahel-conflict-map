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
