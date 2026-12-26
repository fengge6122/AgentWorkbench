"""Run reproducible DuckDB analyses against the validated Parquet dataset."""

from __future__ import annotations

import json
from pathlib import Path

import duckdb
import pandas as pd

from src.preprocessing import DEFAULT_OUTPUT_PATH, PROJECT_ROOT


SQL_DIR = PROJECT_ROOT / "sql"
DEFAULT_REPORT_DIR = PROJECT_ROOT / "reports" / "tables"
QUERY_FILES = (
    "data_quality.sql",
    "target_summary.sql",
    "failure_modes.sql",
    "type_summary.sql",
    "feature_by_target.sql",
)


def connect_to_parquet(
    parquet_path: Path = DEFAULT_OUTPUT_PATH,
) -> duckdb.DuckDBPyConnection:
    """Create an in-memory DuckDB view over a Parquet file."""
    if not parquet_path.exists():
        raise FileNotFoundError(
            f"Validated Parquet data not found at {parquet_path}. "
            "Run `python -m src.preprocessing` first."
        )

    connection = duckdb.connect(database=":memory:")
    portable_path = parquet_path.resolve().as_posix().replace("'", "''")
    connection.execute(
        f"CREATE VIEW maintenance AS SELECT * FROM read_parquet('{portable_path}')"
    )
    return connection


def load_query(filename: str, sql_dir: Path = SQL_DIR) -> str:
    """Read a named SQL query from the repository."""
    if filename not in QUERY_FILES:
        raise ValueError(f"Unknown analysis query: {filename}")
    return (sql_dir / filename).read_text(encoding="utf-8")


def run_analyses(
    parquet_path: Path = DEFAULT_OUTPUT_PATH,
    report_dir: Path = DEFAULT_REPORT_DIR,
    sql_dir: Path = SQL_DIR,
) -> dict[str, pd.DataFrame]:
    """Execute every reviewed query and save its result as a CSV table."""
    report_dir.mkdir(parents=True, exist_ok=True)
    results: dict[str, pd.DataFrame] = {}

    connection = connect_to_parquet(parquet_path)
    try:
        for filename in QUERY_FILES:
            query_name = Path(filename).stem
            result = connection.execute(load_query(filename, sql_dir)).fetchdf()
            result.to_csv(report_dir / f"{query_name}.csv", index=False)
            results[query_name] = result
    finally:
        connection.close()

    summary = build_summary(results)
    (report_dir.parent / "analysis_summary.json").write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8"
    )
    return results


def build_summary(results: dict[str, pd.DataFrame]) -> dict[str, object]:
    """Build a small machine-readable summary from the SQL result tables."""
    quality = results["data_quality"].iloc[0]
    target = results["target_summary"].set_index("machine_failure")
    types = results["type_summary"]
    highest_rate = types.loc[types["failure_rate_percentage"].idxmax()]

    return {
        "row_count": int(quality["row_count"]),
        "machine_failures": int(target.loc[1, "observation_count"]),
        "machine_failure_rate_percentage": float(target.loc[1, "percentage"]),
        "failure_without_recorded_mode": int(
            quality["failure_without_recorded_mode"]
        ),
        "recorded_mode_without_machine_failure": int(
            quality["recorded_mode_without_machine_failure"]
        ),
        "highest_observed_failure_rate_product_type": str(
            highest_rate["product_type"]
        ),
        "highest_observed_failure_rate_percentage": float(
            highest_rate["failure_rate_percentage"]
        ),
    }


def main() -> None:
    """Run the SQL analysis suite and print the generated report locations."""
    results = run_analyses()
    print(f"Generated {len(results)} analysis tables in {DEFAULT_REPORT_DIR}")
    for name, result in results.items():
        print(f"- {name}: {len(result)} row(s)")


if __name__ == "__main__":
    main()
