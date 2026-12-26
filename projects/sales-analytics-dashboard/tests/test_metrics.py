"""Tests for filtering and metric aggregation."""

from __future__ import annotations

from datetime import date

import pandas as pd
import pytest

from sales_dashboard import (
    FilterSpec,
    apply_filters,
    channel_breakdown,
    compute_kpis,
    region_breakdown,
    revenue_time_series,
    top_products,
)


# --- apply_filters --------------------------------------------------------
def test_filter_does_not_mutate_input(sales: pd.DataFrame) -> None:
    before = sales.copy(deep=True)
    apply_filters(sales, FilterSpec(regions=("Europe",)))
    pd.testing.assert_frame_equal(sales, before)


def test_empty_filter_returns_all_rows(sales: pd.DataFrame) -> None:
    out = apply_filters(sales, FilterSpec())
    assert len(out) == len(sales)


def test_region_filter(sales: pd.DataFrame) -> None:
    out = apply_filters(sales, FilterSpec(regions=("Europe",)))
    assert set(out["region"].unique()) == {"Europe"}
    assert len(out) < len(sales)


def test_multi_dimension_filter(sales: pd.DataFrame) -> None:
    spec = FilterSpec(regions=("Europe", "Asia Pacific"), categories=("Audio",))
    out = apply_filters(sales, spec)
    assert set(out["region"].unique()).issubset({"Europe", "Asia Pacific"})
    assert set(out["category"].unique()) == {"Audio"}


def test_date_bounds_inclusive(sales: pd.DataFrame) -> None:
    spec = FilterSpec(start=date(2023, 3, 1), end=date(2023, 3, 31))
    out = apply_filters(sales, spec)
    assert out["date"].min() >= pd.Timestamp("2023-03-01")
    assert out["date"].max() < pd.Timestamp("2023-04-01")
    # Every March row is retained (end day fully included).
    march = sales[(sales["date"] >= "2023-03-01") & (sales["date"] < "2023-04-01")]
    assert len(out) == len(march)


def test_filter_partition_is_exhaustive(sales: pd.DataFrame) -> None:
    regions = sorted(sales["region"].unique())
    total = sum(len(apply_filters(sales, FilterSpec(regions=(r,)))) for r in regions)
    assert total == len(sales)


def test_impossible_filter_yields_empty(sales: pd.DataFrame) -> None:
    out = apply_filters(sales, FilterSpec(start=date(2019, 1, 1), end=date(2019, 1, 2)))
    assert out.empty


# --- compute_kpis ---------------------------------------------------------
def test_kpis_sum_to_totals(sales: pd.DataFrame) -> None:
    kpis = compute_kpis(sales)
    assert kpis["revenue"].value == pytest.approx(sales["revenue"].sum())
    assert kpis["profit"].value == pytest.approx(sales["profit"].sum())
    assert kpis["units"].value == pytest.approx(sales["units"].sum())
    assert kpis["orders"].value == sales["order_id"].nunique()


def test_kpi_derived_ratios(sales: pd.DataFrame) -> None:
    kpis = compute_kpis(sales)
    expected_aov = sales["revenue"].sum() / sales["order_id"].nunique()
    expected_margin = sales["profit"].sum() / sales["revenue"].sum()
    assert kpis["avg_order_value"].value == pytest.approx(expected_aov)
    assert kpis["profit_margin"].value == pytest.approx(expected_margin)


def test_kpi_deltas_none_without_comparison(sales: pd.DataFrame) -> None:
    kpis = compute_kpis(sales)
    assert all(k.delta is None for k in kpis.values())


def test_kpi_delta_sign_and_magnitude() -> None:
    cur = pd.DataFrame(
        {"order_id": [1, 2], "revenue": [100.0, 100.0], "profit": [40.0, 40.0], "units": [2, 2]}
    )
    prev = pd.DataFrame(
        {"order_id": [1], "revenue": [100.0], "profit": [40.0], "units": [2]}
    )
    kpis = compute_kpis(cur, comparison=prev)
    assert kpis["revenue"].delta == pytest.approx(1.0)  # doubled -> +100%


def test_kpis_on_empty_frame() -> None:
    empty = pd.DataFrame(
        {c: pd.Series(dtype="float64") for c in ["order_id", "revenue", "profit", "units"]}
    )
    kpis = compute_kpis(empty)
    assert kpis["revenue"].value == 0.0
    assert kpis["avg_order_value"].value == 0.0
    assert kpis["profit_margin"].value == 0.0


# --- revenue_time_series --------------------------------------------------
def test_time_series_preserves_total(sales: pd.DataFrame) -> None:
    series = revenue_time_series(sales, freq="MS")
    assert series["revenue"].sum() == pytest.approx(sales["revenue"].sum())
    assert series["date"].is_monotonic_increasing


def test_time_series_granularity_row_counts(sales: pd.DataFrame) -> None:
    monthly = revenue_time_series(sales, freq="MS")
    daily = revenue_time_series(sales, freq="D")
    assert len(daily) >= len(monthly)


def test_time_series_empty_frame() -> None:
    empty = apply_filters(
        pd.DataFrame(
            {"date": pd.to_datetime([]), "revenue": [], "profit": [], "order_id": []}
        ),
        FilterSpec(),
    )
    series = revenue_time_series(empty)
    assert series.empty
    assert list(series.columns) == ["date", "revenue", "profit", "orders"]


# --- top_products ---------------------------------------------------------
def test_top_products_sorted_and_capped(sales: pd.DataFrame) -> None:
    ranked = top_products(sales, limit=5, by="revenue")
    assert len(ranked) <= 5
    assert ranked["revenue"].is_monotonic_decreasing


def test_top_products_totals_match_groupby(sales: pd.DataFrame) -> None:
    ranked = top_products(sales, limit=1000, by="revenue")
    assert ranked["revenue"].sum() == pytest.approx(sales["revenue"].sum())


def test_top_products_by_units(sales: pd.DataFrame) -> None:
    ranked = top_products(sales, limit=3, by="units")
    assert ranked["units"].is_monotonic_decreasing


def test_top_products_invalid_by(sales: pd.DataFrame) -> None:
    with pytest.raises(ValueError):
        top_products(sales, by="nonsense")


# --- region / channel breakdown ------------------------------------------
def test_region_breakdown_shares_sum_to_one(sales: pd.DataFrame) -> None:
    breakdown = region_breakdown(sales)
    assert breakdown["revenue_share"].sum() == pytest.approx(1.0)
    assert breakdown["revenue"].is_monotonic_decreasing


def test_region_breakdown_covers_all_regions(sales: pd.DataFrame) -> None:
    breakdown = region_breakdown(sales)
    assert set(breakdown["region"]) == set(sales["region"].unique())


def test_channel_breakdown_margin_bounds(sales: pd.DataFrame) -> None:
    breakdown = channel_breakdown(sales)
    assert (breakdown["profit_margin"] > 0).all()
    assert (breakdown["profit_margin"] < 1).all()
    assert breakdown["revenue"].sum() == pytest.approx(sales["revenue"].sum())


def test_breakdowns_empty_frame() -> None:
    empty = pd.DataFrame(
        {c: pd.Series(dtype="float64") for c in
         ["order_id", "region", "channel", "revenue", "profit"]}
    )
    assert region_breakdown(empty).empty
    assert channel_breakdown(empty).empty
