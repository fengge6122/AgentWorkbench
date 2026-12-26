"""Interactive sales analytics dashboard.

Run with::

    streamlit run app.py

The heavy lifting -- dataset generation, filtering and metric aggregation --
lives in the importable :mod:`sales_dashboard` package under ``src/`` and is
covered by the pytest suite. This file is the thin presentation layer: it wires
those pure functions to Streamlit widgets, caches expensive calls with
``st.cache_data`` and draws the Plotly charts.
"""

from __future__ import annotations

import sys
from datetime import date, timedelta
from pathlib import Path

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

# Make the `src/` package importable whether launched from the repo root or not.
SRC = Path(__file__).resolve().parent / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from sales_dashboard import (  # noqa: E402
    DatasetConfig,
    FilterSpec,
    apply_filters,
    channel_breakdown,
    compute_kpis,
    generate_sales,
    region_breakdown,
    revenue_time_series,
    top_products,
)
from sales_dashboard import theme  # noqa: E402

# --------------------------------------------------------------------------
# Page + data setup
# --------------------------------------------------------------------------
st.set_page_config(
    page_title="Sales Analytics Dashboard",
    page_icon="📊",
    layout="wide",
    initial_sidebar_state="expanded",
)

TEMPLATE = theme.register_template()

_GRANULARITY = {
    "Daily": "D",
    "Weekly": "W-MON",
    "Monthly": "MS",
    "Quarterly": "QS",
}


@st.cache_data(show_spinner="Generating sales dataset…")
def load_data() -> pd.DataFrame:
    """Load the sales dataset once per session and cache it across reruns."""
    return generate_sales(DatasetConfig())


@st.cache_data(show_spinner=False)
def filtered_data(spec: FilterSpec) -> pd.DataFrame:
    """Return the dataset filtered by ``spec`` (cached on the spec's value)."""
    return apply_filters(load_data(), spec)


def _inject_css() -> None:
    st.markdown(
        """
        <style>
        .block-container { padding-top: 2.1rem; padding-bottom: 3rem; }
        div[data-testid="stMetric"] {
            background: rgba(130,130,130,0.06);
            border: 1px solid rgba(130,130,130,0.16);
            border-radius: 14px;
            padding: 16px 18px;
        }
        div[data-testid="stMetricLabel"] p {
            font-size: 0.80rem; font-weight: 600; letter-spacing: .02em;
            text-transform: uppercase; opacity: .72;
        }
        div[data-testid="stMetricValue"] { font-size: 1.7rem; font-weight: 700; }
        .app-title { font-size: 2.0rem; font-weight: 800; margin: 0 0 .1rem 0; }
        .app-subtitle { opacity: .7; margin: 0 0 1.1rem 0; font-size: .98rem; }
        section[data-testid="stSidebar"] { min-width: 310px; }
        </style>
        """,
        unsafe_allow_html=True,
    )


def _money(value: float) -> str:
    """Compact currency formatting (e.g. $1.2M, $84.0K, $512)."""
    for suffix, scale in (("B", 1e9), ("M", 1e6), ("K", 1e3)):
        if abs(value) >= scale:
            return f"${value / scale:,.1f}{suffix}"
    return f"${value:,.0f}"


# --------------------------------------------------------------------------
# Sidebar filters
# --------------------------------------------------------------------------
def sidebar_filters(df: pd.DataFrame) -> tuple[FilterSpec, str]:
    """Render sidebar widgets and return the active filter spec + granularity."""
    st.sidebar.markdown("### Filters")

    data_min = df["date"].min().date()
    data_max = df["date"].max().date()

    default_start = max(data_min, data_max - timedelta(days=365))
    date_range = st.sidebar.date_input(
        "Date range",
        value=(default_start, data_max),
        min_value=data_min,
        max_value=data_max,
        help="Restrict every chart and KPI to orders within this window.",
    )
    if isinstance(date_range, (tuple, list)) and len(date_range) == 2:
        start, end = date_range
    else:  # user mid-selection: a single date was returned
        start = end = date_range if isinstance(date_range, date) else default_start

    regions = st.sidebar.multiselect(
        "Regions",
        options=sorted(df["region"].unique()),
        default=[],
        placeholder="All regions",
    )
    categories = st.sidebar.multiselect(
        "Product categories",
        options=sorted(df["category"].unique()),
        default=[],
        placeholder="All categories",
    )
    channels = st.sidebar.multiselect(
        "Sales channels",
        options=sorted(df["channel"].unique()),
        default=[],
        placeholder="All channels",
    )

    st.sidebar.markdown("---")
    granularity = st.sidebar.radio(
        "Time granularity",
        options=list(_GRANULARITY.keys()),
        index=2,
        horizontal=True,
    )

    st.sidebar.markdown("---")
    st.sidebar.caption(
        f"Dataset: {len(df):,} order lines · "
        f"{data_min:%b %Y} – {data_max:%b %Y}"
    )

    spec = FilterSpec(
        start=start,
        end=end,
        regions=tuple(regions),
        categories=tuple(categories),
        channels=tuple(channels),
    )
    return spec, granularity


