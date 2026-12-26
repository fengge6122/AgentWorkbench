"""Sales dashboard package.

Reusable, framework-agnostic data and analytics building blocks that power the
Streamlit application in ``app.py``. Everything the UI needs -- dataset
generation, filtering and metric aggregation -- lives here so it can be imported,
unit-tested and reused independently of Streamlit.
"""

from __future__ import annotations

from .data import DATASET_END, DATASET_START, DatasetConfig, generate_sales
from .metrics import (
    FilterSpec,
    apply_filters,
    channel_breakdown,
    compute_kpis,
    region_breakdown,
    revenue_time_series,
    top_products,
)

__all__ = [
    "DATASET_END",
    "DATASET_START",
    "DatasetConfig",
    "generate_sales",
    "FilterSpec",
    "apply_filters",
    "channel_breakdown",
    "compute_kpis",
    "region_breakdown",
    "revenue_time_series",
    "top_products",
]

__version__ = "1.0.0"
