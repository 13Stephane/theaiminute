-- The Prepared Plant: a room can offer a team fewer pathways than its company
-- has, so that every seat has a memo every round. Null: all of them.
-- Apply before deploying the function that writes it.

alter table public.prepared_plant_teams
  add column if not exists paths jsonb;
