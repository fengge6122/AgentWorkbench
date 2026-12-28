"""Leakage and methodology audit for the predictive-maintenance experiment.

Checks (read-only, no model fitting except metric recomputation):
  1. Model input columns exclude IDs, target and all five failure-mode columns.
  2. Derived features are deterministic functions of permitted inputs only.
  3. Duplicate feature rows inside/between train/test and label conflicts.
  4. Single-feature ROC-AUC / correlation (no feature is a near-deterministic proxy).
  5. Recompute test metrics from exp_pm_test_predictions.csv and bootstrap CIs exactly
     as exp_pm.py does (same rng order), compare with exp_pm_latest.json.

Run with the pred312 venv.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import (average_precision_score, brier_score_loss, f1_score,
                             precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import train_test_split

_P1 = Path(__file__).resolve().parents[1]
PROJECT = Path(os.environ.get("PROJECT_ROOT") or (_P1 / "source" if (_P1 / "source").is_dir() else _P1))
EXP = _P1
sys.path.insert(0, str(PROJECT))
from src.data_validation import FAILURE_MODE_COLUMNS, IDENTIFIER_COLUMNS, TARGET_COLUMN  # noqa: E402
from src.feature_engineering import (ENGINEERED_NUMERIC_COLUMNS, EXCLUDED_COLUMNS,  # noqa: E402
                                     MODEL_INPUT_COLUMNS, add_engineered_features,
                                     select_model_inputs)

RS = 42


def main() -> None:
    frame = pd.read_csv(PROJECT / "data/raw/ai4i2020.csv", encoding="utf-8-sig")
    y = frame[TARGET_COLUMN].astype(int)
    out: dict = {"rows": len(frame), "positives": int(y.sum()), "positive_rate": round(float(y.mean()), 4)}

    # 1) column policy
    X = select_model_inputs(frame)
    out["columns"] = {
        "model_inputs": list(X.columns),
        "excluded": list(EXCLUDED_COLUMNS),
        "leak_cols_present_in_X": [c for c in (*IDENTIFIER_COLUMNS, TARGET_COLUMN, *FAILURE_MODE_COLUMNS) if c in X.columns],
        "ok": not any(c in X.columns for c in (*IDENTIFIER_COLUMNS, TARGET_COLUMN, *FAILURE_MODE_COLUMNS)),
    }

    # 2) derived features
    eng = add_engineered_features(frame)
    manual = pd.DataFrame({
        "Temperature difference [K]": frame["Process temperature [K]"] - frame["Air temperature [K]"],
        "Mechanical power [W]": frame["Torque [Nm]"] * frame["Rotational speed [rpm]"] * (2 * np.pi / 60),
        "Tool wear torque [min Nm]": frame["Tool wear [min]"] * frame["Torque [Nm]"],
    })
    diff = {c: float(np.max(np.abs(eng[c].to_numpy() - manual[c].to_numpy()))) for c in ENGINEERED_NUMERIC_COLUMNS}
    out["derived_features_max_abs_diff"] = diff
    out["derived_ok"] = all(v < 1e-9 for v in diff.values())

    # 3) duplicates / train-test overlap
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.20, random_state=RS, stratify=y)
    out["split"] = {"train": len(X_train), "test": len(X_test), "test_positives": int(y_test.sum()),
                    "train_positives": int(y_train.sum())}
    key_train = X_train.astype(str).agg("|".join, axis=1)
    key_test = X_test.astype(str).agg("|".join, axis=1)
    overlap = sorted(set(key_train) & set(key_test))
    out["duplicates"] = {
        "duplicate_rows_in_full_data": int(frame.duplicated(subset=list(X.columns)).sum()),
        "train_test_feature_overlap_rows": len(overlap),
        "overlap_label_conflicts": int(sum(
            1 for k in overlap
            if y_train[key_train == k].nunique() > 1 or y_test[key_test == k].nunique() > 1
        )),
    }

    # 4) single-feature signal
    sig = {}
    for col in X.columns:
        if col == "Type":
            for t in sorted(X["Type"].unique()):
                sig[f"Type={t}"] = {"auc": round(float(roc_auc_score((X["Type"] == t).astype(int), y)), 4),
                                    "rate": round(float(y[X["Type"] == t].mean()), 4)}
        else:
            auc = roc_auc_score(y, X[col])
            sig[col] = {"auc": round(float(auc), 4), "auc_oriented": round(float(max(auc, 1 - auc)), 4),
                        "corr_with_target": round(float(np.corrcoef(X[col], y)[0, 1]), 4)}
    out["single_feature_signal"] = sig
    out["max_single_feature_auc"] = round(max(v.get("auc_oriented", v.get("auc", 0)) for v in sig.values()), 4)

    # 5) recompute test metrics + bootstrap from saved per-sample predictions
    pred = pd.read_csv(EXP / "results/exp_pm_test_predictions.csv")
    pm = json.loads((EXP / "results/exp_pm_latest.json").read_text(encoding="utf-8"))
    yt = pred["y_true"].to_numpy()
    out["csv_rows"] = len(pred)
    out["csv_positives"] = int(yt.sum())
    recomputed = {}
    for name in ("logreg_balanced", "random_forest_balanced", "hist_gradient_boosting"):
        prob = pred[f"p_{name}"].to_numpy()
        hard = (prob >= 0.5).astype(int)
        rec = {
            "precision": round(float(precision_score(yt, hard, zero_division=0)), 4),
            "recall": round(float(recall_score(yt, hard, zero_division=0)), 4),
            "f1": round(float(f1_score(yt, hard, zero_division=0)), 4),
            "pr_auc": round(float(average_precision_score(yt, prob)), 4),
            "roc_auc": round(float(roc_auc_score(yt, prob)), 4),
            "brier": round(float(brier_score_loss(yt, prob)), 4),
            "tp": int(((yt == 1) & (hard == 1)).sum()), "fp": int(((yt == 0) & (hard == 1)).sum()),
            "fn": int(((yt == 1) & (hard == 0)).sum()),
        }
        reported = pm["test_metrics_at_0.5"][name]
        # CSV stores probabilities with 6 decimals -> allow 2e-4 on probability-based metrics
        rec["match_reported"] = all(abs(rec[k] - reported[k]) < 2e-4 for k in
                                    ("precision", "recall", "f1", "pr_auc", "roc_auc", "brier", "tp", "fp", "fn"))
        recomputed[name] = rec
    out["test_metrics_recomputed"] = recomputed

    # bootstrap: replicate exp_pm.py order and rng usage exactly
    rng = np.random.default_rng(RS)
    boot = {}
    for name in ("logreg_balanced", "random_forest_balanced", "hist_gradient_boosting"):
        prob = pred[f"p_{name}"].to_numpy()
        pr_aucs, recalls = [], []
        for _ in range(1000):
            idx = rng.integers(0, len(yt), len(yt))
            if len(np.unique(yt[idx])) < 2:
                continue
            pr_aucs.append(average_precision_score(yt[idx], prob[idx]))
            recalls.append(recall_score(yt[idx], (prob[idx] >= 0.5).astype(int), zero_division=0))
        ci = {"pr_auc_ci95": [round(float(np.percentile(pr_aucs, 2.5)), 4), round(float(np.percentile(pr_aucs, 97.5)), 4)],
              "recall_ci95": [round(float(np.percentile(recalls, 2.5)), 4), round(float(np.percentile(recalls, 97.5)), 4)]}
        rep = pm["bootstrap_ci_test"][name]
        ci["match_reported"] = all(
            abs(ci[key][i] - rep[key][i]) <= 1e-3
            for key in ("pr_auc_ci95", "recall_ci95") for i in (0, 1)
        )
        boot[name] = ci
    out["bootstrap_recomputed"] = boot
    out["timestamp"] = datetime.now().isoformat(timespec="seconds")

    path = EXP / "results/leakage_audit.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print("columns ok:", out["columns"]["ok"], "| derived ok:", out["derived_ok"])
    print("split:", out["split"])
    print("duplicates:", out["duplicates"])
    print("max single-feature AUC:", out["max_single_feature_auc"])
    for k, v in out["test_metrics_recomputed"].items():
        print("metrics", k, "match:", v["match_reported"], "PR-AUC(AP)", v["pr_auc"])
    for k, v in out["bootstrap_recomputed"].items():
        print("bootstrap", k, "match:", v["match_reported"], v["pr_auc_ci95"], v["recall_ci95"])
    print("saved", path)


if __name__ == "__main__":
    main()
