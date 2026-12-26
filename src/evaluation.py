"""Evaluation helpers suited to an imbalanced binary target."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    balanced_accuracy_score,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    make_scorer,
)
from sklearn.model_selection import StratifiedKFold, cross_validate


def evaluate_classifier(
    estimator: object,
    X: pd.DataFrame,
    y: pd.Series,
    *,
    decision_threshold: float = 0.5,
) -> tuple[dict[str, float], pd.DataFrame]:
    """Evaluate probabilities and thresholded predictions on held-out data."""
    probabilities = estimator.predict_proba(X)[:, 1]
    predictions = (probabilities >= decision_threshold).astype(int)

    metrics = {
        "accuracy": accuracy_score(y, predictions),
        "balanced_accuracy": balanced_accuracy_score(y, predictions),
        "precision": precision_score(y, predictions, zero_division=0),
        "recall": recall_score(y, predictions, zero_division=0),
        "f1": f1_score(y, predictions, zero_division=0),
        "roc_auc": roc_auc_score(y, probabilities),
        "average_precision": average_precision_score(y, probabilities),
        "decision_threshold": decision_threshold,
    }

    matrix = confusion_matrix(y, predictions, labels=[0, 1])
    confusion = pd.DataFrame(
        [
            {"actual": actual, "predicted": predicted, "count": int(matrix[actual, predicted])}
            for actual in (0, 1)
            for predicted in (0, 1)
        ]
    )
    return metrics, confusion


def cross_validation_summary(
    estimator: object,
    X: pd.DataFrame,
    y: pd.Series,
    *,
    n_splits: int = 5,
    random_state: int = 42,
) -> pd.DataFrame:
    """Summarise stratified training-fold performance without using test data."""
    splitter = StratifiedKFold(
        n_splits=n_splits,
        shuffle=True,
        random_state=random_state,
    )
    scoring = {
        "balanced_accuracy": "balanced_accuracy",
        "precision": make_scorer(precision_score, zero_division=0),
        "recall": make_scorer(recall_score, zero_division=0),
        "f1": make_scorer(f1_score, zero_division=0),
        "roc_auc": "roc_auc",
        "average_precision": "average_precision",
    }
    scores = cross_validate(estimator, X, y, cv=splitter, scoring=scoring)

    rows = []
    for metric in scoring:
        values = scores[f"test_{metric}"]
        rows.append(
            {
                "metric": metric,
                "mean": float(np.mean(values)),
                "standard_deviation": float(np.std(values, ddof=1)),
                "folds": n_splits,
            }
        )
    return pd.DataFrame(rows)


def precision_recall_curve_table(
    estimator: object,
    X: pd.DataFrame,
    y: pd.Series,
) -> pd.DataFrame:
    """Return held-out precision and recall across decision thresholds."""
    probabilities = estimator.predict_proba(X)[:, 1]
    precision, recall, thresholds = precision_recall_curve(y, probabilities)
    padded_thresholds = np.append(thresholds, np.nan)
    return pd.DataFrame(
        {
            "recall": recall,
            "precision": precision,
            "threshold": padded_thresholds,
        }
    )
