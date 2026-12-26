"""Streamlit dashboard for the AI4I predictive maintenance project."""

from __future__ import annotations

import altair as alt
import pandas as pd
import streamlit as st

from src.dashboard import (
    load_dashboard_data,
    load_dashboard_model,
    load_dashboard_reports,
    score_record,
)


st.set_page_config(
    page_title="Predictive Maintenance Analytics",
    page_icon="⚙️",
    layout="wide",
    initial_sidebar_state="auto",
)


@st.cache_data
def cached_data() -> pd.DataFrame:
    return load_dashboard_data()


@st.cache_data
def cached_reports(report_schema_version: int = 2) -> dict[str, object]:
    """Load reports, invalidating Streamlit cache when their schema changes."""
    del report_schema_version
    return load_dashboard_reports()


@st.cache_resource
def cached_model() -> object:
    return load_dashboard_model()


def render_header() -> None:
    st.title("Predictive Maintenance Analytics")
    st.caption("Graduate data science project · Python, DuckDB, scikit-learn and Streamlit")
    st.info(
        "This dashboard uses the synthetic UCI AI4I 2020 dataset. It is an "
        "educational classification project, not a production maintenance system."
    )


def render_overview(data: pd.DataFrame, reports: dict[str, object]) -> None:
    summary = reports["analysis_summary"]
    st.header("Project overview")
    columns = st.columns(4)
    columns[0].metric("Observations", f"{summary['row_count']:,}")
    columns[1].metric("Model input fields", "6")
    columns[2].metric("Failure labels", f"{summary['machine_failures']:,}")
    columns[3].metric(
        "Positive-class rate",
        f"{summary['machine_failure_rate_percentage']:.2f}%",
    )

    st.subheader("From source data to dashboard")
    st.code(
        "UCI CSV → validation → Parquet → DuckDB analysis → "
        "feature pipeline → evaluation → Streamlit",
        language=None,
    )

    left, right = st.columns(2)
    with left:
        st.subheader("What this project demonstrates")
        st.markdown(
            "- Reproducible data validation and Parquet preparation\n"
            "- SQL analysis directly over Parquet with DuckDB\n"
            "- Leakage-safe feature engineering inside a scikit-learn pipeline\n"
            "- Evaluation designed for an imbalanced classification target\n"
            "- Focused unit tests and documented limitations"
        )
    with right:
        st.subheader("What it does not claim")
        st.markdown(
            "- The records are not real factory telemetry\n"
            "- The model does not forecast remaining useful life\n"
            "- A high model score is not a maintenance instruction\n"
            "- Model probabilities are not calibrated\n"
            "- The project is not production-ready"
        )

    with st.expander("Preview the validated dataset"):
        st.dataframe(data.head(20), width="stretch", hide_index=True)


def render_data_quality(reports: dict[str, object]) -> None:
    quality = reports["data_quality"].iloc[0]
    st.header("Data quality")
    columns = st.columns(4)
    columns[0].metric("Missing rows", f"{int(quality['rows_with_missing_values']):,}")
    columns[1].metric("Duplicate UDI", f"{int(quality['duplicate_udi_count']):,}")
    columns[2].metric(
        "Duplicate Product ID",
        f"{int(quality['duplicate_product_id_count']):,}",
    )
    columns[3].metric(
        "Negative tool-wear values",
        f"{int(quality['negative_tool_wear_count']):,}",
    )

    st.subheader("Published label relationships")
    st.warning(
        "The source contains 9 machine-failure labels without a named failure "
        "mode and 18 named failure modes where the overall failure label remains "
        "zero. These rows are retained and reported rather than silently changed."
    )
    relationship_table = pd.DataFrame(
        {
            "Check": [
                "Machine failure without a named mode",
                "Named mode without overall machine failure",
            ],
            "Rows": [
                int(quality["failure_without_recorded_mode"]),
                int(quality["recorded_mode_without_machine_failure"]),
            ],
            "Treatment": ["Retained", "Retained"],
        }
    )
    st.dataframe(relationship_table, width="stretch", hide_index=True)

    st.subheader("Validation coverage")
    st.markdown(
        "The preparation step checks the required schema, row count, missing "
        "values, identifier uniqueness, finite numeric measurements, product-type "
        "categories, non-negative tool wear and binary target fields."
    )


