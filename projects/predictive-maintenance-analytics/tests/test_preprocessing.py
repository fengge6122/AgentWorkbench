"""Tests for reproducible source-data preparation."""

import pandas as pd

from src.preprocessing import prepare_dataset


def test_prepare_dataset_writes_equivalent_parquet(valid_frame, tmp_path):
    input_path = tmp_path / "source.csv"
    output_path = tmp_path / "processed.parquet"
    valid_frame.to_csv(input_path, index=False)

    report = prepare_dataset(input_path, output_path, expected_rows=3)
    processed = pd.read_parquet(output_path)

    assert report.row_count == 3
    assert output_path.exists()
    pd.testing.assert_frame_equal(processed, valid_frame)
