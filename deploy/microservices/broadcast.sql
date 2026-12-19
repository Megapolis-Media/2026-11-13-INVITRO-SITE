BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invitro_broadcast') THEN
    CREATE ROLE invitro_broadcast NOLOGIN;
  END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO invitro_broadcast;
GRANT SELECT, INSERT, UPDATE (delivery, attempted) ON public.broadcast_posts TO invitro_broadcast;
GRANT SELECT, INSERT ON public.messages TO invitro_broadcast;
GRANT SELECT (id, first, last, position, agglomeration) ON public.participants TO invitro_broadcast;
GRANT SELECT (id, "user", name, type, kind, consent, created) ON public.media TO invitro_broadcast;
CREATE INDEX IF NOT EXISTS broadcast_saved_created_idx ON public.broadcast_posts (created, id) WHERE state='saved';
CREATE INDEX IF NOT EXISTS messages_user_created_idx ON public.messages ("user", created);
COMMIT;
