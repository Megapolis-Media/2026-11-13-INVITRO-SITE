BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invitro_participation') THEN
    CREATE ROLE invitro_participation NOLOGIN;
  END IF;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.codes, public.ticket_mail, public.game_rounds, public.challenges TO invitro_participation;
GRANT SELECT, INSERT, UPDATE ON public.participants TO invitro_participation;
GRANT SELECT, INSERT, DELETE ON public.sessions, public.tickets, public.game_completions TO invitro_participation;
GRANT SELECT, DELETE ON public.achievements TO invitro_participation;
GRANT SELECT, INSERT ON public.cancelled_tickets TO invitro_participation;
GRANT SELECT ON public.lottery_settings, public.overlay_state, public.event_control TO invitro_participation;
GRANT SELECT (id, "user", name, type, kind, size, created) ON public.media TO invitro_participation;
GRANT INSERT, UPDATE ON public.lottery_settings TO invitro_participation;
GRANT INSERT ON public.event_audit TO invitro_participation;
GRANT USAGE ON SEQUENCE public.game_rounds_rowid_seq TO invitro_participation;

COMMIT;