def comparison_spec(spec: FilterSpec) -> FilterSpec:
    """Build the preceding equal-length window for period-over-period deltas."""
    if spec.start is None or spec.end is None:
        return spec
    span = spec.end - spec.start
    prev_end = spec.start - timedelta(days=1)
    prev_start = prev_end - span
    return FilterSpec(
        start=prev_start,
        end=prev_end,
        regions=spec.regions,
        categories=spec.categories,
        channels=spec.channels,
    )


# --------------------------------------------------------------------------
# Sections
# --------------------------------------------------------------------------
def kpi_header(current: pd.DataFrame, previous: pd.DataFrame) -> None:
    kpis = compute_kpis(current, comparison=previous)

    def pct(delta: float | None) -> str | None:
        return None if delta is None else f"{delta * 100:+.1f}%"

    cols = st.columns(6)
    specs = [
        ("Revenue", _money(kpis["revenue"].value), kpis["revenue"].delta),
        ("Profit", _money(kpis["profit"].value), kpis["profit"].delta),
        ("Orders", f"{int(kpis['orders'].value):,}", kpis["orders"].delta),
        ("Units sold", f"{int(kpis['units'].value):,}", kpis["units"].delta),
        ("Avg order value", f"${kpis['avg_order_value'].value:,.0f}", kpis["avg_order_value"].delta),
        ("Profit margin", f"{kpis['profit_margin'].value * 100:.1f}%", kpis["profit_margin"].delta),
    ]
    for col, (label, value, delta) in zip(cols, specs):
        col.metric(label, value, pct(delta))


def revenue_trend_chart(df: pd.DataFrame, granularity: str) -> None:
    st.markdown("#### Revenue &amp; profit over time")
    series = revenue_time_series(df, freq=_GRANULARITY[granularity])
    if series.empty:
        st.info("No orders match the current filters.")
        return

    fig = go.Figure()
    fig.add_trace(
        go.Scatter(
            x=series["date"], y=series["revenue"], name="Revenue",
            mode="lines", line=dict(color=theme.REVENUE, width=2.5),
            fill="tozeroy", fillcolor="rgba(42,120,214,0.10)",
            hovertemplate="%{x|%b %d, %Y}<br>Revenue: $%{y:,.0f}<extra></extra>",
        )
    )
    fig.add_trace(
        go.Scatter(
            x=series["date"], y=series["profit"], name="Profit",
            mode="lines", line=dict(color=theme.PROFIT, width=2.5),
            hovertemplate="%{x|%b %d, %Y}<br>Profit: $%{y:,.0f}<extra></extra>",
        )
    )
    fig.update_layout(
        template=TEMPLATE, height=380, hovermode="x unified",
        yaxis_tickprefix="$", yaxis_tickformat="~s",
    )
    st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})


def top_products_chart(df: pd.DataFrame) -> None:
    st.markdown("#### Top products by revenue")
    ranked = top_products(df, limit=10, by="revenue")
    if ranked.empty:
        st.info("No products to display.")
        return

    ranked = ranked.sort_values("revenue")
    fig = px.bar(
        ranked, x="revenue", y="product", orientation="h",
        color="category", color_discrete_sequence=list(theme.CATEGORICAL),
        custom_data=["category", "units", "profit"],
    )
    fig.update_traces(
        marker_line_width=0,
        hovertemplate=(
            "<b>%{y}</b><br>Category: %{customdata[0]}"
            "<br>Revenue: $%{x:,.0f}<br>Units: %{customdata[1]:,}"
            "<br>Profit: $%{customdata[2]:,.0f}<extra></extra>"
        ),
    )
    fig.update_layout(
        template=TEMPLATE, height=420, xaxis_title=None, yaxis_title=None,
        xaxis_tickprefix="$", xaxis_tickformat="~s",
        legend_title_text="Category",
    )
    st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})


