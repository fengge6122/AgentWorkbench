"""Init cost / memory / multi-dim filter correctness of the sales-dashboard optimizations.

The optimizations (category dtype + date sort + searchsorted/codes + daily rollup) live in
exp_sales.py only; this script measures what they would cost if integrated:
  - one-time init time and memory for 175k and 1.4M rows
  - daily rollup build time / rows / memory
  - correctness of the optimized multi-dim filter vs the baseline apply_filters on 8 specs

Run with sales312 venv:
  cd <project root>
  <venv>/python.exe experiments/sales-dashboard/scripts/init_cost_check.py
"""
from __future__ import annotations

import json
import sys
import time
import tracemalloc
from datetime import date, datetime
from pathlib import Path

import numpy as np

_P1 = Path(__file__).resolve().parents[1]
PROJECT = Path(os.environ.get("PROJECT_ROOT") or (_P1 / "source" if (_P1 / "source").is_dir() else _P1))
sys.path.insert(0, str(PROJECT / "src"))

from sales_dashboard import DatasetConfig, generate_sales  # noqa: E402
from sales_dashboard.metrics import FilterSpec, apply_filters, compute_kpis  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(parents=True, exist_ok=True)


def mem_mb(obj) -> float:
    try:
        return round(float(obj.memory_usage(deep=True).sum()) / 1024 / 1024, 2)
    except Exception:  # noqa: BLE001
        return 0.0


def build_opt(data):
    t0 = time.perf_counter()
    opt = data.copy()
    for col in ("region", "channel", "category", "product"):
        opt[col] = opt[col].astype("category")
    opt = opt.sort_values("date", kind="mergesort").reset_index(drop=True)
    date_ns = opt["date"].to_numpy()
    region_codes = opt["region"].cat.categories
    channel_codes = opt["channel"].cat.categories
    cat_codes = opt["category"].cat.categories
    arrays = {
        "date_ns": date_ns,
        "region": opt["region"].cat.codes.to_numpy(),
        "channel": opt["channel"].cat.codes.to_numpy(),
        "category": opt["category"].cat.codes.to_numpy(),
    }
    init_ms = (time.perf_counter() - t0) * 1000
    return opt, arrays, {"region": region_codes, "channel": channel_codes, "category": cat_codes}, init_ms


def opt_filter(opt, arrays, cats, spec: FilterSpec):
    lo = np.searchsorted(arrays["date_ns"], np.datetime64(spec.start), side="left")
    hi = np.searchsorted(arrays["date_ns"], np.datetime64(spec.end) + np.timedelta64(1, "D"), side="left")
    mask = np.ones(hi - lo, dtype=bool)
    for dim, values in (("region", spec.regions), ("channel", spec.channels), ("category", spec.categories)):
        if values:
            codes = [int(np.where(cats[dim] == v)[0][0]) for v in values if v in set(cats[dim])]
            if not codes:
                mask[:] = False
            else:
                mask &= np.isin(arrays[dim][lo:hi], codes)
    idx = np.nonzero(mask)[0] + lo
    return opt.take(idx)


def run_scale(scale: int, avg_orders: int, check_specs: bool) -> dict:
    cfg = DatasetConfig(avg_orders_per_day=avg_orders)
    data = generate_sales(cfg)

    tracemalloc.start()
    base_mem = mem_mb(data)
    opt, arrays, cats, init_ms = build_opt(data)
    opt_mem = mem_mb(opt)
    current, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    tracemalloc.start()
    t0 = time.perf_counter()
    roll = data.groupby("date", as_index=False).agg(
        revenue=("revenue", "sum"), profit=("profit", "sum"), orders=("order_id", "nunique")
    )
    roll_ms = (time.perf_counter() - t0) * 1000
    _, roll_peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    res = {
        "scale": scale,
        "rows": int(len(data)),
        "baseline_frame_mb": base_mem,
        "opt_frame_mb": opt_mem,
        "opt_extra_mb": round(opt_mem - base_mem, 2),
        "init_ms": round(init_ms, 1),
        "init_peak_mb": round(peak / 1024 / 1024, 2),
        "rollup_rows": int(len(roll)),
        "rollup_ms": round(roll_ms, 1),
        "rollup_peak_mb": round(roll_peak / 1024 / 1024, 2),
    }

    if check_specs:
        specs = [
            ("2024 full", FilterSpec(start=date(2024, 1, 1), end=date(2024, 12, 31))),
            ("2024 Europe+Online", FilterSpec(start=date(2024, 1, 1), end=date(2024, 12, 31), regions=("Europe",), channels=("Online",))),
            ("2023 NA+Laptops+Retail", FilterSpec(start=date(2023, 1, 1), end=date(2023, 12, 31), regions=("North America",), categories=("Laptops",), channels=("Retail",))),
            ("2022H1 APAC+Phones", FilterSpec(start=date(2022, 1, 1), end=date(2022, 6, 30), regions=("Asia Pacific",), categories=("Phones",))),
            ("2022-2024 Wholesale+Europe+APAC", FilterSpec(start=date(2022, 1, 1), end=date(2024, 12, 31), regions=("Europe", "Asia Pacific"), channels=("Wholesale",))),
            ("one day", FilterSpec(start=date(2024, 11, 11), end=date(2024, 11, 11))),
            ("empty region", FilterSpec(start=date(2024, 1, 1), end=date(2024, 12, 31), regions=("Antarctica",))),
            ("2024 Toys+Partner+Online", FilterSpec(start=date(2024, 1, 1), end=date(2024, 12, 31), categories=("Toys",), channels=("Partner", "Online"))),
        ]
        checks = []
        for name, spec in specs:
            a = compute_kpis(apply_filters(data, spec))
            b = compute_kpis(opt_filter(opt, arrays, cats, spec))
            diffs = {}
            for k in a:
                va = a[k]["value"] if isinstance(a[k], dict) and "value" in a[k] else a[k]
                vb = b[k]["value"] if isinstance(b[k], dict) and "value" in b[k] else b[k]
                try:
                    diffs[k] = abs(float(va) - float(vb))
                except Exception:  # noqa: BLE001
                    diffs[k] = 0.0 if va == vb else float("inf")
            checks.append({"spec": name, "max_abs_diff": max(diffs.values()) if diffs else 0.0,
                           "match": all(v < 1e-6 for v in diffs.values())})
        res["filter_checks"] = checks
        res["filter_all_match"] = all(c["match"] for c in checks)
    return res


def main() -> None:
    out = {"generated_at": datetime.now().isoformat(timespec="seconds"),
           "note": "opt frame = category dtype on 4 dims + stable sort by date + codes/date_ns arrays; rollup = groupby(date)",
           "scales": []}
    out["scales"].append(run_scale(1, 120, True))
    out["scales"].append(run_scale(4, 480, False))
    out["scales"].append(run_scale(8, 960, False))
    text = json.dumps(out, ensure_ascii=False, indent=2)
    (OUT / "init_cost_check.json").write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
