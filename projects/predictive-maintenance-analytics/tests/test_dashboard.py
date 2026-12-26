"""Tests for dashboard helpers and primary Streamlit routes."""

from pathlib import Path

import pytest
from streamlit.testing.v1 import AppTest

from src.dashboard import load_dashboard_data, load_dashboard_reports, score_record
from src.modelling import build_models
from src.feature_engineering import select_model_inputs


PROJECT_ROOT = Path(__file__).resolve().parents[1]


def test_dashboard_reports_and_data_load():
    data = load_dashboard_data()
    reports = load_dashboard_reports()

    assert len(data) == 10_000
    assert reports["analysis_summary"]["machine_failures"] == 339
    assert not reports["precision_recall_curve"].empty
    assert set(reports["test_metrics"]["model"]) == {
        "dummy_prior",
        "logistic_regression",
    }


def test_score_record_returns_threshold_comparison(valid_frame):
    model = build_models()["logistic_regression"]
    X = select_model_inputs(valid_frame)
    y = valid_frame["Machine failure"]
    model.fit(X, y)
    record = X.iloc[0].to_dict()

    score, above_threshold = score_record(model, record, threshold=0.5)

    assert 0 <= score <= 1
    assert above_threshold is (score >= 0.5)


def test_score_record_rejects_missing_input(valid_frame):
    model = build_models()["dummy_prior"]
    X = select_model_inputs(valid_frame)
    model.fit(X, valid_frame["Machine failure"])
    incomplete = X.iloc[0].drop("Torque [Nm]").to_dict()

    with pytest.raises(ValueError, match="Missing dashboard inputs"):
        score_record(model, incomplete)


def test_streamlit_routes_and_model_demo_render():
    app = AppTest.from_file(str(PROJECT_ROOT / "app.py"), default_timeout=30).run()
    assert not app.exception
    assert app.title[0].value == "Predictive Maintenance Analytics"

    expected_headers = {
        "Overview": "Project overview",
        "Data quality": "Data quality",
        "Exploration": "Exploratory analysis",
        "Model evaluation": "Model evaluation",
        "Model demo": "Educational model-score demo",
        "Methodology": "Methodology and limitations",
    }
    for route, expected_header in expected_headers.items():
        app.sidebar.radio[0].set_value(route).run()
        assert not app.exception
        assert any(header.value == expected_header for header in app.header)

    app.sidebar.radio[0].set_value("Model evaluation").run()
    assert any(
        subheader.value == "Precision and recall"
        for subheader in app.subheader
    )

    app.sidebar.radio[0].set_value("Model demo").run()
    app.button[0].click().run()
    assert not app.exception
    assert any(metric.label == "Uncalibrated model score" for metric in app.metric)
