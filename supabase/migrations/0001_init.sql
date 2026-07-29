-- =============================================================================
-- Squad Challenges – Initiales Schema
-- Enthält: Enums, Tabellen, Views, Helper-Funktionen, RPCs, RLS-Policies,
--          Realtime-Publication.
-- Idempotent geschrieben, damit ein erneutes Ausführen nicht crasht.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
do $$ begin
  create type metric_type as enum (
    'cumulative','hit_rate','streak','per_person','duration','binary','checklist'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type challenge_status as enum ('active','completed','failed','archived');
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Tabellen
-- -----------------------------------------------------------------------------

-- Event = ein Wochenende / eine Gruppe
create table if not exists events (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  join_code     text not null unique,        -- 6-stellig, A-Z0-9, ohne 0/O/1/I
  starts_at     timestamptz,
  ends_at       timestamptz,
  created_at    timestamptz not null default now()
);

-- Teilnehmer (nicht zwingend an einen Auth-User gebunden)
create table if not exists participants (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  display_name  text not null,
  color         text not null default '#888888',  -- für Charts/Avatare
  avatar_emoji  text,
  auth_user_id  uuid references auth.users(id),   -- optional: Gerätezuordnung
  created_at    timestamptz not null default now()
);
create index if not exists participants_event_id_idx on participants(event_id);

-- Zuordnung: welcher Auth-User darf welches Event sehen
create table if not exists event_members (
  event_id       uuid not null references events(id) on delete cascade,
  auth_user_id   uuid not null references auth.users(id) on delete cascade,
  participant_id uuid references participants(id) on delete set null,
  joined_at      timestamptz not null default now(),
  primary key (event_id, auth_user_id)
);

-- Challenges
create table if not exists challenges (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  title         text not null,
  description   text,
  category      text,                         -- 'Sport','Gaming','Essen','Kreativ',...
  metric        metric_type not null,
  target_value  numeric,                      -- null bei 'binary'
  unit          text,                         -- 'Treffer','km','Sekunden','Pizzen'
  status        challenge_status not null default 'active',
  deadline      timestamptz,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists challenges_event_status_idx on challenges(event_id, status);

-- Nur für metric = 'checklist'
create table if not exists checklist_items (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null references challenges(id) on delete cascade,
  label         text not null,
  sort_order    int not null default 0
);
create index if not exists checklist_items_challenge_idx on checklist_items(challenge_id);

-- Alle Fortschritts-Einträge, für alle metric_types
create table if not exists entries (
  id                uuid primary key default gen_random_uuid(),
  challenge_id      uuid not null references challenges(id) on delete cascade,
  participant_id    uuid not null references participants(id) on delete cascade,
  value             numeric not null default 0,   -- Treffer / km / Sekunden / Serienlänge
  attempts          numeric,                      -- nur bei hit_rate
  checklist_item_id uuid references checklist_items(id) on delete cascade,
  note              text,
  photo_path        text,                         -- Supabase Storage Pfad
  occurred_at       timestamptz not null default now(),
  created_by        uuid references auth.users(id),
  created_at        timestamptz not null default now()
);
create index if not exists entries_challenge_idx on entries(challenge_id);
create index if not exists entries_challenge_participant_idx on entries(challenge_id, participant_id);

-- Ein Checklisten-Punkt kann nur einmal abgehakt werden (egal von wem).
create unique index if not exists entries_checklist_item_unique
  on entries(checklist_item_id) where checklist_item_id is not null;

-- -----------------------------------------------------------------------------
-- Views (Aggregate für Reporting / Ein-Roundtrip-Abfragen)
-- security_invoker = on ist zwingend, sonst umgehen die Views die RLS!
-- -----------------------------------------------------------------------------
create or replace view challenge_progress as
select
  c.id                             as challenge_id,
  c.event_id,
  c.metric,
  c.target_value,
  coalesce(sum(e.value), 0)        as total_value,
  coalesce(sum(e.attempts), 0)     as total_attempts,
  coalesce(max(e.value), 0)        as best_single,   -- relevant für 'streak'
  count(distinct e.participant_id) as contributors,
  max(e.occurred_at)               as last_activity
from challenges c
left join entries e on e.challenge_id = c.id
group by c.id;

create or replace view participant_progress as
select
  e.challenge_id,
  e.participant_id,
  sum(e.value)    as total_value,
  sum(e.attempts) as total_attempts,
  count(*)        as entry_count
from entries e
group by e.challenge_id, e.participant_id;

alter view challenge_progress   set (security_invoker = on);
alter view participant_progress set (security_invoker = on);

-- -----------------------------------------------------------------------------
-- Helper
-- -----------------------------------------------------------------------------
create or replace function is_event_member(p_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from event_members
    where event_id = p_event_id and auth_user_id = auth.uid()
  );
$$;

-- 6-stelliger Join-Code ohne verwechselbare Zeichen (0/O/1/I)
create or replace function generate_join_code()
returns text language plpgsql set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_try  int := 0;
begin
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from events where join_code = v_code);
    v_try := v_try + 1;
    if v_try > 50 then
      raise exception 'join_code_generation_failed';
    end if;
  end loop;
  return v_code;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPCs
-- -----------------------------------------------------------------------------

-- Event anlegen. security definer, weil der Ersteller vor dem Insert noch kein
-- Mitglied ist und die RETURNING-Zeile sonst an der SELECT-Policy scheitert.
create or replace function create_event(
  p_name      text,
  p_starts_at timestamptz default null,
  p_ends_at   timestamptz default null
)
returns events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event events;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'name_required';
  end if;

  insert into events (name, join_code, starts_at, ends_at)
  values (trim(p_name), generate_join_code(), p_starts_at, p_ends_at)
  returning * into v_event;

  insert into event_members (event_id, auth_user_id)
  values (v_event.id, auth.uid())
  on conflict (event_id, auth_user_id) do nothing;

  return v_event;
end;
$$;

-- Beitritt per Code. security definer, weil der Nutzer vor dem Beitritt keine
-- Leserechte auf events hat und der Code sonst nicht auflösbar wäre.
create or replace function join_event(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select id into v_event_id
  from events
  where join_code = upper(trim(p_code));

  if v_event_id is null then
    raise exception 'invalid_code';
  end if;

  insert into event_members (event_id, auth_user_id)
  values (v_event_id, auth.uid())
  on conflict (event_id, auth_user_id) do nothing;

  return v_event_id;
end;
$$;

-- Welche Events kennt dieses Gerät? (für "zuletzt benutzt"-Liste im Onboarding)
create or replace function my_events()
returns table (
  id uuid, name text, join_code text,
  starts_at timestamptz, ends_at timestamptz,
  participant_id uuid, joined_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select e.id, e.name, e.join_code, e.starts_at, e.ends_at, m.participant_id, m.joined_at
  from event_members m
  join events e on e.id = m.event_id
  where m.auth_user_id = auth.uid()
  order by m.joined_at desc;
$$;

-- Teilnehmer-Identität dieses Geräts setzen ("Wer bist du?")
create or replace function claim_participant(p_event_id uuid, p_participant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_event_member(p_event_id) then
    raise exception 'not_a_member';
  end if;
  if not exists (
    select 1 from participants
    where id = p_participant_id and event_id = p_event_id
  ) then
    raise exception 'participant_not_in_event';
  end if;

  update event_members
     set participant_id = p_participant_id
   where event_id = p_event_id and auth_user_id = auth.uid();

  update participants
     set auth_user_id = auth.uid()
   where id = p_participant_id;
end;
$$;

grant execute on function create_event(text, timestamptz, timestamptz) to anon, authenticated;
grant execute on function join_event(text)                             to anon, authenticated;
grant execute on function my_events()                                  to anon, authenticated;
grant execute on function claim_participant(uuid, uuid)                to anon, authenticated;
grant execute on function is_event_member(uuid)                        to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table events           enable row level security;
alter table participants     enable row level security;
alter table event_members    enable row level security;
alter table challenges       enable row level security;
alter table checklist_items  enable row level security;
alter table entries          enable row level security;

drop policy if exists "members read event"              on events;
drop policy if exists "anyone create event"             on events;
drop policy if exists "members update event"            on events;
drop policy if exists "read own memberships"            on event_members;
drop policy if exists "update own membership"           on event_members;
drop policy if exists "members full access participants" on participants;
drop policy if exists "members full access challenges"  on challenges;
drop policy if exists "members access checklist"        on checklist_items;
drop policy if exists "members access entries"          on entries;

-- events
create policy "members read event" on events
  for select using (is_event_member(id));
create policy "anyone create event" on events
  for insert with check (auth.uid() is not null);
create policy "members update event" on events
  for update using (is_event_member(id)) with check (is_event_member(id));

-- event_members
create policy "read own memberships" on event_members
  for select using (auth_user_id = auth.uid() or is_event_member(event_id));
create policy "update own membership" on event_members
  for update using (auth_user_id = auth.uid()) with check (auth_user_id = auth.uid());

-- participants / challenges / checklist_items
create policy "members full access participants" on participants
  for all using (is_event_member(event_id)) with check (is_event_member(event_id));
create policy "members full access challenges" on challenges
  for all using (is_event_member(event_id)) with check (is_event_member(event_id));
create policy "members access checklist" on checklist_items
  for all using (
    exists (select 1 from challenges c where c.id = challenge_id and is_event_member(c.event_id))
  ) with check (
    exists (select 1 from challenges c where c.id = challenge_id and is_event_member(c.event_id))
  );

-- entries
create policy "members access entries" on entries
  for all using (
    exists (select 1 from challenges c where c.id = challenge_id and is_event_member(c.event_id))
  ) with check (
    exists (select 1 from challenges c where c.id = challenge_id and is_event_member(c.event_id))
  );

-- -----------------------------------------------------------------------------
-- Realtime
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['entries','challenges','participants','checklist_items'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
