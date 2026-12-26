# Sales Analytics Dashboard

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![Streamlit](https://img.shields.io/badge/Streamlit-1.30%2B-FF4B4B?logo=streamlit&logoColor=white)
![Plotly](https://img.shields.io/badge/Plotly-charts-3F4F75?logo=plotly&logoColor=white)
![Tests](https://img.shields.io/badge/tests-35%20passing-2a78d6)
![License](https://img.shields.io/badge/license-MIT-1baf7a)

An interactive, single-page **sales analytics dashboard** built with
[Streamlit](https://streamlit.io/), [pandas](https://pandas.pydata.org/) and
[Plotly](https://plotly.com/python/). It turns a multi-year, transaction-level
sales dataset into a filterable board of KPIs, trends and drill-downs — the kind
of internal tool a commercial team lives in day to day.

The project ships with a **deterministic synthetic data generator** (≈175k order
lines spanning 2022–2024, five regions, five product categories, four sales
channels) so it runs offline with zero credentials or external APIs. All of the
data and analytics logic lives in an importable, unit-tested package; the
Streamlit file is a thin presentation layer on top.

---

## Highlights

- **Sidebar filters** — date range, region, product category, sales channel, and
  a time-granularity switch (daily / weekly / monthly / quarterly). Every chart,
  KPI and table reacts instantly.
- **KPI header** — six headline tiles (revenue, profit, orders, units, average
  order value, profit margin), each with a **period-over-period delta** computed
  against the preceding equal-length window.
- **Revenue & profit trend** — a resampled dual-line area chart with a unified
  hover crosshair.
- **Top products** — horizontal bar ranking, coloured by category.
- **Region breakdown** — donut chart of revenue share by region.
- **Channel performance** — revenue-by-channel bar with profit-margin on hover.
- **Filtered transaction table** — formatted, paged preview plus a one-click
  **CSV download** of the full current selection.
- **`st.cache_data`** on dataset generation and filtering, so reruns are instant.
- **Colour-blind-safe palette** — a validated, fixed-order categorical scheme
  shared by the chart theme and Streamlit chrome so everything reads as one
  system.

---

## UI at a glance

```
┌──────────────┬──────────────────────────────────────────────────────────────┐
│  FILTERS     │  Sales Analytics Dashboard                                    │
│              │  Multi-year revenue, profit and channel performance …         │
│  Date range  │ ┌────────┬────────┬────────┬────────┬────────┬────────┐       │
│  [▓▓▓▓▓▓░░]   │ │Revenue │Profit  │Orders  │Units   │AOV     │Margin  │       │
│              │ │$95.4M  │$41.0M  │120,480 │512,300 │  $792  │ 43.0%  │       │
│  Regions     │ │ +12.4% │ +11.1% │ +8.2%  │ +9.0%  │ +3.9%  │ +0.4pp │       │
│  [All ▾]     │ └────────┴────────┴────────┴────────┴────────┴────────┘       │
│              │  Revenue & profit over time                                   │
│  Categories  │   $ ╭──────────╮        ╭───╮      revenue ▁▂▃▅▇█▇▅           │
│  [All ▾]     │     ╰────╯ ╰────╯ ╰──────╯   ╰──   profit  ▁▁▂▃▄▅▄▃           │
│              │  ┌───────────────────────────┬──────────────────────┐         │
│  Channels    │  │ Top products (bar)        │  Revenue by region   │         │
│  [All ▾]     │  │ Aurora 15 Pro   ███████   │      (donut)         │         │
│              │  │ Pulse Note      ██████     │   NA 34% · EU 27% …  │         │
│  Granularity │  │ Vertex Gaming   █████      │                      │         │
│  ○D ○W ●M ○Q │  └───────────────────────────┴──────────────────────┘         │
│              │  Channel performance (bar) · Transaction table + [⬇ CSV]      │
└──────────────┴──────────────────────────────────────────────────────────────┘
```

---

## Tech stack

| Layer            | Choice                                             |
|------------------|----------------------------------------------------|
| App framework    | Streamlit                                          |
| Data & analytics | pandas, NumPy                                       |
| Charts           | Plotly (Graph Objects + Express)                   |
| Testing          | pytest                                             |
| Packaging        | `pyproject.toml`, `src/` layout                    |
| Language         | Python 3.10+                                        |

---

## Getting started

### 1. Clone and create a virtual environment

```bash
git clone <your-fork-url> streamlit-sales-dashboard
cd streamlit-sales-dashboard

python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
# …or, to also install the test tooling and the package itself:
pip install -e ".[dev]"
```

### 3. Launch the dashboard

```bash
streamlit run app.py
```

Streamlit prints a local URL (default <http://localhost:8501>). Open it in your
browser and start slicing the data from the sidebar. The first load generates and
caches the dataset; subsequent interactions are instant.

---

## Testing & validation

The analytics core is decoupled from Streamlit and fully unit-tested. Run the
suite with:

```bash
pytest            # 35 tests: data generation, filters, aggregations, app import
```

What the suite covers:

- **Data generation** — schema/dtypes, determinism under a fixed seed, date
  bounds, and the exact `revenue == cost + profit` accounting identity.
- **Filtering** — immutability of inputs, inclusive date bounds, multi-dimension
  combinations, exhaustive partitioning, and empty-result handling.
- **Aggregations** — KPI totals and derived ratios, period-over-period deltas,
  time-series totals preserved across resampling, product ranking, and region /
  channel breakdowns (shares summing to 1, margin bounds).
- **Headless smoke test** — importing `app.py` executes its top-level Streamlit
  setup and Plotly template registration without a server, catching regressions
  in CI.

To additionally confirm the app boots end-to-end (headless server, short
timeout):

```bash
streamlit run app.py --server.headless true --server.port 8599 &
sleep 12 && curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8599/   # -> 200
kill %1
```

---

## Project structure

```
streamlit-sales-dashboard/
├── app.py                          # Streamlit presentation layer (thin)
├── src/
│   └── sales_dashboard/
│       ├── __init__.py             # Public API re-exports
│       ├── data.py                 # Deterministic synthetic dataset generator
│       ├── metrics.py              # Filtering + metric aggregation (pure pandas)
│       └── theme.py                # Shared, validated Plotly colour theme
├── tests/
│   ├── conftest.py                 # Fixtures (fast, seeded dataset)
│   ├── test_data.py                # Dataset generation tests
│   ├── test_metrics.py             # Filter + aggregation tests
│   └── test_smoke.py               # Headless app-import smoke test
├── .streamlit/
│   └── config.toml                 # Theme + headless server config
├── pyproject.toml                  # Packaging, pytest & tooling config
├── requirements.txt                # Runtime dependencies
├── requirements-dev.txt            # Runtime + test dependencies
├── LICENSE                         # MIT
└── README.md
```

---

## Using your own data

The generator is intentionally isolated behind one function. To point the
dashboard at a real source, implement a loader that returns a DataFrame with the
columns declared in `src/sales_dashboard/data.py` (`SCHEMA`) — for example:

```python
import pandas as pd

def load_sales() -> pd.DataFrame:
    df = pd.read_parquet("s3://warehouse/order_lines.parquet")
    # ensure the SCHEMA columns and dtypes, then return
    return df
```

Swap the body of `load_data()` in `app.py` to call it. Because the filtering and
metric functions in `metrics.py` operate on the schema rather than the source,
nothing else changes and the existing tests keep guarding the contract.

---

## Design notes

- **`src/` layout** keeps the importable package cleanly separated from the app
  entry point and test code, and matches how the package is installed (`pip
  install -e .`).
- **Pure functions** — every aggregation takes a DataFrame and returns a new one,
  never mutating its input, which makes the logic trivially testable and cache-safe.
- **Determinism** — a seeded NumPy generator means the dataset (and therefore
  every screenshot and test) is reproducible.
- **One visual system** — chart colours come from a single validated,
  colour-blind-safe palette assigned in fixed order (identity, never rank), with
  a single-hue sequential ramp reserved for magnitude.

---

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 mooceanstudio.
