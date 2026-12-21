-- Constellation: the switch and monthly cap, the usage log, and the snapshot cache.
-- Additive: creates new objects only, touches nothing existing. Constellation's
-- spend is kept apart from ai_usage, so it never eats the course-day budget.
-- RLS is on and there are no policies, so anon and authenticated users can
-- neither read nor write. Only the edge functions (service role) touch these.

-- ── control: exactly one row. Off, with no cap, until the control room sets them.
create table if not exists public.constellation_control (
  id              boolean primary key default true check (id),
  enabled         boolean       not null default false,
  monthly_cap_usd numeric(10,2) not null default 0 check (monthly_cap_usd >= 0),
  updated_at      timestamptz   not null default now(),
  updated_by      text
);
insert into public.constellation_control (id) values (true) on conflict do nothing;

-- ── usage: one row per call, priced by the rate card it names ───────────────
create table if not exists public.constellation_usage (
  id                 bigint generated always as identity primary key,
  ts                 timestamptz   not null default now(),
  kind               text          not null,      -- 'filings' | 'ask'
  ticker             text,
  device             text,
  status             int           not null,      -- HTTP status; 0 while in flight
  reason             text,
  model              text,                        -- the model that answered
  input_tokens       int           not null default 0,
  cache_write_tokens int           not null default 0,
  cache_read_tokens  int           not null default 0,
  output_tokens      int           not null default 0,
  cost_usd           numeric(12,6) not null default 0,
  latency_ms         int           not null default 0,
  rate_card          text,                        -- pricing.ts RATE_CARD
  inputs             jsonb                        -- question length and turns; never the question text
);
create index if not exists constellation_usage_ts_idx   on public.constellation_usage (ts desc);
create index if not exists constellation_usage_rate_idx on public.constellation_usage (device, kind, ts desc);

-- ── snapshots: one per ticker, refetched after a day ────────────────────────
create table if not exists public.constellation_filings (
  ticker     text primary key,
  cik        text        not null,
  name       text        not null,
  schema     text        not null,
  fetched_at timestamptz not null,
  measurable boolean     not null,
  snapshot   jsonb       not null
);

alter table public.constellation_control enable row level security;
alter table public.constellation_usage   enable row level security;
alter table public.constellation_filings enable row level security;
revoke all on public.constellation_control from anon, authenticated;
revoke all on public.constellation_usage   from anon, authenticated;
revoke all on public.constellation_filings from anon, authenticated;

-- ── spend since a timestamp (the monthly cap) ───────────────────────────────
create or replace function public.constellation_spend_since(p_since timestamptz)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from constellation_usage where ts >= p_since;
$$;

-- ── usage by kind and model over a range (control room) ─────────────────────
create or replace function public.constellation_usage_between(p_from timestamptz, p_to timestamptz)
returns table (kind text, model text, calls bigint, ok_calls bigint, input_tokens bigint,
               cache_write_tokens bigint, cache_read_tokens bigint, output_tokens bigint, cost_usd numeric)
language sql stable security definer set search_path = public as $$
  select u.kind, coalesce(u.model, '—'), count(*), count(*) filter (where u.status = 200),
         coalesce(sum(u.input_tokens), 0), coalesce(sum(u.cache_write_tokens), 0),
         coalesce(sum(u.cache_read_tokens), 0), coalesce(sum(u.output_tokens), 0), coalesce(sum(u.cost_usd), 0)
  from constellation_usage u where u.ts >= p_from and u.ts < p_to group by 1, 2 order by 1, 2;
$$;

-- ── atomic rate check + reservation ─────────────────────────────────────────
-- Serialises per device and kind, counts calls in flight (0) or succeeded (200)
-- inside the window, and inserts the pending row if under the limit. Rejected
-- and failed calls do not use up a device's allowance.
create or replace function public.constellation_reserve(
  p_device text, p_kind text, p_limit int, p_window_seconds int, p_row jsonb
) returns bigint language plpgsql security definer set search_path = public as $$
declare
  n int;
  new_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('constellation_rate:' || p_device || ':' || p_kind));
  select count(*) into n from constellation_usage
   where device = p_device and kind = p_kind
     and ts > now() - make_interval(secs => p_window_seconds)
     and status in (0, 200);
  if n >= p_limit then
    return null;
  end if;
  insert into constellation_usage (kind, ticker, device, status, model, inputs)
  values (p_kind, p_row->>'ticker', p_device, 0, p_row->>'model', p_row->'inputs')
  returning id into new_id;
  return new_id;
end $$;

revoke all on function public.constellation_spend_since(timestamptz)                    from public, anon, authenticated;
revoke all on function public.constellation_usage_between(timestamptz, timestamptz)     from public, anon, authenticated;
revoke all on function public.constellation_reserve(text, text, int, int, jsonb)        from public, anon, authenticated;
grant execute on function public.constellation_spend_since(timestamptz)                 to service_role;
grant execute on function public.constellation_usage_between(timestamptz, timestamptz)  to service_role;
grant execute on function public.constellation_reserve(text, text, int, int, jsonb)     to service_role;
