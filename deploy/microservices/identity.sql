BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invitro_identity_reader') THEN
    CREATE ROLE invitro_identity_reader NOLOGIN;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS invitro_identity;
REVOKE ALL ON SCHEMA invitro_identity FROM PUBLIC;

CREATE OR REPLACE FUNCTION invitro_identity.find_profile(session_digest text)
RETURNS TABLE (id text, email text, first text, last text, "position" text, agglomeration text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT p.id::text, p.email::text, p.first::text, p.last::text, p.position::text, p.agglomeration::text
    FROM public.sessions AS s
    JOIN public.participants AS p ON p.id = s."user"
   WHERE s.hash = session_digest
     AND s.expires > extract(epoch FROM statement_timestamp()) * 1000
$$;

REVOKE ALL ON FUNCTION invitro_identity.find_profile(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA invitro_identity TO invitro_identity_reader;
GRANT EXECUTE ON FUNCTION invitro_identity.find_profile(text) TO invitro_identity_reader;

COMMIT;