def render_exploration(data: pd.DataFrame, reports: dict[str, object]) -> None:
    st.header("Exploratory analysis")
    st.caption("All patterns below describe the synthetic source dataset and are not causal claims.")

    left, right = st.columns(2)
    with left:
        st.subheader("Target distribution")
        target = reports["target_summary"].copy()
        target["Label"] = target["machine_failure"].map(
            {0: "No machine failure", 1: "Machine failure"}
        )
        st.bar_chart(target, x="Label", y="observation_count", color="#2f80ed")
    with right:
        st.subheader("Observed failure rate by type")
        type_summary = reports["type_summary"].copy()
        st.bar_chart(
            type_summary,
            x="product_type",
            y="failure_rate_percentage",
            color="#ef8354",
        )

    st.subheader("Torque and rotational speed")
    sample = data.sample(n=min(2_500, len(data)), random_state=42).copy()
    sample["Failure label"] = sample["Machine failure"].map(
        {0: "No failure", 1: "Failure"}
    )
    scatter = (
        alt.Chart(sample)
        .mark_circle(opacity=0.48, size=46)
        .encode(
            x=alt.X("Rotational speed [rpm]:Q", title="Rotational speed (rpm)"),
            y=alt.Y("Torque [Nm]:Q", title="Torque (Nm)"),
            color=alt.Color(
                "Failure label:N",
                scale=alt.Scale(
                    domain=["No failure", "Failure"],
                    range=["#4c78a8", "#e45756"],
                ),
            ),
            tooltip=[
                "Type",
                "Rotational speed [rpm]",
                "Torque [Nm]",
                "Tool wear [min]",
                "Failure label",
            ],
        )
        .properties(height=390)
        .interactive()
    )
    st.altair_chart(scatter, width="stretch")
    st.caption("For responsive rendering, the scatter plot shows a reproducible sample of 2,500 rows.")

    left, right = st.columns(2)
    with left:
        st.subheader("Mean measurements by target")
        st.dataframe(
            reports["feature_by_target"],
            width="stretch",
            hide_index=True,
        )
    with right:
        st.subheader("Named failure-mode occurrences")
        st.bar_chart(
            reports["failure_modes"],
            x="failure_mode",
            y="occurrence_count",
            horizontal=True,
            color="#59a14f",
        )
        st.caption("Failure modes can overlap and are excluded from model inputs.")


