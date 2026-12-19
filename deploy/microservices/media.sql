BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invitro_media') THEN
    CREATE ROLE invitro_media NOLOGIN;
  END IF;
END
$$;
CREATE SCHEMA IF NOT EXISTS invitro_media;
REVOKE ALL ON SCHEMA invitro_media FROM PUBLIC;
GRANT USAGE ON SCHEMA public, invitro_media TO invitro_media;
GRANT SELECT, INSERT, DELETE ON public.media, public.media_upload_usage TO invitro_media;

CREATE TABLE IF NOT EXISTS invitro_media.objects (
  key text PRIMARY KEY CHECK (key <> ''),
  size bigint NOT NULL CHECK (size > 0),
  mime text NOT NULL
);
CREATE TABLE IF NOT EXISTS invitro_media.chunks (
  key text REFERENCES invitro_media.objects ON DELETE CASCADE,
  part integer NOT NULL CHECK (part >= 0),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 262144),
  PRIMARY KEY (key, part)
);
GRANT SELECT, INSERT, DELETE ON invitro_media.objects TO invitro_media;
GRANT SELECT, INSERT ON invitro_media.chunks TO invitro_media;

CREATE OR REPLACE FUNCTION invitro_media.greeting_status(post_id text, owner_id text, created_at bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  prior record;
BEGIN
  SELECT "user", state INTO prior FROM public.broadcast_posts WHERE id=post_id;
  IF FOUND THEN
    IF prior."user" = owner_id AND prior.state = 'saved' THEN RETURN 'existing'; END IF;
    RETURN 'conflict';
  END IF;
  IF (SELECT count(*) FROM public.broadcast_posts
      WHERE "user"=owner_id AND created > created_at-3600000) >= 5 THEN RETURN 'limited'; END IF;
  RETURN 'available';
END
$$;
REVOKE ALL ON FUNCTION invitro_media.greeting_status(text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invitro_media.greeting_status(text,text,bigint) TO invitro_media;

-- Only the attachment path may add a greeting. No direct access to other posts or recipients.
CREATE OR REPLACE FUNCTION invitro_media.greeting(post_id text, owner_id text, file_id text,
  sender text, job text, region text, audience text, message text, fingerprint text, created_at bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  status text;
BEGIN
  PERFORM pg_advisory_xact_lock(62722061);
  status := invitro_media.greeting_status(post_id, owner_id, created_at);
  IF status <> 'available' THEN RETURN status; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.media WHERE id=file_id AND "user"=owner_id AND kind='greeting'
     AND consent=1 AND key='broadcast/' || post_id || '/' || file_id) THEN RETURN 'conflict'; END IF;
  INSERT INTO public.broadcast_posts
    (id,"user",kind,sender_name,position,agglomeration,recipient,recipient_email,body,template,track,
     ip,state,delivery,created,attempted,media_id)
    VALUES(post_id,owner_id,'greeting',sender,job,region,audience,'',message,'','',
      fingerprint,'saved','editor',created_at,0,file_id);
  RETURN 'posted';
END
$$;
REVOKE ALL ON FUNCTION invitro_media.greeting(text,text,text,text,text,text,text,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invitro_media.greeting(text,text,text,text,text,text,text,text,text,bigint) TO invitro_media;
COMMIT;
