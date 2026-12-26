SELECT
    "Machine failure" AS machine_failure,
    COUNT(*) AS observation_count,
    ROUND(AVG("Air temperature [K]"), 2) AS mean_air_temperature_k,
    ROUND(AVG("Process temperature [K]"), 2) AS mean_process_temperature_k,
    ROUND(AVG("Rotational speed [rpm]"), 2) AS mean_rotational_speed_rpm,
    ROUND(AVG("Torque [Nm]"), 2) AS mean_torque_nm,
    ROUND(AVG("Tool wear [min]"), 2) AS mean_tool_wear_min
FROM maintenance
GROUP BY "Machine failure"
ORDER BY "Machine failure";
