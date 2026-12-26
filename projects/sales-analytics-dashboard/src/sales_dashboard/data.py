"""Synthetic sales dataset generation.

The dashboard ships with a self-contained, deterministic data generator so the
project runs offline with zero external dependencies or credentials. The output
is a tidy, transaction-level :class:`pandas.DataFrame` that mimics the shape of a
real order-line export from an ERP or e-commerce backend.

Realism is baked in on purpose:

* multi-year daily coverage with a gentle year-over-year growth trend,
* a seasonal curve (Q4 uplift, summer dip) plus a weekly weekday/weekend rhythm,
* per-region demand weighting and per-channel margin profiles,
* product catalogue spanning several categories with distinct price bands,
* occasional promotional discounts that depress unit price and lift volume.

Swapping in a live source is a one-function change: implement a loader that
returns a DataFrame with the same columns (see :data:`SCHEMA`) and hand it to the
app in place of :func:`generate_sales`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

import numpy as np
import pandas as pd

# --- Dataset span ---------------------------------------------------------
DATASET_START = date(2022, 1, 1)
DATASET_END = date(2024, 12, 31)

# --- Dimension catalogues -------------------------------------------------
# Region weights model uneven market size; they are normalised at runtime.
REGIONS: dict[str, float] = {
    "North America": 1.00,
    "Europe": 0.85,
    "Asia Pacific": 0.70,
    "Latin America": 0.40,
    "Middle East & Africa": 0.30,
}

# Sales channels with a relative volume weight and a gross-margin rate.
CHANNELS: dict[str, dict[str, float]] = {
    "Online": {"weight": 0.45, "margin": 0.46},
    "Retail": {"weight": 0.30, "margin": 0.38},
    "Wholesale": {"weight": 0.15, "margin": 0.28},
    "Partner": {"weight": 0.10, "margin": 0.33},
}

# Product catalogue: category -> {product name: base unit price}.
CATALOG: dict[str, dict[str, float]] = {
    "Laptops": {
        "Aurora 13 Ultrabook": 1299.0,
        "Aurora 15 Pro": 1699.0,
        "Vertex Gaming 17": 2199.0,
    },
    "Phones": {
        "Pulse X": 899.0,
        "Pulse X Mini": 699.0,
        "Pulse Note": 1099.0,
    },
    "Audio": {
        "EchoBuds Pro": 199.0,
        "Studio Over-Ear": 349.0,
        "SoundBar One": 279.0,
    },
    "Wearables": {
        "FitBand Active": 129.0,
        "Chrono Smartwatch": 399.0,
    },
    "Accessories": {
        "AnyPort Hub": 79.0,
        "GlideMouse": 59.0,
        "TypePro Keyboard": 119.0,
        "PowerCell 20K": 49.0,
    },
}

# Column order / contract that any replacement data source must satisfy.
SCHEMA: tuple[str, ...] = (
    "order_id",
    "date",
    "year",
    "month",
    "region",
    "channel",
    "category",
    "product",
    "units",
    "unit_price",
    "discount",
    "revenue",
    "cost",
    "profit",
)


@dataclass(frozen=True)
class DatasetConfig:
    """Knobs that control the shape of the generated dataset.

    Attributes:
        start: First calendar day to include (inclusive).
        end: Last calendar day to include (inclusive).
        avg_orders_per_day: Baseline mean number of orders on a typical day
            before seasonal, weekly and trend multipliers are applied.
        annual_growth: Fractional year-over-year growth applied to daily volume
            (``0.18`` == +18% per year).
        promo_probability: Per-order chance the line carries a promotional
            discount.
        seed: Seed for the random generator; fixing it makes output reproducible.
    """

    start: date = DATASET_START
    end: date = DATASET_END
    avg_orders_per_day: int = 120
    annual_growth: float = 0.18
    promo_probability: float = 0.22
    seed: int = 20260101
    _regions: dict[str, float] = field(default_factory=lambda: REGIONS, repr=False)

    def __post_init__(self) -> None:  # pragma: no cover - trivial guard
        if self.end < self.start:
            raise ValueError("end date must not precede start date")
        if self.avg_orders_per_day <= 0:
            raise ValueError("avg_orders_per_day must be positive")


def _seasonal_factor(days: np.ndarray) -> np.ndarray:
    """Return a smooth yearly seasonality multiplier for each day-of-year."""
    # Peak near late November (Black Friday / holiday), trough in mid-summer.
    doy = (days % 365).astype(float)
    holiday = 1.0 + 0.35 * np.exp(-(((doy - 330) / 28.0) ** 2))
    summer_dip = 1.0 - 0.12 * np.exp(-(((doy - 200) / 45.0) ** 2))
    return holiday * summer_dip


def _weekly_factor(weekdays: np.ndarray) -> np.ndarray:
    """Weekday rhythm: quiet Mondays, strong Thu-Sat."""
    # Monday=0 .. Sunday=6
    profile = np.array([0.88, 0.92, 0.98, 1.06, 1.15, 1.10, 0.95])
    return profile[weekdays]


def _flatten_catalog() -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return parallel arrays of (product, category, base_price)."""
    products, categories, prices = [], [], []
    for category, items in CATALOG.items():
        for product, price in items.items():
            products.append(product)
            categories.append(category)
            prices.append(price)
    return (
        np.array(products, dtype=object),
        np.array(categories, dtype=object),
        np.array(prices, dtype=float),
    )


