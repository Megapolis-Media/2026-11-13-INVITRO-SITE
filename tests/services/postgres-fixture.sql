CREATE TABLE event_control (
  id integer PRIMARY KEY,
  draft text NOT NULL,
  published text NOT NULL,
  revision bigint NOT NULL
);
CREATE TABLE lottery_settings (id integer PRIMARY KEY, open bigint NOT NULL, groups bigint NOT NULL);
CREATE TABLE tickets (id bigint PRIMARY KEY, kind text NOT NULL, "user" text NOT NULL);
CREATE TABLE cancelled_tickets (id bigint PRIMARY KEY);
CREATE TABLE metrika_settings (
  id integer PRIMARY KEY,
  counter_id text NOT NULL,
  enabled bigint NOT NULL,
  webvisor bigint NOT NULL
);
CREATE TABLE participants (
  id text PRIMARY KEY, email text NOT NULL, first text NOT NULL, last text NOT NULL,
  position text NOT NULL, agglomeration text NOT NULL
);
CREATE TABLE sessions (hash text PRIMARY KEY, "user" text NOT NULL, expires bigint NOT NULL);

INSERT INTO lottery_settings VALUES (1, 1, 2);
INSERT INTO tickets VALUES (112, 'registration', 'fixture-1'), (113, 'activity', 'fixture-1'), (1, 'registration', 'fixture-2');
INSERT INTO cancelled_tickets VALUES (114), (2);
INSERT INTO participants VALUES ('fixture-1', 'fixture@example.invalid', 'Тест', 'Участник', '', 'Тестовый регион');
INSERT INTO sessions VALUES
  (repeat('1', 64), 'fixture-1', (extract(epoch FROM statement_timestamp()) * 1000)::bigint + 86400000),
  (repeat('2', 64), 'fixture-1', 1);
INSERT INTO metrika_settings VALUES (1, '12345678', 1, 1);
