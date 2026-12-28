"""Sales dashboard: KPI caliber, multi-dim insights, pandas vs SQL reconciliation,
data-quality/edge cases, and performance at multiple scales with before/after optimization.

Run with the sales312 venv from the project root.
"""
from __future__ import annotations

import json
import sqlite3
import sys
import time
from datetime import date, datetime
from pathlib import Path

import numpy as np
import pandas as pd

_P1 = Path(__file__).resolve().parents[1]
PROJECT = Path(os.environ.get("PROJECT_ROOT") or (_P1 / "source" if (_P1 / "source").is_dir() else _P1))
sys.path.insert(0, str(PROJECT / "src"))

from sales_dashboard import DatasetConfig, generate_sales  # noqa: E402
from sales_dashboard.metrics import (  # noqa: E402
    FilterSpec,
    apply_filters,
    channel_breakdown,
    compute_kpis,
    region_breakdown,
    revenue_time_series,
    top_products,
)

OUT = Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(parents=True, exist_ok=True)


def timeit(fn, repeat: int = 30, warmup: int = 3) -> float:
    for _ in range(warmup):
        fn()
    t0 = time.perf_counter()
    for _ in range(repeat):
        fn()
    return (time.perf_counter() - t0) / repeat * 1000  # ms


def spec_key(s: FilterSpec) -> tuple:
    return (
        s.start, s.end,
        tuple(sorted(s.regions)) if s.regions else None,
        tuple(sorted(s.categories)) if s.categories else None,
        tuple(sorted(s.channels)) if s.channels else None,
    )


