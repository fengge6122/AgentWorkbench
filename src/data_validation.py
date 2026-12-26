"""Validation rules for the synthetic AI4I 2020 dataset."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

import numpy as np
import pandas as pd


IDENTIFIER_COLUMNS = ("UDI", "Product ID")
MEASUREMENT_COLUMNS = (
    "Air temperature [K]",
    "Process temperature [K]",
    "Rotational speed [rpm]",
    "Torque [Nm]",
    "Tool wear [min]",
)
FAILURE_MODE_COLUMNS = ("TWF", "HDF", "PWF", "OSF", "RNF")
TARGET_COLUMN = "Machine failure"
REQUIRED_COLUMNS = (
    *IDENTIFIER_COLUMNS,
    "Type",
    *MEASUREMENT_COLUMNS,
    TARGET_COLUMN,
    *FAILURE_MODE_COLUMNS,
)


class DatasetValidationError(ValueError):
    """Raised when the dataset fails one or more required validation rules."""


@dataclass(frozen=True)
class ValidationReport:
    """Concise facts retained after validation succeeds."""

    row_count: int
    column_count: int
    machine_failures: int
    machine_failure_rate: float
    failure_without_recorded_mode: int
    recorded_mode_without_machine_failure: int

    def to_dict(self) -> dict[str, Any]:
        """Return a JSON-serialisable representation of the report."""
        return asdict(self)


def validate_dataset(
    frame: pd.DataFrame, *, expected_rows: int | None = None
) -> ValidationReport:
    """Validate the AI4I schema and return descriptive target checks.

    Target-label relationships are reported, not treated as invalid data. This
    preserves the published dataset and makes potential label inconsistencies
    visible for later analysis.
    """
    issues: list[str] = []

    missing_columns = [column for column in REQUIRED_COLUMNS if column not in frame]
    unexpected_columns = [
        column for column in frame.columns if column not in REQUIRED_COLUMNS
    ]
    if missing_columns:
        issues.append(f"missing required columns: {missing_columns}")
    if unexpected_columns:
        issues.append(f"unexpected columns: {unexpected_columns}")
    if issues:
        raise DatasetValidationError("; ".join(issues))

    if expected_rows is not None and len(frame) != expected_rows:
        issues.append(f"expected {expected_rows} rows, found {len(frame)}")

    missing_values = frame.loc[:, REQUIRED_COLUMNS].isna().sum()
    columns_with_missing = missing_values[missing_values > 0].to_dict()
    if columns_with_missing:
        issues.append(f"missing values found: {columns_with_missing}")

    for identifier in IDENTIFIER_COLUMNS:
        duplicate_count = int(frame[identifier].duplicated().sum())
        if duplicate_count:
            issues.append(f"{identifier} contains {duplicate_count} duplicate values")

    invalid_types = sorted(set(frame["Type"].dropna()) - {"L", "M", "H"})
    if invalid_types:
        issues.append(f"Type contains unsupported categories: {invalid_types}")

    numeric_columns = (*MEASUREMENT_COLUMNS, TARGET_COLUMN, *FAILURE_MODE_COLUMNS)
    non_numeric_columns = [
        column
        for column in numeric_columns
        if not pd.api.types.is_numeric_dtype(frame[column])
    ]
    if non_numeric_columns:
        issues.append(f"expected numeric columns: {non_numeric_columns}")
    else:
        numeric_values = frame.loc[:, numeric_columns].to_numpy(dtype=float)
        if not np.isfinite(numeric_values).all():
            issues.append("numeric columns contain infinite values")

    if pd.api.types.is_numeric_dtype(frame["Tool wear [min]"]):
        negative_tool_wear = int((frame["Tool wear [min]"] < 0).sum())
        if negative_tool_wear:
            issues.append(f"Tool wear [min] has {negative_tool_wear} negative values")

    for target in (TARGET_COLUMN, *FAILURE_MODE_COLUMNS):
        invalid_values = sorted(set(frame[target].dropna()) - {0, 1})
        if invalid_values:
            issues.append(f"{target} contains non-binary values: {invalid_values}")

    if issues:
        raise DatasetValidationError("; ".join(issues))

    mode_count = frame.loc[:, FAILURE_MODE_COLUMNS].sum(axis=1)
    failure_without_mode = int(((frame[TARGET_COLUMN] == 1) & (mode_count == 0)).sum())
    mode_without_failure = int(((frame[TARGET_COLUMN] == 0) & (mode_count > 0)).sum())
    machine_failures = int(frame[TARGET_COLUMN].sum())

    return ValidationReport(
        row_count=len(frame),
        column_count=len(frame.columns),
        machine_failures=machine_failures,
        machine_failure_rate=machine_failures / len(frame) if len(frame) else 0.0,
        failure_without_recorded_mode=failure_without_mode,
        recorded_mode_without_machine_failure=mode_without_failure,
    )
