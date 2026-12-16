-- Photo d' une publication collectée pour la Supervision (donnée par le flux, Telegram, ou lue sur la page de l'article).
-- À coller dans le SQL Editor de Supabase (préproduction puis production). Sans ce script, la collecte continue sans photo.
alter table sv_items add column if not exists image_url text;
