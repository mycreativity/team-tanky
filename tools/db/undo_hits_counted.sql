-- Schema 12 back to 11 (#496, server/hits_counted.js): for going back to a server of before, which refuses a newer schema.
-- Stop the new server first, take a dump, then:   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f tools/db/undo_hits_counted.sql
-- (-1: one transaction.) The numbers in `players.counts` stay: the old server writes them back as they are and counts nothing on top. So the
-- way forward again does not fill them a second time, and the battles played in between are not in `hits`, `hitsTaken` and `built`.
SELECT pg_advisory_xact_lock(333, hashtext(current_schema()));
DO $$ BEGIN IF (SELECT version FROM schema_version) <> 12 THEN RAISE EXCEPTION 'this is not schema 12'; END IF; END $$;
UPDATE schema_version SET version = 11;
