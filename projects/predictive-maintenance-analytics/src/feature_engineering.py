"""Leakage-safe feature definitions for machine-failure classification."""

from __future__ import annotations

from collections.abc import Iterable

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

from src.data_validation import (
    FAILURE_MODE_COLUMNS,
    IDENTIFIER_COLUMNS,
    MEASUREMENT_COLUMNS,
    TARGET_COLUMN,
)


CATEGORICAL_COLUMNS = ("Type",)
MODEL_INPUT_COLUMNS = (*CATEGORICAL_COLUMNS, *MEASUREMENT_COLUMNS)
ENGINEERED_NUMERIC_COLUMNS = (
    "Temperature difference [K]",
    "Mechanical power [W]",
    "Tool wear torque [min Nm]",
)
MODEL_NUMERIC_COLUMNS = (*MEASUREMENT_COLUMNS, *ENGINEERED_NUMERIC_COLUMNS)
EXCLUDED_COLUMNS = (*IDENTIFIER_COLUMNS, TARGET_COLUMN, *FAILURE_MODE_COLUMNS)


def require_columns(frame: pd.DataFrame, columns: Iterable[str]) -> None:
    """Raise a clear error when required model inputs are unavailable."""
    missing = [column for column in columns if column not in frame.columns]
    if missing:
        raise ValueError(f"Missing model input columns: {missing}")


def select_model_inputs(frame: pd.DataFrame) -> pd.DataFrame:
    """Select only measurements available to the model at prediction time."""
    require_columns(frame, MODEL_INPUT_COLUMNS)
    return frame.loc[:, MODEL_INPUT_COLUMNS].copy()


def add_engineered_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Add three explainable features derived only from permitted inputs."""
    require_columns(frame, MODEL_INPUT_COLUMNS)
    features = frame.loc[:, MODEL_INPUT_COLUMNS].copy()
    features["Temperature difference [K]"] = (
        features["Process temperature [K]"] - features["Air temperature [K]"]
    )
    features["Mechanical power [W]"] = (
        features["Torque [Nm]"]
        * features["Rotational speed [rpm]"]
        * (2.0 * np.pi / 60.0)
    )
    features["Tool wear torque [min Nm]"] = (
        features["Tool wear [min]"] * features["Torque [Nm]"]
    )
    return features


class FeatureEngineer(BaseEstimator, TransformerMixin):
    """Scikit-learn transformer wrapping the reviewed feature calculations."""

    def fit(self, X: pd.DataFrame, y: object = None) -> "FeatureEngineer":
        require_columns(X, MODEL_INPUT_COLUMNS)
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        return add_engineered_features(X)

    def get_feature_names_out(self, input_features: object = None) -> np.ndarray:
        return np.asarray((*CATEGORICAL_COLUMNS, *MODEL_NUMERIC_COLUMNS), dtype=object)
