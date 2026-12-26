SELECT
    "Machine failure" AS machine_failure,
    COUNT(*) AS observation_count,
    ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 2) AS percentage
FROM maintenance
GROUP BY "Machine failure"
ORDER BY "Machine failure";
