-- =============================================================================
-- Manueller RLS-Test (Schritt 11.1 des Plans / Akzeptanzkriterium 2).
-- Komplett im Supabase SQL-Editor ausführbar (kein psql nötig).
-- Simuliert zwei verschiedene authentifizierte User und prüft, dass User B
-- KEINE Daten aus dem Event von User A sieht. Läuft am Ende in ein ROLLBACK,
-- es bleiben also keine Testdaten zurück.
--
-- Erfolg = die letzte Ausgabe ist "ALLE RLS-CHECKS BESTANDEN".
-- Fehler = Exception mit Angabe, welcher Check gescheitert ist.
-- =============================================================================

begin;

do $$
declare
  v_a uuid := '11111111-1111-1111-1111-111111111111';
  v_b uuid := '22222222-2222-2222-2222-222222222222';
  v_event      events;
  v_participant uuid;
  v_challenge  uuid;
  v_code       text;
  n            int;
begin
  -- Zwei Fake-Auth-User (werden durch das ROLLBACK wieder entfernt)
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (v_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'rls-a@test.local', now(), now()),
         (v_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'rls-b@test.local', now(), now())
  on conflict (id) do nothing;

  -- ---------------------------------------------------------------------
  -- User A legt ein Event mit Daten an
  -- ---------------------------------------------------------------------
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_a, 'role', 'authenticated')::text, true);

  v_event := create_event('RLS-Testevent A');
  v_code  := v_event.join_code;

  insert into participants (event_id, display_name)
  values (v_event.id, 'Alice') returning id into v_participant;

  insert into challenges (event_id, title, metric, target_value, unit)
  values (v_event.id, '200 Dreier', 'hit_rate', 200, 'Treffer')
  returning id into v_challenge;

  insert into entries (challenge_id, participant_id, value, attempts)
  values (v_challenge, v_participant, 12, 40);

  select count(*) into n from events;
  if n <> 1 then raise exception 'FEHLER: A sieht % Events statt 1', n; end if;
  select count(*) into n from entries;
  if n <> 1 then raise exception 'FEHLER: A sieht % Entries statt 1', n; end if;
  select count(*) into n from challenge_progress;
  if n <> 1 then raise exception 'FEHLER: A sieht % View-Zeilen statt 1', n; end if;
  raise notice 'OK: User A sieht seine eigenen Daten.';

  -- ---------------------------------------------------------------------
  -- User B darf davon nichts sehen
  -- ---------------------------------------------------------------------
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_b, 'role', 'authenticated')::text, true);

  select count(*) into n from events;
  if n <> 0 then raise exception 'RLS-LECK: B sieht % fremde Events', n; end if;
  select count(*) into n from participants;
  if n <> 0 then raise exception 'RLS-LECK: B sieht % fremde Teilnehmer', n; end if;
  select count(*) into n from challenges;
  if n <> 0 then raise exception 'RLS-LECK: B sieht % fremde Challenges', n; end if;
  select count(*) into n from entries;
  if n <> 0 then raise exception 'RLS-LECK: B sieht % fremde Entries', n; end if;
  -- Der häufigste Fehler: Views ohne security_invoker umgehen die RLS.
  select count(*) into n from challenge_progress;
  if n <> 0 then raise exception 'RLS-LECK in View challenge_progress: % Zeilen', n; end if;
  select count(*) into n from participant_progress;
  if n <> 0 then raise exception 'RLS-LECK in View participant_progress: % Zeilen', n; end if;
  raise notice 'OK: User B sieht keine fremden Daten.';

  -- B darf auch nicht in fremde Challenges schreiben
  begin
    insert into entries (challenge_id, participant_id, value)
    values (v_challenge, v_participant, 99);
    raise exception 'RLS-LECK: B konnte in ein fremdes Event schreiben';
  exception when insufficient_privilege then
    raise notice 'OK: Schreibzugriff von B wurde blockiert.';
  end;

  -- ---------------------------------------------------------------------
  -- Nach dem Beitritt per Code sieht B alles
  -- ---------------------------------------------------------------------
  perform join_event(v_code);
  select count(*) into n from entries;
  if n <> 1 then raise exception 'FEHLER: B sieht nach Beitritt % Entries statt 1', n; end if;
  raise notice 'OK: Nach join_event sieht B die Event-Daten.';

  raise notice '=== ALLE RLS-CHECKS BESTANDEN ===';
end $$;

rollback;