def main() -> None:
    out: dict = {"experiment": "sales dashboard: KPI caliber, insights, reconciliation, performance",
                 "generated_at": datetime.now().isoformat(timespec="seconds")}

    # ---------------- 1. data quality ----------------
    t0 = time.perf_counter()
    df = generate_sales()
    gen_s = time.perf_counter() - t0
    dq = {
        "rows": int(len(df)),
        "columns": list(df.columns),
        "date_min": str(df["date"].min().date()),
        "date_max": str(df["date"].max().date()),
        "missing_total": int(df.isna().sum().sum()),
        "duplicate_order_ids": int(df["order_id"].duplicated().sum()),
        "negative_or_zero_units": int((df["units"] <= 0).sum()),
        "negative_revenue": int((df["revenue"] < 0).sum()),
        "discount_range": [float(df["discount"].min()), float(df["discount"].max())],
        "max_abs_accounting_error": float((df["revenue"] - df["cost"] - df["profit"]).abs().max()),
        "n_regions": int(df["region"].nunique()),
        "n_categories": int(df["category"].nunique()),
        "n_channels": int(df["channel"].nunique()),
        "n_products": int(df["product"].nunique()),
        "generate_seconds": round(gen_s, 3),
        "is_synthetic": True,
    }
    out["data_quality"] = dq
    print("DQ", dq)

    # ---------------- 2. KPI caliber + insights ----------------
    kpis = compute_kpis(df)
    out["kpis_full"] = {k: {"value": round(v.value, 4), "delta": v.delta} for k, v in kpis.items()}
    # period-over-period: 2024 vs 2023
    y24 = apply_filters(df, FilterSpec(start=date(2024, 1, 1), end=date(2024, 12, 31)))
    y23 = apply_filters(df, FilterSpec(start=date(2023, 1, 1), end=date(2023, 12, 31)))
    y22 = apply_filters(df, FilterSpec(start=date(2022, 1, 1), end=date(2022, 12, 31)))
    k24 = compute_kpis(y24, comparison=y23)
    k23 = compute_kpis(y23, comparison=y22)
    out["yoy"] = {
        "2023_vs_2022": {k: {"value": round(v.value, 4), "delta": None if v.delta is None else round(v.delta, 4)} for k, v in k23.items()},
        "2024_vs_2023": {k: {"value": round(v.value, 4), "delta": None if v.delta is None else round(v.delta, 4)} for k, v in k24.items()},
        "2024_kpi_from_filtered": {k: round(v.value, 4) for k, v in k24.items()},
    }
    # monthly seasonality
    monthly = df.assign(month_num=df["date"].dt.month).groupby("month_num")["revenue"].sum()
    avg_m = monthly.mean()
    out["seasonality"] = {str(m): round(float(v / avg_m), 3) for m, v in monthly.items()}
    # region / channel / category
    reg = region_breakdown(df)
    ch = channel_breakdown(df)
    cat = (
        df.groupby("category", as_index=False).agg(revenue=("revenue", "sum"), profit=("profit", "sum"))
        .assign(margin=lambda x: x["profit"] / x["revenue"])
        .sort_values("revenue", ascending=False)
    )
    out["region_breakdown"] = reg.round(4).to_dict(orient="records")
    out["channel_breakdown"] = ch.round(4).to_dict(orient="records")
    out["category_breakdown"] = cat.round(4).to_dict(orient="records")
    out["top5_products_by_revenue"] = top_products(df, limit=5, by="revenue").round(2).to_dict(orient="records")
    # promo effect
    promo = df.assign(is_promo=df["discount"] > 0).groupby("is_promo").agg(
        rows=("revenue", "size"), revenue=("revenue", "sum"), profit=("profit", "sum"),
        units=("units", "sum"), avg_discount=("discount", "mean"),
    )
    promo["margin"] = promo["profit"] / promo["revenue"]
    promo["aov"] = promo["revenue"] / promo["rows"]
    out["promo_effect"] = {str(k): {c: round(float(v), 4) for c, v in row.items()} for k, row in promo.iterrows()}
    # wholesale sensitivity: +5pp margin on Wholesale revenue (illustrative, synthetic data)
    ws = ch.set_index("channel").loc["Wholesale"]
    out["wholesale_margin_sensitivity"] = {
        "wholesale_revenue": round(float(ws["revenue"]), 2),
        "wholesale_margin": round(float(ws["profit_margin"]), 4),
        "online_margin": round(float(ch.set_index("channel").loc["Online", "profit_margin"]), 4),
        "margin_gap_pp": round(float(ch.set_index("channel").loc["Online", "profit_margin"] - ws["profit_margin"]) * 100, 2),
        "profit_uplift_if_plus_5pp": round(float(ws["revenue"]) * 0.05, 2),
        "note": "illustrative sensitivity on synthetic data, not a realized business result",
    }
    print("insights done")

    # ---------------- 3. edge cases ----------------
    empty = apply_filters(df, FilterSpec(start=date(2030, 1, 1), end=date(2030, 1, 2)))
    reversed_r = apply_filters(df, FilterSpec(start=date(2024, 6, 30), end=date(2024, 1, 1)))
    k_empty = compute_kpis(empty, comparison=y23)
    edge = {
        "empty_filter_rows": int(len(empty)),
        "empty_kpis": {k: {"value": v.value, "delta": v.delta} for k, v in k_empty.items()},
        "reversed_range_rows": int(len(reversed_r)),
        "end_date_inclusive": int(len(apply_filters(df, FilterSpec(start=date(2024, 6, 30), end=date(2024, 6, 30))))),
        "end_date_equals_rows_on_that_day": int((df["date"] == pd.Timestamp("2024-06-30")).sum()),
        "multi_select_region_rows": int(len(apply_filters(df, FilterSpec(regions=("Europe", "Asia Pacific"))))),
        "multi_select_matches_manual": bool(
            len(apply_filters(df, FilterSpec(regions=("Europe", "Asia Pacific"))))
            == df["region"].isin(["Europe", "Asia Pacific"]).sum()
        ),
        "input_not_mutated_columns": list(df.columns),
    }
    out["edge_cases"] = edge

    # ---------------- 4. pandas vs SQL reconciliation ----------------
    conn = sqlite3.connect(":memory:")
    df.to_sql("sales", conn, index=False)
    conn.execute("CREATE INDEX idx_date ON sales(date)")
    conn.execute("CREATE INDEX idx_region_channel ON sales(region, channel)")
    sql = """
        SELECT COUNT(*) AS rows_, SUM(revenue) AS revenue, SUM(profit) AS profit,
               COUNT(DISTINCT order_id) AS orders, SUM(units) AS units
        FROM sales WHERE 1=1
    """
    slices: list[tuple[str, FilterSpec, str, list]] = [("all", FilterSpec(), "", [])]
    for y in (2022, 2023, 2024):
        slices.append((f"year={y}", FilterSpec(start=date(y, 1, 1), end=date(y, 12, 31)), "date >= ? AND date <= ?", [f"{y}-01-01", f"{y}-12-31 23:59:59"]))
    for r in ("North America", "Europe", "Asia Pacific", "Latin America", "Middle East & Africa"):
        slices.append((f"region={r}", FilterSpec(regions=(r,)), "region = ?", [r]))
    for c in ("Online", "Retail", "Wholesale", "Partner"):
        slices.append((f"channel={c}", FilterSpec(channels=(c,)), "channel = ?", [c]))
    for cat_ in ("Laptops", "Phones", "Audio", "Wearables", "Accessories"):
        slices.append((f"category={cat_}", FilterSpec(categories=(cat_,)), "category = ?", [cat_]))
    slices.append(("2024+Online", FilterSpec(start=date(2024, 1, 1), end=date(2024, 12, 31), channels=("Online",)), "date >= ? AND date <= ? AND channel = ?", ["2024-01-01", "2024-12-31 23:59:59", "Online"]))
    slices.append(("2023+Europe+Laptops", FilterSpec(start=date(2023, 1, 1), end=date(2023, 12, 31), regions=("Europe",), categories=("Laptops",)), "date >= ? AND date <= ? AND region = ? AND category = ?", ["2023-01-01", "2023-12-31 23:59:59", "Europe", "Laptops"]))
    slices.append(("2024H1+Online+Phones", FilterSpec(start=date(2024, 1, 1), end=date(2024, 6, 30), channels=("Online",), categories=("Phones",)), "date >= ? AND date <= ? AND channel = ? AND category = ?", ["2024-01-01", "2024-06-30 23:59:59", "Online", "Phones"]))
    recon = []
    max_diff = 0.0
    for name, spec, where, params in slices:
        sub = apply_filters(df, spec)
        k = compute_kpis(sub)
        q = sql + (f" AND {where}" if where else "")
        row = conn.execute(q, params).fetchone()
        diffs = {
            "revenue": abs(k["revenue"].value - (row[1] or 0.0)),
            "profit": abs(k["profit"].value - (row[2] or 0.0)),
            "orders": abs(k["orders"].value - (row[3] or 0)),
            "units": abs(k["units"].value - (row[4] or 0)),
            "rows": abs(len(sub) - row[0]),
        }
        max_diff = max(max_diff, *diffs.values())
        recon.append({"slice": name, "rows": int(row[0]), "revenue": round(k["revenue"].value, 2),
                      "profit": round(k["profit"].value, 2), "orders": int(k["orders"].value),
                      "units": int(k["units"].value), "max_abs_diff": max(diffs.values())})
    # monthly revenue reconciliation
    m_pd = df.assign(m=df["date"].dt.strftime("%Y-%m")).groupby("m")["revenue"].sum()
    m_sql = pd.Series(dict(conn.execute("SELECT substr(date,1,7), SUM(revenue) FROM sales GROUP BY 1").fetchall()))
    month_diff = float((m_pd.sort_index() - m_sql.sort_index()).abs().max())
    out["reconciliation"] = {
        "slices_checked": len(recon), "max_abs_diff": max_diff,
        "monthly_buckets": int(len(m_pd)), "monthly_max_abs_diff": month_diff,
        "all_match": bool(max_diff < 1e-6 and month_diff < 1e-6),
        "details": recon,
    }
    print("recon", out["reconciliation"]["slices_checked"], max_diff, month_diff)

    # ---------------- 5. performance at multiple scales ----------------
    def bench_scale(scale: int, avg_orders: int) -> dict:
        cfg = DatasetConfig(avg_orders_per_day=avg_orders)
        data = generate_sales(cfg)
        # prepare SQLite variants
        c = sqlite3.connect(":memory:")
        data.to_sql("sales", c, index=False)
        q_all = "SELECT SUM(revenue), SUM(profit), COUNT(DISTINCT order_id), SUM(units) FROM sales"
        q_filter = ("SELECT SUM(revenue), SUM(profit), COUNT(DISTINCT order_id), SUM(units) FROM sales "
                    "WHERE date >= ? AND date <= ? AND region = ? AND channel = ?")
        params = ("2024-01-01", "2024-12-31 23:59:59", "Europe", "Online")
        t_sql_noidx = timeit(lambda: c.execute(q_filter, params).fetchall(), repeat=10)
        c.execute("CREATE INDEX idx_date ON sales(date)")
        c.execute("CREATE INDEX idx_rc ON sales(region, channel)")
        t_sql_idx = timeit(lambda: c.execute(q_filter, params).fetchall(), repeat=10)
        t_sql_all = timeit(lambda: c.execute(q_all).fetchall(), repeat=10)

        spec = FilterSpec(start=date(2024, 1, 1), end=date(2024, 12, 31), regions=("Europe",), channels=("Online",))
        t_filter = timeit(lambda: apply_filters(data, spec), repeat=20)
        t_kpi = timeit(lambda: compute_kpis(apply_filters(data, spec)), repeat=20)
        t_kpi_full = timeit(lambda: compute_kpis(data), repeat=20)
        t_trend = timeit(lambda: revenue_time_series(data), repeat=10)
        t_region = timeit(lambda: region_breakdown(data), repeat=10)

        # optimized frame: categorical dims + sorted dates + code-based filtering
        opt = data.copy()
        for col in ("region", "channel", "category", "product"):
            opt[col] = opt[col].astype("category")
        opt = opt.sort_values("date", kind="mergesort").reset_index(drop=True)
        date_ns = opt["date"].to_numpy()
        region_codes = opt["region"].cat.categories
        channel_codes = opt["channel"].cat.categories
        r_code = int(np.where(region_codes == "Europe")[0][0])
        c_code = int(np.where(channel_codes == "Online")[0][0])
        region_vals = opt["region"].cat.codes.to_numpy()
        channel_vals = opt["channel"].cat.codes.to_numpy()

        def opt_filter():
            lo = np.searchsorted(date_ns, np.datetime64("2024-01-01"), side="left")
            hi = np.searchsorted(date_ns, np.datetime64("2025-01-01"), side="left")
            mask = (region_vals[lo:hi] == r_code) & (channel_vals[lo:hi] == c_code)
            idx = np.nonzero(mask)[0] + lo
            return opt.take(idx)

        t_opt_filter = timeit(opt_filter, repeat=20)
        t_opt_kpi = timeit(lambda: compute_kpis(opt_filter()), repeat=20)

        # SQLite daily rollup for unfiltered trend
        roll = data.groupby("date", as_index=False).agg(revenue=("revenue", "sum"), profit=("profit", "sum"), orders=("order_id", "nunique"))
        t_rollup_trend = timeit(lambda: roll.assign(m=roll["date"].dt.to_period("M")).groupby("m")[["revenue", "profit", "orders"]].sum(), repeat=10)

        # memoized repeated filter (dashboard rerun with identical filter)
        cache = {}
        def cached_kpi(spec=spec):
            key = spec_key(spec)
            if key not in cache:
                cache[key] = compute_kpis(apply_filters(data, spec))
            return cache[key]
        cached_kpi()
        t_cached = timeit(cached_kpi, repeat=200)

        return {
            "scale": scale, "rows": int(len(data)), "avg_orders_per_day": avg_orders,
            "ms": {
                "pandas_filter": round(t_filter, 2), "pandas_filter_plus_kpi": round(t_kpi, 2),
                "pandas_full_kpi": round(t_kpi_full, 2), "pandas_monthly_trend": round(t_trend, 2),
                "pandas_region_breakdown": round(t_region, 2),
                "sqlite_filtered_agg_no_index": round(t_sql_noidx, 2),
                "sqlite_filtered_agg_with_index": round(t_sql_idx, 2),
                "sqlite_full_agg": round(t_sql_all, 2),
                "opt_cat_sorted_filter": round(t_opt_filter, 2),
                "opt_cat_sorted_filter_plus_kpi": round(t_opt_kpi, 2),
                "opt_daily_rollup_monthly_trend": round(t_rollup_trend, 2),
                "memoized_repeat_filter_kpi": round(t_cached, 4),
            },
            "speedup": {
                "filter_opt_vs_baseline": round(t_filter / max(t_opt_filter, 1e-9), 2),
                "filter_kpi_opt_vs_baseline": round(t_kpi / max(t_opt_kpi, 1e-9), 2),
                "sql_index_vs_no_index": round(t_sql_noidx / max(t_sql_idx, 1e-9), 2),
                "rollup_vs_raw_trend": round(t_trend / max(t_rollup_trend, 1e-9), 2),
                "memo_vs_uncached": round(t_kpi / max(t_cached, 1e-9), 1),
            },
        }

    perf = []
    for scale, avg_orders in ((1, 120), (4, 480), (8, 960)):
        r = bench_scale(scale, avg_orders)
        perf.append(r)
        print("PERF", scale, r["rows"], r["ms"], r["speedup"])
    out["performance"] = {
        "note": "single process, Windows, pandas 3.x, Python 3.12; median-free arithmetic mean over repeats after warmup; SQLite in-memory",
        "scales": perf,
    }

    path = OUT / f"exp_sales_{datetime.now().strftime('%Y%m%dT%H%M%SZ')}.json"
    text = json.dumps(out, ensure_ascii=False, indent=2, default=str)
    path.write_text(text, encoding="utf-8")
    (OUT / "exp_sales_latest.json").write_text(text, encoding="utf-8")
    print("saved", path)


if __name__ == "__main__":
    main()
