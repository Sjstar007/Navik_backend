-- Run before and after the migration against a restored project.
-- Use the same session timezone and a quiescent dataset for exact comparison.
-- The fingerprints omit the new nullable links and contain no raw records.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';

SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
       rolled_back_at IS NOT NULL AS rolled_back
FROM public._prisma_migrations
ORDER BY started_at, migration_name;

WITH fingerprints AS (
  SELECT 'authorities' AS relation, count(*) AS rows,
         md5(coalesce(string_agg(md5(to_jsonb(a)::text), '' ORDER BY a.id), '')) AS fingerprint
  FROM public.authorities a
  UNION ALL
  SELECT 'opportunities', count(*),
         md5(coalesce(string_agg(md5((to_jsonb(o) - 'exam_id')::text), '' ORDER BY o.id), ''))
  FROM public.opportunities o
  UNION ALL
  SELECT 'previous_year_papers', count(*),
         md5(coalesce(string_agg(md5((to_jsonb(p) - 'exam_id')::text), '' ORDER BY p.id), ''))
  FROM public.previous_year_papers p
)
SELECT relation, rows, fingerprint FROM fingerprints ORDER BY relation;

SELECT publication_status, lifecycle_status, confidence_status,
       archived_at IS NOT NULL AS archived, count(*) AS rows
FROM public.opportunities
GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;

COMMIT;
