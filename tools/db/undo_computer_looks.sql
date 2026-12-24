-- Schema 13 back to 12 (#484, server/db.js): for going back to a server of before, which refuses a newer schema.
-- Stop the new server first, take a dump, then:   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f tools/db/undo_computer_looks.sql
-- (-1: one transaction.) The computer's people stay with their names, ranks and looks; what each had destroyed in its rank is gone, and begins anew on
-- the way forward again. Players lose nothing: their own count is in `players.counts`, which the old server writes back as it is.
SELECT pg_advisory_xact_lock(333, hashtext(current_schema()));
DO $$ BEGIN IF (SELECT version FROM schema_version) <> 13 THEN RAISE EXCEPTION 'this is not schema 13'; END IF; END $$;
ALTER TABLE computers DROP COLUMN look;
UPDATE schema_version SET version = 12;
