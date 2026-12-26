SELECT 'Tool wear failure' AS failure_mode, CAST(SUM("TWF") AS BIGINT) AS occurrence_count
FROM maintenance
UNION ALL
SELECT 'Heat dissipation failure', CAST(SUM("HDF") AS BIGINT)
FROM maintenance
UNION ALL
SELECT 'Power failure', CAST(SUM("PWF") AS BIGINT)
FROM maintenance
UNION ALL
SELECT 'Overstrain failure', CAST(SUM("OSF") AS BIGINT)
FROM maintenance
UNION ALL
SELECT 'Random failure', CAST(SUM("RNF") AS BIGINT)
FROM maintenance
ORDER BY occurrence_count DESC, failure_mode;
