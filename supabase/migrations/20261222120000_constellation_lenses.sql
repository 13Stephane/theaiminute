-- Constellation lenses: L1 to L7 judgments per company, drafted from the filings
-- by the control room and published only once the curator approves them.
-- Additive: creates new objects only. RLS on, no policies: only the edge
-- functions (service role) read or write. Readers see approved rows through the
-- constellation function, never this table.
--
-- Successors, never edits: saving a change makes a new version whose based_on
-- names the one it corrects; the ancestor stays as it was. Approving a version
-- marks the previously approved one superseded.

create table if not exists public.constellation_lenses (
  id          bigint generated always as identity primary key,
  ticker      text        not null,
  version     int         not null,
  status      text        not null check (status in ('drafting', 'draft', 'failed', 'approved', 'superseded')),
  schema      text        not null default 'constellation.lenses.v1',
  content     jsonb,                              -- the record (lenses.ts Lenses); null while drafting or failed
  derived     jsonb,                              -- lenses.ts derive(): never authored
  gate        jsonb       not null default '{"errors": [], "warnings": []}'::jsonb,
  sources     jsonb       not null default '[]'::jsonb,  -- filings read: form, accession, url, sections, characters
  peers       text[]      not null default '{}',  -- the basis the deltas are scored against
  model       text,                               -- the model that drafted; null for a hand edit
  cost_usd    numeric(12,6) not null default 0,
  error       text,
  based_on    bigint      references public.constellation_lenses (id),
  created_at  timestamptz not null default now(),
  created_by  text,
  approved_at timestamptz,
  approved_by text,
  unique (ticker, version)
);
create index if not exists constellation_lenses_ticker_idx on public.constellation_lenses (ticker, version desc);
-- At most one approved version per company.
create unique index if not exists constellation_lenses_one_approved on public.constellation_lenses (ticker) where status = 'approved';

alter table public.constellation_lenses enable row level security;

-- Approve atomically: the old approved version becomes superseded in the same statement block.
create or replace function public.constellation_lenses_approve(p_id bigint, p_by text)
returns void language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select ticker into t from public.constellation_lenses where id = p_id and status = 'draft' for update;
  if t is null then raise exception 'only a draft can be approved'; end if;
  update public.constellation_lenses set status = 'superseded' where ticker = t and status = 'approved';
  update public.constellation_lenses set status = 'approved', approved_at = now(), approved_by = p_by where id = p_id;
end $$;
revoke all on function public.constellation_lenses_approve(bigint, text) from public, anon, authenticated;
