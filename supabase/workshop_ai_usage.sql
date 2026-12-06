-- Workshop AI cost log: one row per call that reached Anthropic.
-- Additive: creates new objects only, touches nothing existing (workshop_codes,
-- workshop_take_ai_call and the blog's ai_usage are unchanged).
-- Kept apart from ai_usage on purpose: workshop spend must not count against
-- the blog's live-AI budget, or it could switch the blog's pages offline.
-- Run once in Supabase: SQL editor > New query > paste > Run.

create table if not exists public.workshop_ai_usage (
  id            bigint generated always as identity primary key,
  ts            timestamptz   not null default now(),
  code          text          not null,
  status        int           not null,      -- HTTP status the tool got back
  input_tokens  int           not null default 0,
  output_tokens int           not null default 0,
  cost_usd      numeric(12,6) not null default 0,
  latency_ms    int           not null default 0,
  model         text
);
create index if not exists workshop_ai_usage_code_idx on public.workshop_ai_usage (code, ts desc);
create index if not exists workshop_ai_usage_ts_idx   on public.workshop_ai_usage (ts desc);

alter table public.workshop_ai_usage enable row level security;
revoke all on public.workshop_ai_usage from anon, authenticated;

-- Spend per code, for the blog's control room.
create or replace function public.workshop_ai_by_code()
returns table (code text, calls bigint, ok_calls bigint, input_tokens bigint, output_tokens bigint, cost_usd numeric, last_ts timestamptz)
language sql stable security definer set search_path = public as $$
  select u.code, count(*), count(*) filter (where u.status = 200),
         coalesce(sum(u.input_tokens), 0), coalesce(sum(u.output_tokens), 0),
         coalesce(sum(u.cost_usd), 0), max(u.ts)
  from workshop_ai_usage u group by u.code;
$$;

revoke all on function public.workshop_ai_by_code() from public, anon, authenticated;
grant execute on function public.workshop_ai_by_code() to service_role;
