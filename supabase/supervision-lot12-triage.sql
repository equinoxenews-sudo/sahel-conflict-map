-- Supervision V1, Lot 12 : verdicts du tri par IA (PRÉPRODUCTION d'abord).
-- Quatre colonnes ajoutées aux rattachements. Rejouable sans risque : rien n'est supprimé ni modifié.

alter table sv_matches add column if not exists ai_key text;
alter table sv_matches add column if not exists ai_keep boolean;
alter table sv_matches add column if not exists ai_important boolean;
alter table sv_matches add column if not exists ai_nature text;

notify pgrst, 'reload schema';
