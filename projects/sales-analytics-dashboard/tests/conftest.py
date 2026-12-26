"""Shared pytest fixtures.

Adds the ``src/`` layout to the import path and exposes a small, fast dataset so
the suite runs in well under a second while still exercising real generation.
"""

from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import pandas as pd
import pytest

SRC = Path(__file__).resolve().parents[1] / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from sales_dashboard import DatasetConfig, generate_sales  # noqa: E402


@pytest.fixture(scope="session")
def config() -> DatasetConfig:
    """A compact, fully-deterministic dataset config for the test suite."""
    return DatasetConfig(
        start=date(2023, 1, 1),
        end=date(2023, 6, 30),
        avg_orders_per_day=40,
        seed=7,
    )


@pytest.fixture(scope="session")
def sales(config: DatasetConfig) -> pd.DataFrame:
    """Session-scoped generated dataset shared across tests."""
    return generate_sales(config)
