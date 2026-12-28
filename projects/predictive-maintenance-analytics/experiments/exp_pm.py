"""Predictive-maintenance model comparison, imbalance handling, threshold & cost analysis.

Run with the pred312 venv from the project root:
    <venv>/Scripts/python.exe <this script>
"""
from __future__ import annotations

import json
import sys
import warnings
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")

_P1 = Path(__file__).resolve().parents[1]
PROJECT = Path(os.environ.get("PROJECT_ROOT") or (_P1 / "source" if (_P1 / "source").is_dir() else _P1))
sys.path.insert(0, str(PROJECT))

from sklearn.base import clone  # noqa: E402
from sklearn.compose import ColumnTransformer  # noqa: E402
from sklearn.dummy import DummyClassifier  # noqa: E402
from sklearn.ensemble import (  # noqa: E402
    ExtraTreesClassifier,
    HistGradientBoostingClassifier,
    RandomForestClassifier,
)
from sklearn.inspection import permutation_importance  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import (  # noqa: E402
    accuracy_score,
    average_precision_score,
    balanced_accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import (  # noqa: E402
    StratifiedKFold,
    cross_val_predict,
    cross_validate,
    train_test_split,
)
from sklearn.pipeline import Pipeline  # noqa: E402
from sklearn.preprocessing import OneHotEncoder, StandardScaler  # noqa: E402
from sklearn.svm import SVC  # noqa: E402

from src.data_validation import TARGET_COLUMN, validate_dataset  # noqa: E402
from src.feature_engineering import (  # noqa: E402
    CATEGORICAL_COLUMNS,
    MODEL_NUMERIC_COLUMNS,
    FeatureEngineer,
    select_model_inputs,
)

OUT = Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(parents=True, exist_ok=True)
RANDOM_STATE = 42


def make_preprocessor() -> ColumnTransformer:
    return ColumnTransformer(
        transformers=[
            ("numeric", StandardScaler(), list(MODEL_NUMERIC_COLUMNS)),
            ("categorical", OneHotEncoder(handle_unknown="ignore", drop="first"), list(CATEGORICAL_COLUMNS)),
        ],
        remainder="drop",
    )


def pipe(clf) -> Pipeline:
    return Pipeline([("feature_engineering", FeatureEngineer()), ("preprocessing", make_preprocessor()), ("classifier", clf)])


class RandomOverSampler:
    """Simple random oversampling of the minority class (training folds only)."""

    def __init__(self, seed: int = RANDOM_STATE):
        self.seed = seed

    def fit_resample(self, X: pd.DataFrame, y: pd.Series):
        rng = np.random.default_rng(self.seed)
        pos = y[y == 1].index.to_numpy()
        neg = y[y == 0].index.to_numpy()
        extra = rng.choice(pos, size=len(neg) - len(pos), replace=True)
        idx = np.concatenate([neg, pos, extra])
        rng.shuffle(idx)
        return X.loc[idx].reset_index(drop=True), y.loc[idx].reset_index(drop=True)


def metrics_at(y_true, prob, thr: float) -> dict:
    pred = (prob >= thr).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, pred, labels=[0, 1]).ravel()
    return {
        "threshold": round(float(thr), 4),
        "accuracy": round(float(accuracy_score(y_true, pred)), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(y_true, pred)), 4),
        "precision": round(float(precision_score(y_true, pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_true, prob)), 4),
        "pr_auc": round(float(average_precision_score(y_true, prob)), 4),
        "brier": round(float(brier_score_loss(y_true, prob)), 4),
        "tp": int(tp), "fp": int(fp), "fn": int(fn), "tn": int(tn),
    }


def expected_cost(fn: int, fp: int, ratio: float) -> float:
    """FN costs `ratio`, FP costs 1 (illustrative unit cost of an unnecessary inspection)."""
    return fn * ratio + fp * 1.0


