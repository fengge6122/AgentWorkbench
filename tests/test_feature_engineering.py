"""Tests for leakage-safe feature engineering."""

import numpy as np
import pytest

from src.data_validation import FAILURE_MODE_COLUMNS, IDENTIFIER_COLUMNS, TARGET_COLUMN
from src.feature_engineering import (
    EXCLUDED_COLUMNS,
    add_engineered_features,
    select_model_inputs,
)


def test_model_inputs_exclude_identifiers_target_and_failure_modes(valid_frame):
    inputs = select_model_inputs(valid_frame)

    prohibited = {*IDENTIFIER_COLUMNS, TARGET_COLUMN, *FAILURE_MODE_COLUMNS}
    assert prohibited == set(EXCLUDED_COLUMNS)
    assert prohibited.isdisjoint(inputs.columns)


def test_engineered_features_use_expected_formulas(valid_frame):
    engineered = add_engineered_features(valid_frame)
    first = engineered.iloc[0]

    assert first["Temperature difference [K]"] == pytest.approx(10.5)
    assert first["Mechanical power [W]"] == pytest.approx(
        42.8 * 1551 * (2 * np.pi / 60)
    )
    assert first["Tool wear torque [min Nm]"] == pytest.approx(0.0)
