-- Constellation analyst views: what analysts say of a company, typed in by the
-- curator from a public page, with the date it was looked at and a link.
-- Additive. RLS on, no policies: only the edge functions read or write.

create table if not exists public.constellation_analyst (
  id          bigint generated always as identity primary key,
  ticker      text        not null,
  source      text        not null,
  rating      text        not null default '',
  analysts    integer     check (analysts >= 0),
  target_low  numeric     check (target_low > 0),
  target_mean numeric     check (target_mean > 0),
  target_high numeric     check (target_high > 0),
  price       numeric     check (price > 0),
  currency    text        not null default 'USD',
  forecast    text        not null default '',
  as_of       date        not null,
  url         text        not null check (url ~ '^https://'),
  note        text        not null default '',
  created_at  timestamptz not null default now(),
  created_by  text
);
create index if not exists constellation_analyst_ticker on public.constellation_analyst (ticker, as_of desc);
alter table public.constellation_analyst enable row level security;
