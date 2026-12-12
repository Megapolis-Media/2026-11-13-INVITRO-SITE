CREATE TABLE metrika_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    counter_id TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    webvisor INTEGER NOT NULL CHECK (webvisor IN (0, 1))
);
