"""Headless smoke test: the Streamlit app module must import cleanly.

Importing ``app`` executes its top-level ``st.set_page_config`` and helper
definitions without a running Streamlit server, catching syntax errors, broken
imports and template registration regressions in CI.
"""

from __future__ import annotations

import importlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def test_app_imports() -> None:
    app = importlib.import_module("app")
    assert hasattr(app, "main")
    assert callable(app.main)


def test_template_registered() -> None:
    import plotly.io as pio

    from sales_dashboard import theme

    name = theme.register_template()
    assert name in pio.templates
