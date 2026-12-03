CREATE TABLE cancelled_tickets (
    id INTEGER PRIMARY KEY NOT NULL,
    created INTEGER NOT NULL
);
--> statement-breakpoint
-- The control panel saves the overlay and event configuration with INSERT ... ON CONFLICT.
-- Recheck these writes in SQLite if a reset completed after the operator's lookup.
CREATE TRIGGER overlay_no_cancelled_ticket
BEFORE INSERT ON overlay_state
WHEN NEW.visible=1 AND NEW.ticket IN (SELECT id FROM cancelled_tickets)
BEGIN
    SELECT RAISE(ABORT, 'ticket_cancelled');
END;
--> statement-breakpoint
CREATE TRIGGER winners_no_cancelled_ticket
BEFORE INSERT ON event_control
WHEN EXISTS (
    SELECT 1 FROM cancelled_tickets WHERE id IN (
        SELECT json_extract(value,'$.ticket') FROM json_each(NEW.draft,'$.winners')
        UNION ALL
        SELECT json_extract(value,'$.ticket') FROM json_each(NEW.published,'$.winners')
    )
)
BEGIN
    SELECT RAISE(ABORT, 'ticket_cancelled');
END;
