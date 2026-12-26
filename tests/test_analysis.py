"""Tests for the DuckDB analysis workflow."""

import json

from src.analysis import QUERY_FILES, connect_to_parquet, load_query, run_analyses


def test_duckdb_view_reads_parquet(valid_frame, tmp_path):
    parquet_path = tmp_path / "sample.parquet"
    valid_frame.to_parquet(parquet_path, index=False)

    connection = connect_to_parquet(parquet_path)
    try:
        row_count = connection.execute("SELECT COUNT(*) FROM maintenance").fetchone()[0]
    finally:
        connection.close()

    assert row_count == 3


def test_each_declared_query_is_readable():
    for filename in QUERY_FILES:
        assert load_query(filename).strip().endswith(";")


def test_run_analyses_writes_reviewable_reports(valid_frame, tmp_path):
    parquet_path = tmp_path / "sample.parquet"
    report_dir = tmp_path / "reports" / "tables"
    valid_frame.to_parquet(parquet_path, index=False)

    results = run_analyses(parquet_path, report_dir)
    summary = json.loads((report_dir.parent / "analysis_summary.json").read_text())

    assert set(results) == {filename.removesuffix(".sql") for filename in QUERY_FILES}
    assert summary["row_count"] == 3
    assert summary["machine_failures"] == 1
    assert (report_dir / "data_quality.csv").exists()
