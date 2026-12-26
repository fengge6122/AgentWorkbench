SELECT
    "Type" AS product_type,
    COUNT(*) AS observation_count,
    CAST(SUM("Machine failure") AS BIGINT) AS machine_failures,
    ROUND(100.0 * AVG("Machine failure"), 2) AS failure_rate_percentage,
    ROUND(AVG("Air temperature [K]"), 2) AS mean_air_temperature_k,
    ROUND(AVG("Process temperature [K]"), 2) AS mean_process_temperature_k,
    ROUND(AVG("Rotational speed [rpm]"), 2) AS mean_rotational_speed_rpm,
    ROUND(AVG("Torque [Nm]"), 2) AS mean_torque_nm,
    ROUND(AVG("Tool wear [min]"), 2) AS mean_tool_wear_min
FROM maintenance
GROUP BY "Type"
ORDER BY product_type;
