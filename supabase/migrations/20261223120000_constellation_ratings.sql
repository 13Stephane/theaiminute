-- Constellation ratings: what staff and customers say of a company, typed in by
-- the curator from a public review site, with the date it was looked at and a
-- link. Additive. RLS on, no policies: only the edge functions read or write.

create table if not exists public.constellation_ratings (
  id          bigint generated always as identity primary key,
  ticker      text        not null,
  audience    text        not null check (audience in ('staff', 'customers')),
  source      text        not null,
  rating      numeric     not null check (rating >= 0),
  scale       numeric     not null default 5 check (scale > 0),
  culture     numeric     check (culture >= 0),  -- staff only: culture and values, same scale
  reviews     bigint      check (reviews >= 0),
  as_of       date        not null,
  url         text        not null check (url ~ '^https://'),
  note        text        not null default '',
  created_at  timestamptz not null default now(),
  created_by  text,
  check (rating <= scale and (culture is null or culture <= scale))
);
create index if not exists constellation_ratings_ticker on public.constellation_ratings (ticker, as_of desc);
alter table public.constellation_ratings enable row level security;
