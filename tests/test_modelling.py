"""Tests for the Stage 3 model training workflow."""

from pathlib import Path

import pandas as pd
import pytest

from src.modelling import build_models, train_and_evaluate


@pytest.fixture
def modelling_frame() -> pd.DataFrame:
    rows = []
    for index in range(120):
        failure = int(index % 10 == 0)
        rows.append(
            {
                "UDI": index + 1,
                "Product ID": f"M{index:05d}",
                "Type": ("L", "M", "H")[index % 3],
                "Air temperature [K]": 298.0 + (index % 8) * 0.2,
                "Process temperature [K]": 308.0 + (index % 6) * 0.3,
                "Rotational speed [rpm]": 1420 if failure else 1560 + index % 20,
                "Torque [Nm]": 58.0 if failure else 37.0 + index % 5,
                "Tool wear [min]": 170 if failure else index % 100,
                "Machine failure": failure,
                "TWF": 0,
                "HDF": failure,
                "PWF": 0,
                "OSF": 0,
                "RNF": 0,
            }
        )
    return pd.DataFrame(rows)


def test_model_definitions_are_intentionally_limited():
    models = build_models()

    assert set(models) == {"dummy_prior", "logistic_regression"}
    assert models["logistic_regression"].named_steps["classifier"].class_weight == "balanced"


def test_training_workflow_writes_evaluation_reports(modelling_frame, tmp_path):
    parquet_path = tmp_path / "sample.parquet"
    report_dir = tmp_path / "reports"
    model_path = tmp_path / "models" / "logistic_regression.joblib"
    modelling_frame.to_parquet(parquet_path, index=False)

    results = train_and_evaluate(
        parquet_path,
        report_dir,
        model_path,
        expected_rows=120,
        test_size=0.25,
        cv_splits=3,
    )

    assert set(results["test_metrics"]["model"]) == {
        "dummy_prior",
        "logistic_regression",
    }
    assert results["test_metrics"]["average_precision"].between(0, 1).all()
    assert not results["model_coefficients"].empty
    assert results["precision_recall_curve"]["precision"].between(0, 1).all()
    assert results["precision_recall_curve"]["recall"].between(0, 1).all()
    assert (report_dir / "cross_validation_metrics.csv").exists()
    assert (report_dir / "model_coefficients.csv").exists()
    assert (report_dir / "precision_recall_curve.csv").exists()
    assert (report_dir / "feature_manifest.json").exists()
    assert model_path.exists()