def render_model_evaluation(reports: dict[str, object]) -> None:
    st.header("Model evaluation")
    metrics = reports["test_metrics"].set_index("model")
    logistic = metrics.loc["logistic_regression"]
    columns = st.columns(4)
    columns[0].metric("Recall", f"{logistic['recall']:.1%}")
    columns[1].metric("Precision", f"{logistic['precision']:.1%}")
    columns[2].metric("Balanced accuracy", f"{logistic['balanced_accuracy']:.1%}")
    columns[3].metric("Average precision", f"{logistic['average_precision']:.1%}")

    st.subheader("Why accuracy alone is misleading")
    st.markdown(
        "The dummy model achieves **96.6% accuracy** by predicting no failures, "
        "but its failure recall is zero. The logistic model intentionally gives "
        "up some overall accuracy to identify 60 of the 68 held-out failures."
    )

    display_metrics = reports["test_metrics"].copy()
    display_metrics["model"] = display_metrics["model"].map(
        {"dummy_prior": "Dummy prior", "logistic_regression": "Logistic regression"}
    )
    metric_columns = [
        "model",
        "accuracy",
        "balanced_accuracy",
        "precision",
        "recall",
        "f1",
        "roc_auc",
        "average_precision",
    ]
    st.dataframe(
        display_metrics.loc[:, metric_columns].style.format(precision=3),
        width="stretch",
        hide_index=True,
    )

    st.subheader("Precision and recall")
    precision_recall = reports["precision_recall_curve"].copy()
    prevalence = float(metrics.loc["dummy_prior", "average_precision"])
    curve = (
        alt.Chart(precision_recall)
        .mark_line(color="#e45756", strokeWidth=3)
        .encode(
            x=alt.X(
                "recall:Q",
                title="Recall",
                scale=alt.Scale(domain=[0, 1]),
            ),
            y=alt.Y(
                "precision:Q",
                title="Precision",
                scale=alt.Scale(domain=[0, 1]),
            ),
            tooltip=[
                alt.Tooltip("recall:Q", format=".3f"),
                alt.Tooltip("precision:Q", format=".3f"),
                alt.Tooltip("threshold:Q", format=".3f"),
            ],
        )
        .properties(height=360)
    )
    baseline_data = pd.DataFrame({"precision": [prevalence]})
    baseline = (
        alt.Chart(baseline_data)
        .mark_rule(color="#8f9bb3", strokeDash=[7, 5], strokeWidth=2)
        .encode(y="precision:Q")
    )
    baseline_label = (
        alt.Chart(baseline_data)
        .mark_text(
            align="left",
            baseline="bottom",
            color="#8f9bb3",
            dx=5,
            dy=-4,
        )
        .encode(
            x=alt.value(0),
            y="precision:Q",
            text=alt.value("No-skill baseline: 3.4%"),
        )
    )
    st.altair_chart(curve + baseline + baseline_label, width="stretch")
    st.caption(
        "The held-out logistic model achieves 43.0% average precision versus a "
        "3.4% positive-class baseline. Moving along the curve changes the balance "
        "between detecting failures and raising false positives."
    )

    st.subheader("Held-out confusion matrix")
    confusion = reports["confusion_matrices"]
    confusion = confusion[confusion["model"] == "logistic_regression"].copy()
    confusion["Actual"] = confusion["actual"].map({0: "No failure", 1: "Failure"})
    confusion["Predicted"] = confusion["predicted"].map(
        {0: "No failure", 1: "Failure"}
    )
    heatmap = (
        alt.Chart(confusion)
        .mark_rect()
        .encode(
            x=alt.X("Predicted:N", sort=["No failure", "Failure"]),
            y=alt.Y("Actual:N", sort=["Failure", "No failure"]),
            color=alt.Color("count:Q", scale=alt.Scale(scheme="blues")),
            tooltip=["Actual", "Predicted", "count"],
        )
        .properties(height=300)
    )
    labels = heatmap.mark_text(fontSize=18).encode(
        text="count:Q",
        color=alt.condition("datum.count > 900", alt.value("white"), alt.value("black")),
    )
    st.altair_chart(heatmap + labels, width="stretch")

    st.warning(
        "At the unchanged 0.50 threshold, the model produces 274 false positives "
        "and misses 8 failures. No business costs were provided to decide whether "
        "that trade-off is acceptable, and the scores are not calibrated probabilities."
    )

    with st.expander("Training-fold cross-validation"):
        st.dataframe(
            reports["cross_validation_metrics"].style.format(
                {"mean": "{:.3f}", "standard_deviation": "{:.3f}"}
            ),
            width="stretch",
            hide_index=True,
        )
    with st.expander("Logistic-regression coefficients"):
        st.caption(
            "Coefficients describe the fitted linear score after scaling. Correlated "
            "features mean their signs and magnitudes are not causal importance."
        )
        st.dataframe(
            reports["model_coefficients"],
            width="stretch",
            hide_index=True,
        )


