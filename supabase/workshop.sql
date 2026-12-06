-- Workshop tools for theaiminute.blog
-- Run once in Supabase: SQL editor > New query > paste > Run.
-- Row Level Security is ON with no policies: the anon key can read or write nothing.
-- Only the Cloudflare Functions, holding the service-role key, reach these tables.

create table if not exists public.workshop_codes (
  code          text primary key check (code ~ '^[A-Z0-9]{4,12}$'),
  label         text not null default '',
  space         text not null check (space ~ '^[a-z0-9-]{2,60}$'),
  tools         text[] not null default array['value-curve','benchmark'],
  expires_at    timestamptz not null default now() + interval '30 days',
  active        boolean not null default true,
  ai_calls      integer not null default 0,
  max_ai_calls  integer not null default 60,
  created_at    timestamptz not null default now()
);

create table if not exists public.workshop_docs (
  space       text not null,
  collection  text not null,
  doc_id      text not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (space, collection, doc_id)
);

alter table public.workshop_codes enable row level security;
alter table public.workshop_docs  enable row level security;
revoke all on public.workshop_codes from anon, authenticated;
revoke all on public.workshop_docs  from anon, authenticated;

-- Takes one AI call from a code's allowance, atomically. Returns false when the cap is reached.
create or replace function public.workshop_take_ai_call(p_code text)
returns boolean
language sql
security definer
set search_path = public
as $$
  with u as (
    update public.workshop_codes
       set ai_calls = ai_calls + 1
     where code = p_code
       and active
       and expires_at > now()
       and ai_calls < max_ai_calls
    returning 1
  )
  select exists (select 1 from u);
$$;

revoke all on function public.workshop_take_ai_call(text) from public, anon, authenticated;
grant execute on function public.workshop_take_ai_call(text) to service_role;
