-- Optional. Run once in Supabase (SQL editor) after workshop.sql.
-- A readable view of the objectives both tools save, one row per objective.
-- Read-only; like the tables, it is closed to the anon and authenticated roles.

create or replace view public.workshop_objectives with (security_invoker = true) as
select space,
       doc_id,
       data->>'lens'                     as lens,          -- positioning (value curve) or benchmarking
       data->>'text'                     as objective,     -- "We want..."
       data->>'bet'                      as assumption,    -- "This only works if..."
       data->'q'                         as questions,     -- e.g. ["q1","q3"]
       nullif(data->>'odds1','')::int    as odds_round3,   -- day 2, round 3 (10-90)
       nullif(data->>'odds2','')::int    as odds_after_risks,
       data->>'kpi'                      as kpi,
       data->>'owner'                    as owner,
       updated_at
from public.workshop_docs
where collection = 'objectives';

revoke all on public.workshop_objectives from anon, authenticated;