def render_model_demo(data: pd.DataFrame) -> None:
    st.header("Educational model-score demo")
    st.warning(
        "This interaction returns an uncalibrated model score for a synthetic "
        "example. It is not a diagnosis, prediction of a future event or maintenance advice."
    )

    defaults = data[
        [
            "Air temperature [K]",
            "Process temperature [K]",
            "Rotational speed [rpm]",
            "Torque [Nm]",
            "Tool wear [min]",
        ]
    ].median()

    with st.form("model_demo"):
        left, right = st.columns(2)
        with left:
            product_type = st.selectbox(
                "Product type",
                options=["L", "M", "H"],
                help="Synthetic quality category supplied by the source dataset.",
            )
            air_temperature = st.number_input(
                "Air temperature (K)",
                min_value=float(data["Air temperature [K]"].min()),
                max_value=float(data["Air temperature [K]"].max()),
                value=float(defaults["Air temperature [K]"]),
                step=0.1,
            )
            process_temperature = st.number_input(
                "Process temperature (K)",
                min_value=float(data["Process temperature [K]"].min()),
                max_value=float(data["Process temperature [K]"].max()),
                value=float(defaults["Process temperature [K]"]),
                step=0.1,
            )
        with right:
            rotational_speed = st.number_input(
                "Rotational speed (rpm)",
                min_value=int(data["Rotational speed [rpm]"].min()),
                max_value=int(data["Rotational speed [rpm]"].max()),
                value=int(defaults["Rotational speed [rpm]"]),
                step=1,
            )
            torque = st.number_input(
                "Torque (Nm)",
                min_value=float(data["Torque [Nm]"].min()),
                max_value=float(data["Torque [Nm]"].max()),
                value=float(defaults["Torque [Nm]"]),
                step=0.1,
            )
            tool_wear = st.number_input(
                "Tool wear (minutes)",
                min_value=int(data["Tool wear [min]"].min()),
                max_value=int(data["Tool wear [min]"].max()),
                value=int(defaults["Tool wear [min]"]),
                step=1,
            )
        threshold = st.slider(
            "Display threshold",
            min_value=0.05,
            max_value=0.95,
            value=0.50,
            step=0.05,
            help="For exploration only; this threshold was not selected from business costs.",
        )
        submitted = st.form_submit_button("Calculate model score", type="primary")

    if submitted:
        record = {
            "Type": product_type,
            "Air temperature [K]": air_temperature,
            "Process temperature [K]": process_temperature,
            "Rotational speed [rpm]": rotational_speed,
            "Torque [Nm]": torque,
            "Tool wear [min]": tool_wear,
        }
        score, above_threshold = score_record(cached_model(), record, threshold=threshold)
        st.metric("Uncalibrated model score", f"{score:.1%}")
        if above_threshold:
            st.error("The score is at or above the selected display threshold.")
        else:
            st.success("The score is below the selected display threshold.")
        st.caption(
            "Changing the threshold changes only the displayed classification; "
            "it does not retrain or validate the model."
        )


def render_about() -> None:
    st.header("Methodology and limitations")
    st.subheader("Technology used with a purpose")
    st.markdown(
        "- **pandas and NumPy:** validation, preparation and feature calculations\n"
        "- **Parquet and DuckDB SQL:** compact storage and reproducible analysis\n"
        "- **scikit-learn:** leakage-safe pipelines, baselines and evaluation\n"
        "- **Streamlit and Altair:** accessible interactive presentation\n"
        "- **pytest:** focused tests for validation, analysis, features and modelling"
    )
    st.subheader("Evaluation boundaries")
    st.markdown(
        "The split is stratified and reproducible, but it is not a chronological "
        "deployment simulation. The dataset is synthetic, the positive class is "
        "rare, threshold costs are unknown and probabilities have not been calibrated."
    )
    st.subheader("Dataset attribution")
    st.markdown(
        "Matzka, S. (2020). *AI4I 2020 Predictive Maintenance Dataset*. "
        "[UCI Machine Learning Repository](https://doi.org/10.24432/C5HS5C), "
        "licensed CC BY 4.0."
    )


def main() -> None:
    data = cached_data()
    reports = cached_reports()
    render_header()

    page = st.sidebar.radio(
        "Dashboard section",
        options=[
            "Overview",
            "Data quality",
            "Exploration",
            "Model evaluation",
            "Model demo",
            "Methodology",
        ],
    )
    st.sidebar.caption("AI4I 2020 · Synthetic dataset")

    if page == "Overview":
        render_overview(data, reports)
    elif page == "Data quality":
        render_data_quality(reports)
    elif page == "Exploration":
        render_exploration(data, reports)
    elif page == "Model evaluation":
        render_model_evaluation(reports)
    elif page == "Model demo":
        render_model_demo(data)
    else:
        render_about()


if __name__ == "__main__":
    main()
