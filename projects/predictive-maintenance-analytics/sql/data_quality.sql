SELECT
    COUNT(*) AS row_count,
    COUNT(*) - COUNT(DISTINCT "UDI") AS duplicate_udi_count,
    COUNT(*) - COUNT(DISTINCT "Product ID") AS duplicate_product_id_count,
    COUNT(*) FILTER (
        WHERE
            "UDI" IS NULL
            OR "Product ID" IS NULL
            OR "Type" IS NULL
            OR "Air temperature [K]" IS NULL
            OR "Process temperature [K]" IS NULL
            OR "Rotational speed [rpm]" IS NULL
            OR "Torque [Nm]" IS NULL
            OR "Tool wear [min]" IS NULL
            OR "Machine failure" IS NULL
            OR "TWF" IS NULL
            OR "HDF" IS NULL
            OR "PWF" IS NULL
            OR "OSF" IS NULL
            OR "RNF" IS NULL
    ) AS rows_with_missing_values,
    COUNT(*) FILTER (
        WHERE "Tool wear [min]" < 0
    ) AS negative_tool_wear_count,
    COUNT(*) FILTER (
        WHERE "Machine failure" = 1
            AND ("TWF" + "HDF" + "PWF" + "OSF" + "RNF") = 0
    ) AS failure_without_recorded_mode,
    COUNT(*) FILTER (
        WHERE "Machine failure" = 0
            AND ("TWF" + "HDF" + "PWF" + "OSF" + "RNF") > 0
    ) AS recorded_mode_without_machine_failure
FROM maintenance;