def main() -> None:
    frame = pd.read_csv(PROJECT / "data/raw/ai4i2020.csv", encoding="utf-8-sig")
    validate_dataset(frame, expected_rows=10_000)
    X = select_model_inputs(frame)
    y = frame[TARGET_COLUMN].astype(int)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=RANDOM_STATE, stratify=y
    )

    models: dict[str, Pipeline] = {
        "dummy_prior": pipe(DummyClassifier(strategy="prior")),
        "logreg_unweighted": pipe(LogisticRegression(max_iter=1000, random_state=RANDOM_STATE)),
        "logreg_balanced": pipe(
            LogisticRegression(class_weight="balanced", max_iter=1000, random_state=RANDOM_STATE)
        ),
        "random_forest_balanced": pipe(
            RandomForestClassifier(
                n_estimators=300, class_weight="balanced_subsample", random_state=RANDOM_STATE, n_jobs=-1
            )
        ),
        "random_forest_unweighted": pipe(
            RandomForestClassifier(n_estimators=300, random_state=RANDOM_STATE, n_jobs=-1)
        ),
        "extra_trees_balanced": pipe(
            ExtraTreesClassifier(
                n_estimators=300, class_weight="balanced", random_state=RANDOM_STATE, n_jobs=-1
            )
        ),
        "hist_gradient_boosting": pipe(
            HistGradientBoostingClassifier(random_state=RANDOM_STATE, max_iter=300, learning_rate=0.05)
        ),
        "svc_rbf_balanced": pipe(
            SVC(kernel="rbf", class_weight="balanced", probability=True, random_state=RANDOM_STATE)
        ),
    }

    results = {}
    test_probs: dict[str, np.ndarray] = {}
    oof_probs: dict[str, np.ndarray] = {}
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)

    for name, model in models.items():
        m = clone(model)
        if name == "hist_gradient_boosting":
            # balanced sample weights for the boosting model
            spw = len(y_train[y_train == 0]) / len(y_train[y_train == 1])
            sw = np.where(y_train == 1, spw, 1.0)
            m.fit(X_train, y_train, classifier__sample_weight=sw)
        else:
            m.fit(X_train, y_train)
        prob = m.predict_proba(X_test)[:, 1]
        test_probs[name] = prob
        results[name] = {"test_at_0.5": metrics_at(y_test, prob, 0.5)}

    # random oversampling variant (LogReg)
    ros = RandomOverSampler()
    Xr, yr = ros.fit_resample(X_train, y_train)
    m_ros = pipe(LogisticRegression(max_iter=1000, random_state=RANDOM_STATE))
    m_ros.fit(Xr, yr)
    prob = m_ros.predict_proba(X_test)[:, 1]
    test_probs["logreg_random_oversampling"] = prob
    results["logreg_random_oversampling"] = {"test_at_0.5": metrics_at(y_test, prob, 0.5)}

    # --- 5-fold CV on the training set for representative models ---
    cv_models = ["logreg_balanced", "random_forest_balanced", "hist_gradient_boosting", "svc_rbf_balanced"]
    cv_summary = {}
    for name in cv_models:
        m = clone(models[name])
        if name == "hist_gradient_boosting":
            spw = len(y_train[y_train == 0]) / len(y_train[y_train == 1])
            sw = np.where(y_train == 1, spw, 1.0)
            fit_params = {"classifier__sample_weight": sw}
        else:
            fit_params = {}
        res = cross_validate(
            m, X_train, y_train, cv=cv, scoring={
                "pr_auc": "average_precision",
                "roc_auc": "roc_auc",
                "recall": "recall",
                "precision": "precision",
                "f1": "f1",
                "balanced_accuracy": "balanced_accuracy",
            }, params=fit_params, n_jobs=1,
        )
        cv_summary[name] = {
            k.replace("test_", ""): {"mean": round(float(np.mean(v)), 4), "std": round(float(np.std(v)), 4)}
            for k, v in res.items() if k.startswith("test_")
        }
        print("CV", name, cv_summary[name])

    # --- OOF probabilities for threshold selection (training set only) ---
    for name in ["logreg_balanced", "random_forest_balanced", "hist_gradient_boosting"]:
        m = clone(models[name])
        if name == "hist_gradient_boosting":
            spw = len(y_train[y_train == 0]) / len(y_train[y_train == 1])
            sw = np.where(y_train == 1, spw, 1.0)
            oof = cross_val_predict(m, X_train, y_train, cv=cv, method="predict_proba", params={"classifier__sample_weight": sw})[:, 1]
        else:
            oof = cross_val_predict(m, X_train, y_train, cv=cv, method="predict_proba")[:, 1]
        oof_probs[name] = oof

    # threshold selection: max F1 and min expected cost for ratios
    ratios = [5, 10, 20, 50, 100]
    thresholds = np.round(np.arange(0.05, 0.96, 0.01), 2)
    threshold_analysis = {}
    for name, oof in oof_probs.items():
        best_f1, best_f1_t = -1.0, 0.5
        for t in thresholds:
            pred = (oof >= t).astype(int)
            f1 = f1_score(y_train, pred, zero_division=0)
            if f1 > best_f1:
                best_f1, best_f1_t = f1, float(t)
        cost_t = {}
        for r in ratios:
            best_c, best_t = float("inf"), 0.5
            for t in thresholds:
                pred = (oof >= t).astype(int)
                fn = int(((pred == 0) & (y_train == 1)).sum())
                fp = int(((pred == 1) & (y_train == 0)).sum())
                c = expected_cost(fn, fp, r)
                if c < best_c:
                    best_c, best_t = c, float(t)
            cost_t[str(r)] = {"oof_threshold": best_t, "oof_cost": round(best_c, 1)}
        threshold_analysis[name] = {
            "oof_best_f1_threshold": best_f1_t,
            "oof_best_f1": round(float(best_f1), 4),
            "cost_optimal_thresholds": cost_t,
            "test_at_oof_f1_threshold": metrics_at(y_test, test_probs[name], best_f1_t),
        }
        print("THR", name, best_f1_t, threshold_analysis[name]["test_at_oof_f1_threshold"])

    # --- cost table on the held-out test set (68 failures / 2000 machines) ---
    n_test = len(y_test)
    n_pos = int(y_test.sum())
    cost_table = []
    for r in ratios:
        do_nothing = expected_cost(n_pos, 0, r)          # all failures missed
        inspect_all = expected_cost(0, n_test - n_pos, r)  # every machine inspected
        row = {"cost_ratio_FN_to_FP": r, "do_nothing": round(do_nothing, 1), "inspect_all": round(inspect_all, 1)}
        for name in ["logreg_balanced", "random_forest_balanced", "hist_gradient_boosting"]:
            m05 = results[name]["test_at_0.5"]
            row[f"{name}@0.5"] = round(expected_cost(m05["fn"], m05["fp"], r), 1)
            t_opt = threshold_analysis[name]["cost_optimal_thresholds"][str(r)]["oof_threshold"]
            mo = metrics_at(y_test, test_probs[name], t_opt)
            row[f"{name}@oof_opt({t_opt})"] = round(expected_cost(mo["fn"], mo["fp"], r), 1)
        cost_table.append(row)

    # --- bootstrap 95% CI on held-out test for selected models ---
    rng = np.random.default_rng(RANDOM_STATE)
    boot = {}
    for name in ["logreg_balanced", "random_forest_balanced", "hist_gradient_boosting"]:
        prob = test_probs[name]
        pr_aucs, recalls = [], []
        for _ in range(1000):
            idx = rng.integers(0, n_test, n_test)
            if len(np.unique(y_test.to_numpy()[idx])) < 2:
                continue
            pr_aucs.append(average_precision_score(y_test.to_numpy()[idx], prob[idx]))
            recalls.append(recall_score(y_test.to_numpy()[idx], (prob[idx] >= 0.5).astype(int), zero_division=0))
        boot[name] = {
            "pr_auc_ci95": [round(float(np.percentile(pr_aucs, 2.5)), 4), round(float(np.percentile(pr_aucs, 97.5)), 4)],
            "recall_ci95": [round(float(np.percentile(recalls, 2.5)), 4), round(float(np.percentile(recalls, 97.5)), 4)],
        }

    # --- permutation importance on the test set (raw input columns) ---
    imp = {}
    for name in ["random_forest_balanced", "logreg_balanced"]:
        m = clone(models[name]).fit(X_train, y_train)
        pi = permutation_importance(m, X_test, y_test, scoring="average_precision", n_repeats=10, random_state=RANDOM_STATE, n_jobs=1)
        imp[name] = sorted(
            [{"feature": c, "mean_drop_pr_auc": round(float(mu), 4), "std": round(float(sd), 4)} for c, mu, sd in zip(X_test.columns, pi.importances_mean, pi.importances_std)],
            key=lambda d: -d["mean_drop_pr_auc"],
        )

    # LogReg coefficients
    lr = clone(models["logreg_balanced"]).fit(X_train, y_train)
    names = lr.named_steps["preprocessing"].get_feature_names_out()
    coefs = lr.named_steps["classifier"].coef_[0]
    coef_table = sorted(
        [{"feature": str(n), "coef_standardized": round(float(c), 4)} for n, c in zip(names, coefs)],
        key=lambda d: -abs(d["coef_standardized"]),
    )

    # per-sample predictions for evidence
    pred_df = pd.DataFrame({"y_true": y_test.to_numpy()})
    for name, prob in test_probs.items():
        pred_df[f"p_{name}"] = np.round(prob, 6)
    pred_df.to_csv(OUT / "exp_pm_test_predictions.csv", index=False)

    out = {
        "experiment": "predictive maintenance: model comparison, imbalance, threshold, cost",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "dataset": {
            "name": "UCI AI4I 2020 Predictive Maintenance (synthetic)",
            "rows": int(len(frame)),
            "features": list(X.columns),
            "engineered": ["Temperature difference [K]", "Mechanical power [W]", "Tool wear torque [min Nm]"],
            "positives": int(y.sum()),
            "positive_rate": round(float(y.mean()), 4),
            "train_rows": int(len(X_train)), "train_positives": int(y_train.sum()),
            "test_rows": int(len(X_test)), "test_positives": int(y_test.sum()),
            "split": "stratified 80/20, random_state=42",
            "cv": "StratifiedKFold(5, shuffle=True, random_state=42) on training set",
        },
        "test_metrics_at_0.5": {k: v["test_at_0.5"] for k, v in results.items()},
        "cv_5fold": cv_summary,
        "threshold_analysis": threshold_analysis,
        "cost_table_test": cost_table,
        "bootstrap_ci_test": boot,
        "permutation_importance": imp,
        "logreg_coefficients": coef_table,
    }
    path = OUT / f"exp_pm_{datetime.now().strftime('%Y%m%dT%H%M%SZ')}.json"
    text = json.dumps(out, ensure_ascii=False, indent=2)
    path.write_text(text, encoding="utf-8")
    (OUT / "exp_pm_latest.json").write_text(text, encoding="utf-8")
    print("saved", path)
    for name, r in out["test_metrics_at_0.5"].items():
        print(f"{name:28s} P={r['precision']:.3f} R={r['recall']:.3f} F1={r['f1']:.3f} PR-AUC={r['pr_auc']:.3f} ROC-AUC={r['roc_auc']:.3f} Brier={r['brier']:.3f} TP={r['tp']} FP={r['fp']} FN={r['fn']}")


if __name__ == "__main__":
    main()
