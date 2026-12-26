"""Train and evaluate understandable baseline classification models."""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from src.data_validation import TARGET_COLUMN, validate_dataset
from src.evaluation import (
    cross_validation_summary,
    evaluate_classifier,
    precision_recall_curve_table,
)
from src.feature_engineering import (
    CATEGORICAL_COLUMNS,
    ENGINEERED_NUMERIC_COLUMNS,
    EXCLUDED_COLUMNS,
    FeatureEngineer,
    MEASUREMENT_COLUMNS,
    MODEL_INPUT_COLUMNS,
    MODEL_NUMERIC_COLUMNS,
    select_model_inputs,
)
from src.preprocessing import DEFAULT_OUTPUT_PATH, PROJECT_ROOT


DEFAULT_MODEL_REPORT_DIR = PROJECT_ROOT / "reports" / "modelling"
DEFAULT_MODEL_PATH = PROJECT_ROOT / "models" / "logistic_regression.joblib"
RANDOM_STATE = 42
TEST_SIZE = 0.20


def build_models(random_state: int = RANDOM_STATE) -> dict[str, Pipeline]:
    """Return a no-skill baseline and one interpretable trained classifier."""
    preprocessing = ColumnTransformer(
        transformers=[
            ("numeric", StandardScaler(), list(MODEL_NUMERIC_COLUMNS)),
            (
                "categorical",
                OneHotEncoder(handle_unknown="ignore", drop="first"),
                list(CATEGORICAL_COLUMNS),
            ),
        ],
        remainder="drop",
    )

    return {
        "dummy_prior": Pipeline(
            steps=[
                ("feature_engineering", FeatureEngineer()),
                ("classifier", DummyClassifier(strategy="prior")),
            ]
        ),
        "logistic_regression": Pipeline(
            steps=[
                ("feature_engineering", FeatureEngineer()),
                ("preprocessing", preprocessing),
                (
                    "classifier",
                    LogisticRegression(
                        class_weight="balanced",
                        max_iter=1_000,
                        random_state=random_state,
                    ),
                ),
            ]
        ),
    }


def extract_logistic_coefficients(model: Pipeline) -> pd.DataFrame:
    """Return standardized logistic coefficients for transparent inspection."""
    preprocessor = model.named_steps["preprocessing"]
    classifier = model.named_steps["classifier"]
    feature_names = preprocessor.get_feature_names_out()
    coefficients = classifier.coef_[0]
    table = pd.DataFrame(
        {
            "feature": feature_names,
            "coefficient": coefficients,
            "absolute_coefficient": abs(coefficients),
        }
    )
    table["association_at_fixed_other_features"] = table["coefficient"].map(
        lambda value: "higher model score" if value > 0 else "lower model score"
    )
    return table.sort_values("absolute_coefficient", ascending=False).reset_index(
        drop=True
    )


def train_and_evaluate(
    parquet_path: Path = DEFAULT_OUTPUT_PATH,
    report_dir: Path = DEFAULT_MODEL_REPORT_DIR,
    model_path: Path = DEFAULT_MODEL_PATH,
    *,
    expected_rows: int | None = 10_000,
    test_size: float = TEST_SIZE,
    random_state: int = RANDOM_STATE,
    cv_splits: int = 5,
) -> dict[str, pd.DataFrame]:
    """Train both models and write cross-validation and held-out results."""
    frame = pd.read_parquet(parquet_path)
    validate_dataset(frame, expected_rows=expected_rows)
    X = select_model_inputs(frame)
    y = frame[TARGET_COLUMN].astype(int)

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=test_size,
        random_state=random_state,
        stratify=y,
    )

    metric_rows: list[dict[str, object]] = []
    confusion_tables: list[pd.DataFrame] = []
    cv_tables: list[pd.DataFrame] = []
    precision_recall_table: pd.DataFrame | None = None
    models = build_models(random_state)

    for model_name, model in models.items():
        cv_result = cross_validation_summary(
            model,
            X_train,
            y_train,
            n_splits=cv_splits,
            random_state=random_state,
        )
        cv_result.insert(0, "model", model_name)
        cv_tables.append(cv_result)

        model.fit(X_train, y_train)
        metrics, confusion = evaluate_classifier(model, X_test, y_test)
        metric_rows.append({"model": model_name, **metrics})
        confusion.insert(0, "model", model_name)
        confusion_tables.append(confusion)
        if model_name == "logistic_regression":
            precision_recall_table = precision_recall_curve_table(
                model,
                X_test,
                y_test,
            )

    metrics_table = pd.DataFrame(metric_rows)
    confusion_table = pd.concat(confusion_tables, ignore_index=True)
    cv_table = pd.concat(cv_tables, ignore_index=True)
    coefficient_table = extract_logistic_coefficients(models["logistic_regression"])
    if precision_recall_table is None:
        raise RuntimeError("Logistic-regression precision-recall data was not created")

    report_dir.mkdir(parents=True, exist_ok=True)
    metrics_table.to_csv(report_dir / "test_metrics.csv", index=False)
    confusion_table.to_csv(report_dir / "confusion_matrices.csv", index=False)
    cv_table.to_csv(report_dir / "cross_validation_metrics.csv", index=False)
    coefficient_table.to_csv(report_dir / "model_coefficients.csv", index=False)
    precision_recall_table.to_csv(
        report_dir / "precision_recall_curve.csv",
        index=False,
    )

    split_summary = {
        "random_state": random_state,
        "test_size": test_size,
        "training_rows": len(X_train),
        "test_rows": len(X_test),
        "training_failures": int(y_train.sum()),
        "test_failures": int(y_test.sum()),
        "threshold_note": (
            "The default 0.50 threshold is reported without tuning on the held-out "
            "test set. Threshold selection belongs to a separate validation step."
        ),
    }
    (report_dir / "split_summary.json").write_text(
        json.dumps(split_summary, indent=2) + "\n", encoding="utf-8"
    )

    feature_manifest = {
        "source_features": list(MODEL_INPUT_COLUMNS),
        "engineered_features": list(ENGINEERED_NUMERIC_COLUMNS),
        "excluded_columns": list(EXCLUDED_COLUMNS),
        "categorical_reference_level": str(
            models["logistic_regression"]
            .named_steps["preprocessing"]
            .named_transformers_["categorical"]
            .categories_[0][0]
        ),
        "leakage_note": (
            "Identifiers, the target and all named failure-mode outcomes are "
            "excluded from model inputs."
        ),
    }
    (report_dir / "feature_manifest.json").write_text(
        json.dumps(feature_manifest, indent=2) + "\n", encoding="utf-8"
    )

    model_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(models["logistic_regression"], model_path)

    return {
        "test_metrics": metrics_table,
        "confusion_matrices": confusion_table,
        "cross_validation_metrics": cv_table,
        "model_coefficients": coefficient_table,
        "precision_recall_curve": precision_recall_table,
    }


def main() -> None:
    """Train the Stage 3 models and print their held-out metrics."""
    results = train_and_evaluate()
    print(results["test_metrics"].round(4).to_string(index=False))
    print(f"Reports written to {DEFAULT_MODEL_REPORT_DIR}")
    print(f"Reproducible logistic-regression pipeline written to {DEFAULT_MODEL_PATH}")


if __name__ == "__main__":
    main()
