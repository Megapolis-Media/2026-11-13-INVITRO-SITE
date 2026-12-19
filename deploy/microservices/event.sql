BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invitro_event') THEN
    CREATE ROLE invitro_event NOLOGIN;
  END IF;
  -- The compatibility schema must guard the interval between a draw lookup and a write.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.overlay_state'::regclass
                 AND tgname = 'overlay_no_cancelled_ticket' AND tgenabled IN ('O','A'))
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.event_control'::regclass
                    AND tgname = 'winners_no_cancelled_ticket' AND tgenabled IN ('O','A')) THEN
    RAISE EXCEPTION 'Missing registration reset guards on event tables';
  END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO invitro_event;
GRANT SELECT, INSERT, UPDATE ON public.event_control, public.overlay_state, public.metrika_settings TO invitro_event;
GRANT SELECT, INSERT ON public.event_audit TO invitro_event;
-- Existing invoker-rights triggers read only retired numbers, never the active registry.
GRANT SELECT (id) ON public.cancelled_tickets TO invitro_event;
COMMIT;
