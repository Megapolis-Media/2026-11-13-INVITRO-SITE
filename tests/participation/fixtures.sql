CREATE ROLE rehearsal_participation LOGIN PASSWORD 'rehearsal-participation-only'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT invitro_participation TO rehearsal_participation;
INSERT INTO public.lottery_settings (id, open, groups, updated) VALUES (1, 0, 3, 0);
