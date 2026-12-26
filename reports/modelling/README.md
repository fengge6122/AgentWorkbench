# Stage 3 model evaluation

The models use a reproducible stratified 80/20 split with random state 42. Five-
fold stratified cross-validation is performed on the training portion only. The
held-out test set contains 2,000 observations, including 68 machine failures.

## Why the dummy model matters

The prior-based dummy classifier predicts no failures at the default threshold.
It achieves 96.6% accuracy but zero precision, recall and F1 for the failure
class. This demonstrates why accuracy is misleading for this imbalanced target.

## Logistic-regression result

At the unchanged 0.50 threshold, the class-weighted logistic-regression pipeline
produces the following held-out results:

- balanced accuracy: 0.870
- precision: 0.179
- recall: 0.882
- F1: 0.298
- ROC AUC: 0.939
- average precision: 0.430 (positive prevalence: 0.034)
- confusion matrix: 1,658 true negatives, 274 false positives, 8 false
  negatives and 60 true positives

`precision_recall_curve.csv` records the held-out threshold trade-off used by
the dashboard. The model's average precision is 0.430 compared with the 0.034
positive-class prevalence baseline.

This is a useful educational result, not an operational maintenance model. High
recall is accompanied by many false positives, and no business costs have been
supplied to decide whether that trade-off is acceptable. The threshold was not
tuned on the test set, and predicted probabilities have not been calibrated.

`model_coefficients.csv` supports inspection of the fitted linear model. Because
several engineered measurements are correlated, coefficient magnitude and sign
must not be interpreted as causal importance. Product type H is the reference
level for the one-hot encoded `Type` field.
