-- After the game: a same-day form and one question some weeks later, for any
-- game. Additive: creates two new tables, touches nothing existing.
-- RLS is on and there are no policies, so anon and authenticated users can
-- neither read nor write. Only the after-game edge function (service role) does.
--
-- No name, email, address, seat, table or time of day is stored. A player's
-- answers hang on a personal code that only the player holds: the table keeps
-- HMAC(CLASS_CODE_PEPPER, session salt + personal code), never the code.

create table if not exists public.after_game_sessions (
  id         text  primary key,
  game       text  not null,
  title      text  not null,
  salt       text  not null,
  same_day   jsonb not null,           -- one to three questions
  later      text  not null,           -- the question asked from later_on
  later_on   date  not null,
  delete_by  date  not null,
  created_on date  not null default current_date,
  check (delete_by > later_on)
);

create table if not exists public.after_game_answers (
  session_id text  not null references public.after_game_sessions (id) on delete cascade,
  person     text  not null,           -- the HMAC above
  same_day   jsonb,
  did        text  check (did in ('yes', 'part', 'not_yet', 'no')),
  later      text,
  primary key (session_id, person)
);

alter table public.after_game_sessions enable row level security;
alter table public.after_game_answers enable row level security;
revoke all on public.after_game_sessions from anon, authenticated;
revoke all on public.after_game_answers from anon, authenticated;