def generate_sales(config: DatasetConfig | None = None) -> pd.DataFrame:
    """Generate a deterministic, transaction-level sales dataset.

    Args:
        config: Generation parameters; a sensible default is used when omitted.

    Returns:
        A DataFrame with one row per order line, conforming to :data:`SCHEMA`.
        ``date`` is a timezone-naive ``datetime64[ns]`` column and the monetary
        columns (``revenue``, ``cost``, ``profit``) are rounded to cents.
    """
    config = config or DatasetConfig()
    rng = np.random.default_rng(config.seed)

    dates = pd.date_range(config.start, config.end, freq="D")
    n_days = len(dates)
    day_index = np.arange(n_days)

    # Per-day expected order volume: baseline * trend * season * week.
    years_elapsed = day_index / 365.0
    trend = (1.0 + config.annual_growth) ** years_elapsed
    season = _seasonal_factor(day_index)
    week = _weekly_factor(dates.weekday.to_numpy())
    daily_lambda = config.avg_orders_per_day * trend * season * week
    orders_per_day = rng.poisson(daily_lambda)
    total_orders = int(orders_per_day.sum())

    # Expand the per-day counts into a flat per-order date vector.
    order_dates = np.repeat(dates.to_numpy(), orders_per_day)

    # --- Dimension sampling -------------------------------------------------
    region_names = np.array(list(REGIONS.keys()), dtype=object)
    region_probs = np.array(list(REGIONS.values()), dtype=float)
    region_probs = region_probs / region_probs.sum()
    regions = rng.choice(region_names, size=total_orders, p=region_probs)

    channel_names = np.array(list(CHANNELS.keys()), dtype=object)
    channel_weights = np.array([c["weight"] for c in CHANNELS.values()], dtype=float)
    channel_weights = channel_weights / channel_weights.sum()
    channel_margins = np.array([c["margin"] for c in CHANNELS.values()], dtype=float)
    channel_idx = rng.choice(len(channel_names), size=total_orders, p=channel_weights)
    channels = channel_names[channel_idx]

    products, categories, base_prices = _flatten_catalog()
    # Weight cheaper accessories to sell in higher counts than flagship devices.
    product_weights = 1.0 / np.sqrt(base_prices)
    product_weights = product_weights / product_weights.sum()
    product_idx = rng.choice(len(products), size=total_orders, p=product_weights)

    # --- Line economics -----------------------------------------------------
    unit_prices = base_prices[product_idx]
    # Units per order: cheap items ship in larger baskets.
    unit_lambda = np.clip(6.0 / np.sqrt(unit_prices) * 20.0, 1.0, 8.0)
    units = 1 + rng.poisson(np.maximum(unit_lambda - 1.0, 0.2))

    # Promotional discounts on a subset of lines. Round the discount up front so
    # every downstream figure is derived from the exact value stored in the frame
    # -- this keeps the revenue/cost/profit accounting identities exact to the cent.
    has_promo = rng.random(total_orders) < config.promo_probability
    discount = np.where(has_promo, rng.uniform(0.05, 0.30, total_orders), 0.0)
    discount = np.round(discount, 4)
    # A modest volume lift accompanies discounted lines.
    units = np.where(has_promo, units + rng.integers(0, 3, total_orders), units)

    effective_price = unit_prices * (1.0 - discount)
    revenue = np.round(effective_price * units, 2)
    margin = channel_margins[channel_idx]
    cost = np.round(revenue * (1.0 - margin), 2)
    # Derive profit from the already-rounded revenue and cost so that
    # revenue == cost + profit holds exactly.
    profit = np.round(revenue - cost, 2)

    order_dates_pd = pd.to_datetime(order_dates)
    frame = pd.DataFrame(
        {
            "order_id": np.arange(1, total_orders + 1),
            "date": order_dates_pd,
            "year": order_dates_pd.year,
            "month": order_dates_pd.to_period("M").astype(str),
            "region": regions,
            "channel": channels,
            "category": categories[product_idx],
            "product": products[product_idx],
            "units": units.astype(int),
            "unit_price": np.round(unit_prices, 2),
            "discount": discount,
            "revenue": revenue,
            "cost": cost,
            "profit": profit,
        }
    )
    return frame.loc[:, list(SCHEMA)].reset_index(drop=True)
