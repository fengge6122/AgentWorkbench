"""Load, validate and convert the AI4I source data to Parquet."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from src.data_validation import ValidationReport, validate_dataset


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT_PATH = PROJECT_ROOT / "data" / "raw" / "ai4i2020.csv"
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "data" / "processed" / "ai4i2020.parquet"


def prepare_dataset(
    input_path: Path = DEFAULT_INPUT_PATH,
    output_path: Path = DEFAULT_OUTPUT_PATH,
    *,
    expected_rows: int | None = 10_000,
) -> ValidationReport:
    """Validate a source CSV and write an equivalent Parquet dataset."""
    frame = pd.read_csv(input_path)
    report = validate_dataset(frame, expected_rows=expected_rows)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_parquet(output_path, index=False)
    return report


def main() -> None:
    """Prepare the official dataset and display its validation summary."""
    report = prepare_dataset()
    print(json.dumps(report.to_dict(), indent=2))
    print(f"Wrote validated Parquet data to {DEFAULT_OUTPUT_PATH}")


if __name__ == "__main__":
    main()
