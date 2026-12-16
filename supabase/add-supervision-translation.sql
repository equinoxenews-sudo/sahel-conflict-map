-- Traduction en français d'une publication (titre, et extrait quand la source en donne un). Faite une seule fois, partagée.
-- À coller dans le SQL Editor de Supabase (préproduction puis production). Sans ce script, les articles restent dans leur langue.
alter table sv_items add column if not exists title_fr text;
alter table sv_items add column if not exists excerpt_fr text;
