-- Schema 10 back to 9 (#452, server/ranks_15.js): for going back to a server of the ten ranks, which refuses a newer schema.
-- Stop the new server first, take a dump, then:   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f tools/db/undo_ranks_15.sql
-- (-1: one transaction.) Ranks go back to 1..10 (a new rank to the one below it), what /admin had published comes back, what was published on the road
-- goes. Players keep every point, part, unit and look. The new columns of `players` stay: the old server does not read them, and with
-- them the way forward again pays nobody twice.
SELECT pg_advisory_xact_lock(333, hashtext(current_schema()));
DO $$ BEGIN IF (SELECT version FROM schema_version) <> 10 THEN RAISE EXCEPTION 'this is not schema 10'; END IF; END $$;
CREATE FUNCTION ranks_ten(v jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT CASE WHEN jsonb_typeof(v) = 'number' AND v::numeric BETWEEN 1 AND 15 THEN to_jsonb(('{1,1,2,3,3,4,5,6,6,7,8,8,9,9,10}'::int[])[v::numeric::int]) ELSE v END $$;
UPDATE computers SET rank = ranks_ten(to_jsonb(rank))::int;
UPDATE results SET result = coalesce(jsonb_set(result, '{foe,rank}', ranks_ten(result->'foe'->'rank'), false), result);
UPDATE results SET rewards = coalesce(jsonb_set(rewards, '{before,rank}', ranks_ten(rewards->'before'->'rank'), false), rewards) WHERE jsonb_typeof(rewards) = 'object';
UPDATE results SET rewards = coalesce(jsonb_set(rewards, '{after,rank}', ranks_ten(rewards->'after'->'rank'), false), rewards) WHERE jsonb_typeof(rewards) = 'object';
UPDATE results SET rewards = jsonb_set(rewards, '{ranks}', (SELECT coalesce(jsonb_agg(ranks_ten(e.v) ORDER BY e.n) FILTER (WHERE e.v NOT IN ('2', '5', '9', '12', '14')), '[]')
  FROM jsonb_array_elements(rewards->'ranks') WITH ORDINALITY AS e (v, n))) WHERE jsonb_typeof(rewards->'ranks') = 'array';
DROP FUNCTION ranks_ten(jsonb);
DELETE FROM published WHERE kind = 'progress' AND ten IS NULL;
UPDATE published SET diff = ten WHERE kind = 'progress';
ALTER TABLE published DROP COLUMN ten;
UPDATE schema_version SET version = 9;
