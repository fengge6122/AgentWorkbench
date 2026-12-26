# Model artefacts

`python -m src.modelling` writes the fitted logistic-regression pipeline here.
Binary artefacts are ignored by Git because the documented training workflow
reproduces them. The saved pipeline is an educational project artefact, not a
production model, and joblib files should never be loaded from untrusted sources.