def region_chart(df: pd.DataFrame) -> None:
    st.markdown("#### Revenue by region")
    breakdown = region_breakdown(df)
    if breakdown.empty:
        st.info("No regional data to display.")
        return

    fig = px.pie(
        breakdown, names="region", values="revenue", hole=0.58,
        color_discrete_sequence=list(theme.CATEGORICAL),
    )
    fig.update_traces(
        sort=False,
        textposition="outside",
        texttemplate="%{label}<br>%{percent}",
        marker_line=dict(color="rgba(255,255,255,0.6)", width=2),
        hovertemplate="<b>%{label}</b><br>Revenue: $%{value:,.0f}<br>Share: %{percent}<extra></extra>",
    )
    fig.update_layout(template=TEMPLATE, height=420, showlegend=False)
    st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})


def channel_chart(df: pd.DataFrame) -> None:
    st.markdown("#### Channel performance")
    breakdown = channel_breakdown(df)
    if breakdown.empty:
        st.info("No channel data to display.")
        return
    breakdown = breakdown.sort_values("revenue")
    fig = go.Figure(
        go.Bar(
            x=breakdown["revenue"], y=breakdown["channel"], orientation="h",
            marker_color=theme.CATEGORICAL[0],
            customdata=breakdown[["profit", "profit_margin"]].to_numpy(),
            hovertemplate=(
                "<b>%{y}</b><br>Revenue: $%{x:,.0f}"
                "<br>Profit: $%{customdata[0]:,.0f}"
                "<br>Margin: %{customdata[1]:.1%}<extra></extra>"
            ),
        )
    )
    fig.update_layout(
        template=TEMPLATE, height=300, xaxis_title=None, yaxis_title=None,
        xaxis_tickprefix="$", xaxis_tickformat="~s",
    )
    st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})


def data_table(df: pd.DataFrame) -> None:
    st.markdown("#### Transaction detail")
    st.caption(f"{len(df):,} order lines match the current filters.")

    display = df.copy()
    display["date"] = display["date"].dt.strftime("%Y-%m-%d")
    display["discount"] = (display["discount"] * 100).round(1)
    view_cols = [
        "order_id", "date", "region", "channel", "category",
        "product", "units", "unit_price", "discount", "revenue", "profit",
    ]
    st.dataframe(
        display.loc[:, view_cols].head(500),
        use_container_width=True,
        hide_index=True,
        column_config={
            "order_id": st.column_config.NumberColumn("Order", format="%d"),
            "unit_price": st.column_config.NumberColumn("Unit price", format="$%.2f"),
            "discount": st.column_config.NumberColumn("Discount", format="%.1f%%"),
            "revenue": st.column_config.NumberColumn("Revenue", format="$%.2f"),
            "profit": st.column_config.NumberColumn("Profit", format="$%.2f"),
        },
    )
    if len(df) > 500:
        st.caption("Showing the first 500 rows. Download the CSV for the full selection.")

    csv = df.to_csv(index=False).encode("utf-8")
    st.download_button(
        "Download filtered data (CSV)",
        data=csv,
        file_name="sales_filtered.csv",
        mime="text/csv",
        use_container_width=False,
    )


# --------------------------------------------------------------------------
# Layout
# --------------------------------------------------------------------------
def main() -> None:
    _inject_css()
    df = load_data()

    st.markdown('<p class="app-title">Sales Analytics Dashboard</p>', unsafe_allow_html=True)
    st.markdown(
        '<p class="app-subtitle">Multi-year revenue, profit and channel performance '
        "across regions and product lines. Use the sidebar to slice the data.</p>",
        unsafe_allow_html=True,
    )

    spec, granularity = sidebar_filters(df)
    current = filtered_data(spec)
    previous = filtered_data(comparison_spec(spec))

    kpi_header(current, previous)
    st.markdown("")

    revenue_trend_chart(current, granularity)

    left, right = st.columns((3, 2))
    with left:
        top_products_chart(current)
    with right:
        region_chart(current)

    channel_chart(current)
    st.markdown("---")
    data_table(current)


if __name__ == "__main__":
    main()
