CREATE ROLE rehearsal_reader LOGIN PASSWORD 'rehearsal-reader-only'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT invitro_public_reader TO rehearsal_reader;
CREATE ROLE rehearsal_identity LOGIN PASSWORD 'rehearsal-identity-only'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT invitro_identity_reader TO rehearsal_identity;
