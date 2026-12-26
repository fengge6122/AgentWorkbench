"""Shared visual language for the dashboard's Plotly charts.

Colours follow a validated, colour-blind-safe categorical palette assigned in a
fixed order (identity, never rank) plus a single-hue sequential ramp for
magnitude encodings. Centralising them here keeps every chart part of one system.
"""

from __future__ import annotations

import plotly.graph_objects as go
import plotly.io as pio

# Fixed-order categorical palette (validated worst adjacent CVD deltaE 24.2).
CATEGORICAL: tuple[str, ...] = (
    "#2a78d6",  # blue
    "#1baf7a",  # aqua
    "#eda100",  # yellow
    "#008300",  # green
    "#4a3aa7",  # violet
    "#e34948",  # red
    "#e87ba4",  # magenta
    "#eb6834",  # orange
)

# Single-hue sequential ramp (blue, light -> dark) for magnitude encodings.
SEQUENTIAL_BLUE: tuple[str, ...] = (
    "#cde2fb",
    "#9ec5f4",
    "#6da7ec",
    "#3987e5",
    "#256abf",
    "#184f95",
    "#0d366b",
)

# Semantic roles.
REVENUE = CATEGORICAL[0]  # blue
PROFIT = CATEGORICAL[1]  # aqua
POSITIVE = "#1baf7a"
NEGATIVE = "#e34948"

INK_PRIMARY = "#1a1a19"
INK_SECONDARY = "#52514e"
GRID = "rgba(120,120,120,0.18)"

_TEMPLATE_NAME = "sales_dashboard"


def register_template() -> str:
    """Register and return the name of the shared Plotly template.

    Registering once and referencing by name keeps per-chart code declarative.
    Safe to call repeatedly.
    """
    template = go.layout.Template()
    template.layout = go.Layout(
        colorway=list(CATEGORICAL),
        font=dict(family="Inter, Segoe UI, system-ui, sans-serif", color=INK_SECONDARY, size=13),
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        margin=dict(l=8, r=8, t=48, b=8),
        hoverlabel=dict(font_size=13, font_family="Inter, Segoe UI, sans-serif"),
        xaxis=dict(showgrid=False, zeroline=False, linecolor=GRID, ticks="outside", tickcolor=GRID),
        yaxis=dict(showgrid=True, gridcolor=GRID, zeroline=False),
        title=dict(font=dict(size=17, color=INK_PRIMARY), x=0.0, xanchor="left"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0),
    )
    pio.templates[_TEMPLATE_NAME] = template
    return _TEMPLATE_NAME
