"""Data-loading and scoring helpers for the Streamlit dashboard."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pandas as pd
from sklearn.model_selection import train_test_split

from src.data_validation import TARGET_COLUMN, validate_dataset
from src.feature_engineering import MODEL_INPUT_COLUMNS, select_model_inputs
from src.modelling import (
    RANDOM_STATE,
    TEST_SIZE,
    build_models,
)
from src.preprocessing import DEFAULT_OUTPUT_PATH, PROJECT_ROOT


REPORTS_ROOT = PROJECT_ROOT / "reports"


def load_dashboard_data(parquet_path: Path = DEFAULT_OUTPUT_PATH) -> pd.DataFrame:
    """Load and validate the dashboard's analytical dataset."""
    data = pd.read_parquet(parquet_path)
    validate_dataset(data, expected_rows=None)
    return data


def load_dashboard_reports(reports_root: Path = REPORTS_ROOT) -> dict[str, Any]:
    """Load the reviewed descriptive and model report files."""
    table_dir = reports_root / "tables"
    model_dir = reports_root / "modelling"
    return {
        "analysis_summary": json.loads(
            (reports_root / "analysis_summary.json").read_text(encoding="utf-8")
        ),
        "data_quality": pd.read_csv(table_dir / "data_quality.csv"),
        "target_summary": pd.read_csv(table_dir / "target_summary.csv"),
        "failure_modes": pd.read_csv(table_dir / "failure_modes.csv"),
        "type_summary": pd.read_csv(table_dir / "type_summary.csv"),
        "feature_by_target": pd.read_csv(table_dir / "feature_by_target.csv"),
        "test_metrics": pd.read_csv(model_dir / "test_metrics.csv"),
        "confusion_matrices": pd.read_csv(model_dir / "confusion_matrices.csv"),
        "cross_validation_metrics": pd.read_csv(
            model_dir / "cross_validation_metrics.csv"
        ),
        "model_coefficients": pd.read_csv(model_dir / "model_coefficients.csv"),
        "precision_recall_curve": pd.read_csv(
            model_dir / "precision_recall_curve.csv"
        ),
    }


def load_dashboard_model(
    parquet_path: Path = DEFAULT_OUTPUT_PATH,
) -> object:
    """Reproducibly fit the dashboard model from the documented training split."""
    data = load_dashboard_data(parquet_path)
    X = select_model_inputs(data)
    y = data[TARGET_COLUMN].astype(int)
    X_train, _, y_train, _ = train_test_split(
        X,
        y,
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        stratify=y,
    )
    model = build_models(RANDOM_STATE)["logistic_regression"]
    model.fit(X_train, y_train)
    return model


def score_record(
    model: object,
    record: dict[str, object],
    *,
    threshold: float = 0.5,
) -> tuple[float, bool]:
    """Return an uncalibrated model score and display-threshold comparison."""
    missing = [column for column in MODEL_INPUT_COLUMNS if column not in record]
    if missing:
        raise ValueError(f"Missing dashboard inputs: {missing}")
    if not 0 < threshold < 1:
        raise ValueError("Threshold must be between zero and one")

    frame = pd.DataFrame([{column: record[column] for column in MODEL_INPUT_COLUMNS}])
    score = float(model.predict_proba(frame)[0, 1])
    return score, score >= threshold
