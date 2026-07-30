-- =============================================================================
-- Zeitraum pro Eintrag.
--
-- Bisher hielt `occurred_at` nur einen Zeitpunkt fest. Für Einträge wie
-- "von 10:15 bis 11:00 50 Dreier geworfen" braucht es einen Beginn:
--   started_at  = Beginn des Zeitraums (optional)
--   occurred_at = Ende bzw. Zeitpunkt des Eintrags (wie bisher)
--
-- Bestandsdaten bleiben gültig: started_at ist null, der Eintrag gilt dann
-- weiterhin als punktuell.
-- =============================================================================

alter table entries add column if not exists started_at timestamptz;

comment on column entries.started_at is
  'Beginn des Zeitraums. Null = punktueller Eintrag; occurred_at ist dann der Zeitpunkt.';
comment on column entries.occurred_at is
  'Ende des Zeitraums bzw. Zeitpunkt des Eintrags.';

-- Ende darf nicht vor dem Beginn liegen.
do $$ begin
  alter table entries add constraint entries_timespan_valid
    check (started_at is null or started_at <= occurred_at);
exception when duplicate_object then null; end $$;
