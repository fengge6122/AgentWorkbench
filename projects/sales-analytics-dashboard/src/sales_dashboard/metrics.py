"""Filtering and metric aggregation for the sales dashboard.

This module is pure pandas and has no Streamlit dependency, which keeps the
analytics logic unit-testable in isolation. The Streamlit layer wires these
functions to interactive widgets and caches their results.

Design notes:

* Every aggregation accepts an already-filtered frame and never mutates its
  input.
* :func:`compute_kpis` returns period-over-period deltas so the UI can render
  trend arrows without re-deriving comparison windows.
* Empty inputs are handled gracefully (zeros / empty frames) so the dashboard
  never crashes when a filter combination yields no rows.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pandas as pd


@dataclass(frozen=True)
class FilterSpec:
    """Declarative description of the active dashboard filters.

    Attributes:
        start: Inclusive lower bound on the order date.
        end: Inclusive upper bound on the order date.
        regions: Regions to keep; ``None`` or empty means "all regions".
        categories: Categories to keep; ``None`` or empty means "all categories".
        channels: Channels to keep; ``None`` or empty means "all channels".
    """

    start: date | None = None
    end: date | None = None
    regions: tuple[str, ...] | None = None
    categories: tuple[str, ...] | None = None
    channels: tuple[str, ...] | None = None


@dataclass(frozen=True)
class Kpi:
    """A single headline metric with an optional period-over-period delta.

    Attributes:
        value: The metric value for the current selection.
        delta: Fractional change versus the preceding equal-length window, or
            ``None`` when a comparison window is unavailable.
    """

    value: float
    delta: float | None = None


def _as_set(values: tuple[str, ...] | None) -> set[str] | None:
    if not values:
        return None
    return set(values)


def apply_filters(df: pd.DataFrame, spec: FilterSpec) -> pd.DataFrame:
    """Return the subset of ``df`` matching ``spec``.

    The input frame is never modified. Date bounds are inclusive on both ends.

    Args:
        df: Transaction-level sales frame (see :data:`sales_dashboard.data.SCHEMA`).
        spec: The filter selection to apply.

    Returns:
        A new, index-reset DataFrame containing only the matching rows.
    """
    mask = pd.Series(True, index=df.index)

    if spec.start is not None:
        mask &= df["date"] >= pd.Timestamp(spec.start)
    if spec.end is not None:
        # Include the whole end day regardless of any time component.
        end_ts = pd.Timestamp(spec.end) + pd.Timedelta(days=1) - pd.Timedelta(seconds=1)
        mask &= df["date"] <= end_ts

    regions = _as_set(spec.regions)
    if regions is not None:
        mask &= df["region"].isin(regions)

    categories = _as_set(spec.categories)
    if categories is not None:
        mask &= df["category"].isin(categories)

    channels = _as_set(spec.channels)
    if channels is not None:
        mask &= df["channel"].isin(channels)

    return df.loc[mask].reset_index(drop=True)


def _safe_delta(current: float, previous: float) -> float | None:
    """Fractional change from ``previous`` to ``current`` (``None`` if undefined)."""
    if previous == 0:
        return None
    return (current - previous) / previous


def compute_kpis(
    df: pd.DataFrame, comparison: pd.DataFrame | None = None
) -> dict[str, Kpi]:
    """Compute headline KPIs, optionally with period-over-period deltas.

    Args:
        df: The rows for the current selection.
        comparison: Rows for the preceding, equal-length window. When provided,
            each KPI carries a fractional delta versus this baseline.

    Returns:
        Mapping of KPI name to :class:`Kpi`. Keys: ``revenue``, ``profit``,
        ``orders``, ``units``, ``avg_order_value``, ``profit_margin``.
    """
    revenue = float(df["revenue"].sum())
    profit = float(df["profit"].sum())
    orders = int(df["order_id"].nunique())
    units = int(df["units"].sum())
    avg_order_value = revenue / orders if orders else 0.0
    profit_margin = profit / revenue if revenue else 0.0

    def delta_for(metric: str, current: float) -> float | None:
        if comparison is None or comparison.empty:
            return None
        if metric == "revenue":
            base = float(comparison["revenue"].sum())
        elif metric == "profit":
            base = float(comparison["profit"].sum())
        elif metric == "orders":
            base = float(comparison["order_id"].nunique())
        elif metric == "units":
            base = float(comparison["units"].sum())
        elif metric == "avg_order_value":
            base_orders = comparison["order_id"].nunique()
            base = float(comparison["revenue"].sum()) / base_orders if base_orders else 0.0
        elif metric == "profit_margin":
            base_rev = float(comparison["revenue"].sum())
            base = float(comparison["profit"].sum()) / base_rev if base_rev else 0.0
        else:  # pragma: no cover - defensive
            return None
        return _safe_delta(current, base)

    return {
        "revenue": Kpi(revenue, delta_for("revenue", revenue)),
        "profit": Kpi(profit, delta_for("profit", profit)),
        "orders": Kpi(float(orders), delta_for("orders", orders)),
        "units": Kpi(float(units), delta_for("units", units)),
        "avg_order_value": Kpi(avg_order_value, delta_for("avg_order_value", avg_order_value)),
        "profit_margin": Kpi(profit_margin, delta_for("profit_margin", profit_margin)),
    }


def revenue_time_series(df: pd.DataFrame, freq: str = "MS") -> pd.DataFrame:
    """Aggregate revenue and profit into a regular time series.

    Args:
        df: Filtered transaction frame.
        freq: A pandas offset alias for the resampling bucket (``"D"`` daily,
            ``"W"`` weekly, ``"MS"`` month-start, ``"QS"`` quarter-start).

    Returns:
        A frame with columns ``date``, ``revenue``, ``profit`` and ``orders``,
        sorted ascending by date. Empty input yields an empty, correctly-typed
        frame.
    """
    columns = ["date", "revenue", "profit", "orders"]
    if df.empty:
        return pd.DataFrame({c: pd.Series(dtype="float64") for c in columns})

    grouped = (
        df.set_index("date")
        .resample(freq)
        .agg(revenue=("revenue", "sum"), profit=("profit", "sum"), orders=("order_id", "nunique"))
        .reset_index()
    )
    return grouped.loc[:, columns]


def top_products(df: pd.DataFrame, limit: int = 10, by: str = "revenue") -> pd.DataFrame:
    """Rank products by a chosen measure.

    Args:
        df: Filtered transaction frame.
        limit: Maximum number of products to return.
        by: Measure to rank by -- ``"revenue"``, ``"profit"`` or ``"units"``.

    Returns:
        A frame with columns ``product``, ``category``, ``revenue``, ``profit``
        and ``units`` sorted descending by ``by``, capped at ``limit`` rows.
    """
    if by not in {"revenue", "profit", "units"}:
        raise ValueError("`by` must be one of 'revenue', 'profit', 'units'")
    columns = ["product", "category", "revenue", "profit", "units"]
    if df.empty:
        return pd.DataFrame({c: pd.Series(dtype="object" if c in ("product", "category") else "float64") for c in columns})

    ranked = (
        df.groupby(["product", "category"], as_index=False)
        .agg(revenue=("revenue", "sum"), profit=("profit", "sum"), units=("units", "sum"))
        .sort_values(by, ascending=False)
        .head(limit)
        .reset_index(drop=True)
    )
    return ranked.loc[:, columns]


def region_breakdown(df: pd.DataFrame) -> pd.DataFrame:
    """Aggregate revenue, profit and orders by region.

    Returns:
        A frame with columns ``region``, ``revenue``, ``profit``, ``orders`` and
        ``revenue_share`` (fraction of total revenue), sorted descending by
        revenue.
    """
    columns = ["region", "revenue", "profit", "orders", "revenue_share"]
    if df.empty:
        return pd.DataFrame({c: pd.Series(dtype="object" if c == "region" else "float64") for c in columns})

    grouped = (
        df.groupby("region", as_index=False)
        .agg(revenue=("revenue", "sum"), profit=("profit", "sum"), orders=("order_id", "nunique"))
        .sort_values("revenue", ascending=False)
        .reset_index(drop=True)
    )
    total = grouped["revenue"].sum()
    grouped["revenue_share"] = grouped["revenue"] / total if total else 0.0
    return grouped.loc[:, columns]


def channel_breakdown(df: pd.DataFrame) -> pd.DataFrame:
    """Aggregate revenue and profit by sales channel.

    Returns:
        A frame with columns ``channel``, ``revenue``, ``profit`` and
        ``profit_margin``, sorted descending by revenue.
    """
    columns = ["channel", "revenue", "profit", "profit_margin"]
    if df.empty:
        return pd.DataFrame({c: pd.Series(dtype="object" if c == "channel" else "float64") for c in columns})

    grouped = (
        df.groupby("channel", as_index=False)
        .agg(revenue=("revenue", "sum"), profit=("profit", "sum"))
        .sort_values("revenue", ascending=False)
        .reset_index(drop=True)
    )
    grouped["profit_margin"] = grouped.apply(
        lambda r: r["profit"] / r["revenue"] if r["revenue"] else 0.0, axis=1
    )
    return grouped.loc[:, columns]
