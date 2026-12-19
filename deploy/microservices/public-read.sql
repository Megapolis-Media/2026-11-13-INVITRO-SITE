BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invitro_public_reader') THEN
    CREATE ROLE invitro_public_reader NOLOGIN;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS invitro_public;
REVOKE ALL ON SCHEMA invitro_public FROM PUBLIC;

CREATE OR REPLACE VIEW invitro_public.event_snapshot AS
SELECT published, revision
  FROM public.event_control
 WHERE id = 1;

CREATE OR REPLACE VIEW invitro_public.lottery_snapshot AS
WITH settings AS (
  SELECT COALESCE(s.groups, 13) AS groups, COALESCE(s.open, 0) <> 0 AS registration_open
    FROM (VALUES (1)) AS defaults(id)
    LEFT JOIN public.lottery_settings AS s USING (id)
)
SELECT stats.tickets AS registered_tickets,
       stats.participants AS registered_participants,
       settings.groups * 729 - retired.count + stats.legacy AS total_tickets,
       settings.registration_open
  FROM settings
 CROSS JOIN LATERAL (
   SELECT count(*) AS tickets,
          count(*) FILTER (WHERE kind = 'registration') AS participants,
          count(*) FILTER (WHERE NOT (
            id BETWEEN 1 AND settings.groups * 1000
            AND (id - 1) % 10 <> 0
            AND (id - 1) / 10 % 10 <> 0
            AND (id - 1) / 100 % 10 <> 0
          )) AS legacy
     FROM public.tickets
 ) AS stats
 CROSS JOIN LATERAL (
   SELECT count(*) AS count
     FROM public.cancelled_tickets
    WHERE id BETWEEN 1 AND settings.groups * 1000
      AND (id - 1) % 10 <> 0
      AND (id - 1) / 10 % 10 <> 0
      AND (id - 1) / 100 % 10 <> 0
 ) AS retired;

CREATE OR REPLACE VIEW invitro_public.metrika_snapshot AS
SELECT counter_id, enabled = 1 AS enabled, webvisor = 1 AS webvisor
  FROM public.metrika_settings
 WHERE id = 1;

REVOKE ALL ON ALL TABLES IN SCHEMA invitro_public FROM PUBLIC;
GRANT USAGE ON SCHEMA invitro_public TO invitro_public_reader;
GRANT SELECT ON invitro_public.event_snapshot, invitro_public.lottery_snapshot, invitro_public.metrika_snapshot
  TO invitro_public_reader;

COMMIT;
