"""Tests for the synthetic dataset generator."""

from __future__ import annotations

from datetime import date

import pandas as pd
import pytest

from sales_dashboard import DatasetConfig, generate_sales
from sales_dashboard.data import CATALOG, REGIONS, SCHEMA


def test_schema_and_types(sales: pd.DataFrame) -> None:
    assert list(sales.columns) == list(SCHEMA)
    assert pd.api.types.is_datetime64_any_dtype(sales["date"])
    assert pd.api.types.is_integer_dtype(sales["units"])
    assert (sales["units"] >= 1).all()


def test_deterministic_with_seed(config: DatasetConfig) -> None:
    a = generate_sales(config)
    b = generate_sales(config)
    pd.testing.assert_frame_equal(a, b)


def test_different_seed_changes_output(config: DatasetConfig) -> None:
    other = generate_sales(DatasetConfig(start=config.start, end=config.end, seed=999))
    base = generate_sales(config)
    # Row counts or content should differ with a different seed.
    assert not base.equals(other)


def test_dates_within_bounds(sales: pd.DataFrame, config: DatasetConfig) -> None:
    assert sales["date"].min().date() >= config.start
    assert sales["date"].max().date() <= config.end


def test_revenue_accounting_identity(sales: pd.DataFrame) -> None:
    # profit == revenue - cost, to the cent.
    residual = (sales["revenue"] - sales["cost"] - sales["profit"]).abs()
    assert (residual < 0.01).all()


def test_revenue_matches_effective_price(sales: pd.DataFrame) -> None:
    expected = sales["unit_price"] * (1 - sales["discount"]) * sales["units"]
    assert ((sales["revenue"] - expected).abs() < 0.02).all()


def test_dimensions_are_valid(sales: pd.DataFrame) -> None:
    assert set(sales["region"].unique()).issubset(set(REGIONS))
    all_products = {p for items in CATALOG.values() for p in items}
    assert set(sales["product"].unique()).issubset(all_products)


def test_order_ids_unique(sales: pd.DataFrame) -> None:
    assert sales["order_id"].is_unique


def test_invalid_config_rejected() -> None:
    with pytest.raises(ValueError):
        DatasetConfig(start=date(2024, 1, 1), end=date(2023, 1, 1))
    with pytest.raises(ValueError):
        DatasetConfig(avg_orders_per_day=0)


def test_discounts_present_and_bounded(sales: pd.DataFrame) -> None:
    assert (sales["discount"] >= 0).all()
    assert (sales["discount"] < 0.5).all()
    assert (sales["discount"] > 0).any()
