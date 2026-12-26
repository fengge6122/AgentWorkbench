"""Unit tests for the AI4I validation rules."""

import pytest

from src.data_validation import DatasetValidationError, validate_dataset


def test_valid_dataset_returns_summary(valid_frame):
    report = validate_dataset(valid_frame, expected_rows=3)

    assert report.row_count == 3
    assert report.machine_failures == 1
    assert report.machine_failure_rate == pytest.approx(1 / 3)
    assert report.failure_without_recorded_mode == 0
    assert report.recorded_mode_without_machine_failure == 1


def test_missing_required_column_is_rejected(valid_frame):
    invalid_frame = valid_frame.drop(columns="Torque [Nm]")

    with pytest.raises(DatasetValidationError, match="missing required columns"):
        validate_dataset(invalid_frame)


def test_non_binary_target_is_rejected(valid_frame):
    valid_frame.loc[0, "Machine failure"] = 2

    with pytest.raises(DatasetValidationError, match="non-binary values"):
        validate_dataset(valid_frame)


def test_duplicate_identifier_is_rejected(valid_frame):
    valid_frame.loc[1, "UDI"] = valid_frame.loc[0, "UDI"]

    with pytest.raises(DatasetValidationError, match="duplicate values"):
        validate_dataset(valid_frame)
