# Generated analysis reports

Run the following command from the repository root:

```bash
python -m src.analysis
```

The command executes the reviewed DuckDB queries in `sql/` directly against
the validated Parquet dataset. It writes readable CSV tables to `tables/` and a
small machine-readable summary to `analysis_summary.json`.

These outputs are descriptive. Differences between groups are observations in
this synthetic dataset and are not evidence that a measurement or product type
causes machine failure.

The `modelling/` directory contains Stage 3 cross-validation results, held-out
metrics, confusion matrices, the leakage-safe feature manifest and logistic-
regression coefficients. It also includes the held-out precision–recall curve
data. Its README explains the evaluation trade-offs.
