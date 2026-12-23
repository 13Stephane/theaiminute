-- The Prepared Plant: rooms, teams, seats, rounds, submissions, estimates,
-- memo deals, decision taps, tabled cards and the events log.
-- Additive: creates ten new tables, touches nothing existing.
--
-- Row-level security, as for Six Moves: RLS is on and there are no policies,
-- so anon and authenticated users can neither read nor write any of these
-- tables. Only the prepared-plant edge function (service role) does, and it
-- answers each caller with a role-filtered view: a team gets its own private
-- fields, the wall gets public fields only, the facilitator gets everything.
-- Sealed pathways, memos, slips and the hidden bands therefore never reach a
-- browser that is not entitled to them, whatever the browser asks for.
--
-- Room and team codes are not stored: rooms.salt with the CLASS_CODE_PEPPER
-- secret derives them. The engine state is not authoritative either:
-- rounds.steps keeps the state after each step as the console applied it,
-- and every answer is replayed from seed + seals + submissions + overrides.

create table if not exists public.prepared_plant_rooms (
  id           text        primary key,
  name         text        not null,
  seed         bigint      not null check (seed >= 0 and seed < 4294967296),
  salt         text        not null,
  phase        text        not null check (phase in ('setup', 'plan', 'locked', 'resolving', 'resolved', 'done')),
  round        int         not null default 0 check (round between 0 and 3),
  applied      int         not null default 0 check (applied between 0 and 12),
  plan_minutes int         not null default 8,
  version      int         not null default 1,
  created_at   timestamptz not null default now()
);

create table if not exists public.prepared_plant_teams (
  room_id    text        not null references public.prepared_plant_rooms (id) on delete cascade,
  id         text        not null,
  name       text        not null,
  company    text        not null,
  size       int         not null check (size in (3, 4)),
  ord        int         not null,
  path       text,                 -- sealed: only the team and the facilitator see it
  stance     text,
  sealed_at  timestamptz,
  primary key (room_id, id),
  unique (room_id, company)
);

create table if not exists public.prepared_plant_seats (
  room_id   text        not null,
  team_id   text        not null,
  seat      text        not null check (seat in ('tech', 'ops', 'market', 'finance')),
  device    text        not null default '',
  joined_at timestamptz not null default now(),
  primary key (room_id, team_id, seat),
  foreign key (room_id, team_id) references public.prepared_plant_teams (room_id, id) on delete cascade
);

create table if not exists public.prepared_plant_rounds (
  room_id   text        not null references public.prepared_plant_rooms (id) on delete cascade,
  round     int         not null check (round between 1 and 3),
  opened_at timestamptz not null,
  deadline  timestamptz not null,
  locked_at timestamptz,
  steps     jsonb       not null default '[]'::jsonb,
  primary key (room_id, round)
);

create table if not exists public.prepared_plant_submissions (
  room_id     text        not null,
  team_id     text        not null,
  round       int         not null check (round between 1 and 3),
  cards       jsonb       not null,
  plant_state text        not null default 'idle' check (plant_state in ('idle', 'dayjob')),
  "foreign"   boolean     not null default false,
  us          boolean     not null default false,
  allies      jsonb       not null default '[]'::jsonb,
  by          text        not null,
  at          timestamptz not null default now(),
  primary key (room_id, team_id, round),
  foreign key (room_id, team_id) references public.prepared_plant_teams (room_id, id) on delete cascade
);

-- seat 'team' is the lead's team estimate at lock, with the memo facts it used.
create table if not exists public.prepared_plant_estimates (
  room_id text        not null,
  team_id text        not null,
  round   int         not null check (round between 1 and 3),
  seat    text        not null check (seat in ('tech', 'ops', 'market', 'finance', 'team')),
  value   int         not null check (value between 0 and 100),
  facts   jsonb       not null default '[]'::jsonb,
  at      timestamptz not null default now(),
  primary key (room_id, team_id, round, seat),
  foreign key (room_id, team_id) references public.prepared_plant_teams (room_id, id) on delete cascade
);

create table if not exists public.prepared_plant_memo_deals (
  room_id  text  not null,
  team_id  text  not null,
  round    int   not null check (round between 1 and 3),
  seat     text  not null,
  memo_key text  not null,
  text     text  not null,
  facts    jsonb not null default '[]'::jsonb,
  primary key (room_id, team_id, round, seat),
  foreign key (room_id, team_id) references public.prepared_plant_teams (room_id, id) on delete cascade
);

create table if not exists public.prepared_plant_decision_taps (
  room_id text        not null,
  team_id text        not null,
  round   int         not null check (round between 1 and 3),
  seat    text        not null,
  said    boolean     not null,
  asked   boolean     not null,
  agree   boolean     not null,
  at      timestamptz not null default now(),
  primary key (room_id, team_id, round, seat),
  foreign key (room_id, team_id) references public.prepared_plant_teams (room_id, id) on delete cascade
);

-- The cards each seat has put on the table for its lead this round. Only the
-- seat holder tables its own cards; the lead sends three of those.
create table if not exists public.prepared_plant_tabled (
  room_id text        not null,
  team_id text        not null,
  round   int         not null check (round between 1 and 3),
  seat    text        not null,
  cards   jsonb       not null default '[]'::jsonb,
  at      timestamptz not null default now(),
  primary key (room_id, team_id, round, seat),
  foreign key (room_id, team_id) references public.prepared_plant_teams (room_id, id) on delete cascade
);

-- Every facilitator move, in order. kind 'override' rows are replayed.
create table if not exists public.prepared_plant_events_log (
  id      bigint      generated always as identity primary key,
  room_id text        not null references public.prepared_plant_rooms (id) on delete cascade,
  at      timestamptz not null default now(),
  actor   text        not null,
  kind    text        not null,
  data    jsonb       not null default '{}'::jsonb
);
create index if not exists prepared_plant_events_log_room on public.prepared_plant_events_log (room_id, id);

do $$
declare t text;
begin
  foreach t in array array['rooms', 'teams', 'seats', 'rounds', 'submissions', 'estimates', 'memo_deals', 'decision_taps', 'tabled', 'events_log'] loop
    execute format('alter table public.prepared_plant_%s enable row level security', t);
    execute format('revoke all on public.prepared_plant_%s from anon, authenticated', t);
  end loop;
end $$;
