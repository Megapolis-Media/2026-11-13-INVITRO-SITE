BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='invitro_support') THEN
    CREATE ROLE invitro_support NOLOGIN;
  END IF;
END
$$;
CREATE SCHEMA IF NOT EXISTS invitro_support;
REVOKE ALL ON SCHEMA invitro_support FROM PUBLIC;
GRANT USAGE ON SCHEMA invitro_support TO invitro_support;

-- Keep the existing buckets across a switch. Avoid serializing guest traffic with ticket issuance.
CREATE OR REPLACE FUNCTION invitro_support.consume(client_hash text, maximum int)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000);
  allowed boolean;
BEGIN
  IF client_hash IS NULL OR client_hash !~ '^[a-f0-9]{64}$' OR maximum IS NULL OR maximum NOT IN (12,20)
    THEN RETURN false; END IF;
  INSERT INTO public.support_guest_rate AS bucket(client,attempts,expires)
    VALUES(client_hash,1,now_ms+60000)
    ON CONFLICT(client) DO UPDATE SET
      attempts=CASE WHEN bucket.expires<=now_ms THEN 1 ELSE bucket.attempts+1 END,
      expires=CASE WHEN bucket.expires<=now_ms THEN now_ms+60000 ELSE bucket.expires END
    WHERE bucket.expires<=now_ms OR bucket.attempts<maximum
    RETURNING true INTO allowed;
  DELETE FROM public.support_guest_rate WHERE client IN (
    SELECT client FROM public.support_guest_rate WHERE expires<=now_ms
      ORDER BY expires LIMIT 32 FOR UPDATE SKIP LOCKED
  );
  RETURN coalesce(allowed,false);
END
$$;
REVOKE ALL ON FUNCTION invitro_support.consume(text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invitro_support.consume(text,int) TO invitro_support;
COMMIT;
