-- Schema 11 back to 10 (#487, server/units_given.js): for going back to a server that sells units, which refuses a newer schema.
-- Stop the new server first, take a dump, then:   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f tools/db/undo_units_given.sql
-- (-1: one transaction.) Players keep every point, part, unit and look, also what was paid back and what a stop gave; `early` was never changed, so the
-- old server sells as before. What was published in /admin stays as it is: the old server drops the stops it does not know. The column `refunded` stays, with every unit a player has now:
-- the way forward again pays back only what is bought in between.
SELECT pg_advisory_xact_lock(333, hashtext(current_schema()));
DO $$ BEGIN IF (SELECT version FROM schema_version) <> 11 THEN RAISE EXCEPTION 'this is not schema 11'; END IF; END $$;
UPDATE players p SET refunded = jsonb_build_object('again', true, 'parts', coalesce(p.refunded->'parts', '0'),
  'units', (SELECT coalesce(jsonb_agg(o.id ORDER BY o.id), '[]') FROM owned o WHERE o.player = p.id AND o.what = 'unit'));
ALTER TABLE players ALTER COLUMN refunded DROP DEFAULT;
UPDATE schema_version SET version = 10;
