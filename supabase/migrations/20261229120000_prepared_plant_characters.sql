-- The Prepared Plant: a bot table can also play one of four characters
-- (supabase/functions/prepared-plant/characters.ts).
-- Apply before deploying the function that writes them.

alter table public.prepared_plant_teams drop constraint if exists prepared_plant_teams_bot_check;
alter table public.prepared_plant_teams
  add constraint prepared_plant_teams_bot_check check (bot in ('novice', 'solid', 'strong', 'vera', 'magnus', 'sofia', 'otto'));
