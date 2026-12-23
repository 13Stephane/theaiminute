-- The Prepared Plant: bot tables. A team row with a bot level is played by
-- the heuristic player in supabase/functions/prepared-plant/bots.ts; it seals
-- at create and its actions are decided inside the replay, so no submission
-- rows are stored for it.

alter table public.prepared_plant_teams
  add column if not exists bot text check (bot in ('novice', 'solid', 'strong'));
