# Predictive Maintenance Analytics

Predictive maintenance analytics dashboard built with Python, DuckDB,
scikit-learn and Streamlit using the **synthetic**
[UCI AI4I 2020 Predictive Maintenance dataset](https://archive.ics.uci.edu/dataset/601/ai4i%2B2020%2Bpredictive%2Bmaintenance%2Bda).

> Project status: Live — the full workflow and dashboard have been reproduced in
> a clean Python 3.12 environment and tested locally and after deployment on
> desktop and mobile.

[Open the live Streamlit dashboard](https://abrahamkaunda-predictive-maintenance.streamlit.app/)

![Predictive Maintenance Analytics dashboard overview](assets/dashboard-overview.png)

## Project boundaries

- The observations are synthetic; they are not real factory telemetry.
- The model demonstrates classification; it does not forecast remaining useful
  life or prescribe maintenance.
- Failure-mode labels will not be used as predictors of `Machine failure`,
  because doing so would leak target information.
- The project is educational and portfolio-focused, not production-ready.

## Current workflow

```text
Official UCI CSV
      ↓
Schema and value validation
      ↓
Validation summary
      ↓
Parquet dataset for analysis
      ↓
DuckDB SQL summaries
      ↓
Focused exploratory notebook and reviewable reports
      ↓
Leakage-safe scikit-learn pipelines
      ↓
Training-fold cross-validation and held-out evaluation
      ↓
Responsive Streamlit dashboard and educational model-score demo
```

The validator checks required columns, missing values, identifier uniqueness,
finite numeric measurements, product-type categories, non-negative tool wear
and binary target fields. Relationships between `Machine failure` and the five
failure-mode labels are reported for investigation rather than silently edited.

The Stage 1 run validated 10,000 rows and found 339 machine-failure labels, a
positive-class rate of 3.39%. This imbalance will shape the later evaluation
strategy; accuracy alone will not be treated as sufficient evidence.

## Verified exploratory findings

- No missing values or duplicate identifiers were found.
- Machine failures represent 3.39% of observations, confirming substantial
  class imbalance.
- The observed failure rate is 3.92% for type L, 2.77% for type M and 2.09% for
  type H. These groups have different sample sizes and the differences are not
  interpreted as causal.
- Failure-labelled rows have higher mean torque (50.17 Nm versus 39.63 Nm),
  higher mean tool wear (143.78 minutes versus 106.69 minutes) and lower mean
  rotational speed (1,496.49 rpm versus 1,540.26 rpm).
- Heat dissipation failure is the most frequent named mode with 115 recorded
  occurrences. Failure-mode fields can overlap and are not predictors for the
  overall failure model.

All findings describe the synthetic source dataset only.

## Baseline model evaluation

The modelling stage compares a prior-based dummy classifier with a class-
weighted logistic-regression pipeline. Identifiers, the overall target and all
five named failure-mode outcomes are excluded from predictors. Three derived
features—temperature difference, mechanical power and tool-wear torque—are
calculated inside the pipeline from permitted measurements.

The held-out test set contains 2,000 observations and 68 failures. At the
unchanged 0.50 threshold:

| Model | Accuracy | Balanced accuracy | Precision | Recall | F1 | Average precision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Dummy prior | 0.966 | 0.500 | 0.000 | 0.000 | 0.000 | 0.034 |
| Logistic regression | 0.859 | 0.870 | 0.179 | 0.882 | 0.298 | 0.430 |

The dummy result shows why ordinary accuracy is misleading: it misses every
failure. Logistic regression detects 60 of 68 failures, but it also produces
274 false positives. No maintenance-cost assumptions have been supplied to
judge that trade-off, the test set was not used for threshold selection and the
model probabilities have not been calibrated. See `reports/modelling/` for
cross-validation results, confusion matrices and coefficient caveats.

![Precision-recall curve and confusion matrix](assets/model-evaluation.png)

## Dashboard

The Streamlit interface presents the work in six focused sections:

- **Overview:** project scope, workflow and boundaries
- **Data quality:** validation coverage and retained label inconsistencies
- **Exploration:** target balance, product-type rates, measurements and modes
- **Model evaluation:** baseline comparison, imbalanced metrics and confusion
  matrix, including a precision–recall curve against the no-skill baseline
- **Model demo:** an interactive synthetic record scored by the documented
  pipeline
- **Methodology:** technology choices, attribution and limitations

The demo deliberately calls its output an uncalibrated model score. It does not
return a diagnosis, future-failure forecast or maintenance recommendation. The
dashboard uses Streamlit's native accessible controls, responsive layout and
theme support. It has been checked at desktop and 390-pixel mobile widths.

## Repository structure

```text
predictive-maintenance-analytics/
├── README.md
├── app.py                       # Streamlit entry point
├── requirements.txt
├── requirements-dev.txt
├── data/
│   ├── README.md
│   ├── raw/
│   └── processed/
├── notebooks/                   # Focused exploratory notebook
├── reports/                     # Generated, reviewable analysis summaries
├── sql/                         # Reviewed DuckDB analysis queries
├── src/
│   ├── analysis.py
│   ├── dashboard.py
│   ├── data_validation.py
│   ├── evaluation.py
│   ├── feature_engineering.py
│   ├── modelling.py
│   └── preprocessing.py
├── tests/
└── assets/
```

## Run locally

```bash
python -m venv .venv
python -m pip install -r requirements-dev.txt
python -m src.preprocessing
python -m src.analysis
python -m src.modelling
python -m pytest
streamlit run app.py
```

The preparation command reads `data/raw/ai4i2020.csv`, validates it and writes
`data/processed/ai4i2020.parquet`. The analysis command executes the SQL files
against Parquet with DuckDB and refreshes the descriptive tables under
`reports/`. The modelling command reproduces the split, cross-validation,
held-out metrics and fitted educational pipeline.

Open `http://localhost:8501` after starting Streamlit. On first use, the app
rebuilds the small logistic-regression pipeline from the documented training
split and caches it for the session, keeping deployment independent of a
version-sensitive binary model file.

## Deployment configuration

The dashboard is deployed on Streamlit Community Cloud at
[abrahamkaunda-predictive-maintenance.streamlit.app](https://abrahamkaunda-predictive-maintenance.streamlit.app/)
with:

- repository branch: `main`
- app entry point: `app.py`
- Python version: `3.12`
- runtime dependencies: pinned in `requirements.txt`
- external system packages: none
- secrets or environment variables: none

The entry point and dependency file remain at the repository root, and all app
paths are derived portably from the project location. See Streamlit's official
[file-organization](https://docs.streamlit.io/deploy/streamlit-community-cloud/deploy-your-app/file-organization)
and [deployment](https://docs.streamlit.io/deploy/streamlit-community-cloud/deploy-your-app/deploy)
guidance.

## Dataset attribution

Matzka, S. (2020). *AI4I 2020 Predictive Maintenance Dataset* [Dataset]. UCI
Machine Learning Repository. https://doi.org/10.24432/C5HS5C

The dataset is distributed under the Creative Commons Attribution 4.0
International licence. See [`data/README.md`](data/README.md) for provenance and
field-level notes. Project code is released under the MIT licence; the dataset
retains its separate UCI attribution and CC BY 4.0 terms.
