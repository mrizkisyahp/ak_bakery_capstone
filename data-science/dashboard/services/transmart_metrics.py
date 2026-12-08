from __future__ import annotations

from datetime import date
from typing import Any

import numpy as np
import pandas as pd

SEASONAL_CATEGORIES: tuple[str, ...] = ("cookies", "hampers")

QUADRANT_LABELS: tuple[str, ...] = (
    "Kuadran 1: Unggulan (Volume Tinggi, Margin Tinggi)",
    "Kuadran 2: Penggerak Volume (Volume Tinggi, Margin Lebih Rendah)",
    "Kuadran 3: Spesialis/Musiman (Volume Rendah, Margin Tinggi)",
    "Kuadran 4: Perlu Evaluasi (Volume Rendah, Margin Lebih Rendah)",
)

_CATEGORY_SORT_PRIORITY: dict[str, int] = {
    "sweet bread": 1,
    "white bread": 2,
    "cake": 3,
}


def apply_global_filters(
    df: pd.DataFrame,
    date_range: tuple[date, date] | None = None,
    branches: list[str] | None = None,
    category_mode: str = "all",
    selected_categories: list[str] | None = None,
) -> pd.DataFrame:
    """Apply sidebar global filters cleanly without mutating the source DataFrame."""
    if df.empty:
        return df.copy()

    mask = pd.Series(True, index=df.index)

    if date_range is not None and len(date_range) == 2:
        start_ts = pd.Timestamp(date_range[0])
        end_ts = pd.Timestamp(date_range[1])
        mask &= (df["transaction_date"] >= start_ts) & (df["transaction_date"] <= end_ts)

    if branches:
        mask &= df["consignment_branch_name"].isin(branches)

    if category_mode == "daily":
        mask &= ~df["category_name"].isin(SEASONAL_CATEGORIES)
    elif category_mode == "custom":
        if selected_categories:
            mask &= df["category_name"].isin(selected_categories)
        else:
            mask &= False

    return df.loc[mask].copy().reset_index(drop=True)


def compute_pulse_timeline(df: pd.DataFrame, granularity: str = "W-TUE") -> pd.DataFrame:
    """Aggregate sales history by W-TUE week or calendar month (actuals only, no trendline)."""
    columns = [
        "period_label",
        "period_start",
        "period_end",
        "qty",
        "revenue",
        "est_gross_profit",
        "active_branches",
    ]
    if df.empty:
        return pd.DataFrame(columns=columns)

    work = df.copy()
    if granularity == "M":
        work["period_obj"] = work["transaction_date"].dt.to_period("M")
        work["period_label"] = work["period_obj"].astype(str)
    else:
        work["period_obj"] = work["transaction_date"].dt.to_period("W-TUE")
        work["period_label"] = work["period_obj"].apply(
            lambda p: f"{p.start_time.strftime('%d %b')}–{p.end_time.strftime('%d %b %Y')}"
        )

    grouped = (
        work.groupby(["period_obj", "period_label"], as_index=False)
        .agg(
            qty=("quantity", "sum"),
            revenue=("subtotal", "sum"),
            hpp=("hpp_total", "sum"),
            active_branches=("consignment_branch_name", "nunique"),
        )
        .sort_values("period_obj")
        .reset_index(drop=True)
    )
    grouped["period_start"] = grouped["period_obj"].apply(lambda p: p.start_time)
    grouped["period_end"] = grouped["period_obj"].apply(lambda p: p.end_time)
    grouped["est_gross_profit"] = grouped["revenue"] - grouped["hpp"]
    return grouped.loc[:, columns]


def compute_pareto(df: pd.DataFrame, threshold_pct: float = 80.0) -> dict[str, Any]:
    """Compute A1 Pareto quantity ranking, category mix, and cumulative threshold crossing."""
    empty_pareto = pd.DataFrame(
        columns=[
            "rank",
            "product_id",
            "product_name",
            "category_name",
            "total_qty",
            "total_revenue",
            "qty_share_pct",
            "cumulative_pct",
            "in_top_10",
            "within_threshold",
        ]
    )
    empty_cat = pd.DataFrame(
        columns=["category_name", "total_qty", "total_revenue", "sku_count", "qty_share_pct"]
    )
    if df.empty:
        return {
            "df_pareto": empty_pareto,
            "df_categories": empty_cat,
            "total_qty": 0,
            "top10_qty": 0,
            "top10_share_pct": 0.0,
            "threshold_rank": None,
            "threshold_row": None,
        }

    df_pareto = (
        df.groupby(["product_id", "product_name", "category_name"], as_index=False)
        .agg(total_qty=("quantity", "sum"), total_revenue=("subtotal", "sum"))
        .sort_values(by=["total_qty", "product_id"], ascending=[False, True])
        .reset_index(drop=True)
    )
    df_pareto["rank"] = df_pareto.index + 1
    grand_total_qty = int(df_pareto["total_qty"].sum())
    df_pareto["qty_share_pct"] = (
        (df_pareto["total_qty"] / grand_total_qty) * 100.0 if grand_total_qty > 0 else 0.0
    )
    df_pareto["cumulative_pct"] = df_pareto["qty_share_pct"].cumsum()
    df_pareto["in_top_10"] = df_pareto["rank"] <= 10

    crossed = df_pareto[df_pareto["cumulative_pct"] >= float(threshold_pct)]
    threshold_rank = int(crossed.iloc[0]["rank"]) if not crossed.empty else None
    threshold_row = crossed.iloc[0].to_dict() if not crossed.empty else None
    df_pareto["within_threshold"] = (
        df_pareto["rank"] <= threshold_rank if threshold_rank is not None else False
    )

    df_top10 = df_pareto.head(10)
    top10_qty = int(df_top10["total_qty"].sum())
    top10_share_pct = float(df_top10["qty_share_pct"].sum())

    df_categories = (
        df.groupby("category_name", as_index=False)
        .agg(
            total_qty=("quantity", "sum"),
            total_revenue=("subtotal", "sum"),
            sku_count=("product_id", "nunique"),
        )
        .sort_values(by=["total_qty", "category_name"], ascending=[False, True])
        .reset_index(drop=True)
    )
    df_categories["qty_share_pct"] = (
        (df_categories["total_qty"] / grand_total_qty) * 100.0 if grand_total_qty > 0 else 0.0
    )

    return {
        "df_pareto": df_pareto,
        "df_categories": df_categories,
        "total_qty": grand_total_qty,
        "top10_qty": top10_qty,
        "top10_share_pct": top10_share_pct,
        "threshold_rank": threshold_rank,
        "threshold_row": threshold_row,
    }


def compute_product_drilldown(df: pd.DataFrame, product_id: str) -> dict[str, pd.DataFrame]:
    """Return weekly W-TUE history and branch breakdown for a single selected product."""
    empty_weekly = pd.DataFrame(columns=["period_label", "period_start", "qty", "revenue"])
    empty_branch = pd.DataFrame(
        columns=["consignment_branch_name", "city", "qty", "revenue", "share_pct"]
    )
    if df.empty or not product_id:
        return {"weekly": empty_weekly, "by_branch": empty_branch}

    sub = df[df["product_id"] == product_id].copy()
    if sub.empty:
        return {"weekly": empty_weekly, "by_branch": empty_branch}

    sub["period_obj"] = sub["transaction_date"].dt.to_period("W-TUE")
    sub["period_label"] = sub["period_obj"].apply(
        lambda p: f"{p.start_time.strftime('%d %b')}–{p.end_time.strftime('%d %b %Y')}"
    )
    weekly = (
        sub.groupby(["period_obj", "period_label"], as_index=False)
        .agg(qty=("quantity", "sum"), revenue=("subtotal", "sum"))
        .sort_values("period_obj")
        .reset_index(drop=True)
    )
    weekly["period_start"] = weekly["period_obj"].apply(lambda p: p.start_time)
    weekly = weekly.loc[:, ["period_label", "period_start", "qty", "revenue"]]

    by_branch = (
        sub.groupby(["consignment_branch_name", "city"], as_index=False)
        .agg(qty=("quantity", "sum"), revenue=("subtotal", "sum"))
        .sort_values(by=["qty", "revenue"], ascending=[False, False])
        .reset_index(drop=True)
    )
    total_prod_qty = int(by_branch["qty"].sum())
    by_branch["share_pct"] = (
        (by_branch["qty"] / total_prod_qty) * 100.0 if total_prod_qty > 0 else 0.0
    )

    return {"weekly": weekly, "by_branch": by_branch}


def _classify_trend_status(row: pd.Series, threshold_pct: float) -> str:
    if row["avg_weekly_prev"] == 0:
        return "Baru Muncul"
    pct = row["pct_change"]
    if pct > threshold_pct:
        return "Naik Signifikan"
    if pct < -threshold_pct:
        return "Turun Signifikan"
    return "Stabil"


def _classify_production_action(row: pd.Series) -> str:
    status = row["trend_status"]
    combined = int(row["qty_prev_4w"]) + int(row["qty_last_4w"])
    if status == "Baru Muncul":
        return "Pantau Produk Baru"
    if status == "Naik Signifikan":
        return "Tambah Kuota" if combined >= 10 else "Tambah Bertahap"
    if status == "Turun Signifikan":
        return "Kurangi / Evaluasi" if combined >= 10 else "Pantau Basis Kecil"
    return "Pertahankan"


def compute_weekly_trend(
    df: pd.DataFrame,
    num_weeks: int = 4,
    threshold_pct: float = 25.0,
    min_combined_qty: int = 0,
) -> dict[str, Any]:
    """Compute A2 rolling N-week vs prior N-week weekly average comparison."""
    empty_cols = [
        "product_id",
        "product_name",
        "category_name",
        "qty_prev_4w",
        "qty_last_4w",
        "avg_weekly_prev",
        "avg_weekly_last",
        "avg_weekly_diff",
        "pct_change",
        "trend_status",
        "action_label",
    ]
    required_days = int(num_weeks) * 2 * 7

    if df.empty:
        empty_df = pd.DataFrame(columns=empty_cols)
        return {
            "is_window_valid": False,
            "available_span_days": 0,
            "required_span_days": required_days,
            "prev_window": None,
            "last_window": None,
            "prev_total_qty": 0,
            "last_total_qty": 0,
            "overall_pct_change": None,
            "df_active": empty_df,
            "df_compared": empty_df.copy(),
            "df_new_products": empty_df.copy(),
            "inactive_count": 0,
            "inactive_seasonal_count": 0,
        }

    min_date = df["transaction_date"].min()
    max_date = df["transaction_date"].max()
    available_span_days = int((max_date - min_date).days) + 1
    is_window_valid = available_span_days >= required_days

    window_days = int(num_weeks) * 7
    last_end = max_date
    last_start = last_end - pd.Timedelta(days=window_days - 1)
    prev_end = last_start - pd.Timedelta(days=1)
    prev_start = prev_end - pd.Timedelta(days=window_days - 1)

    df_prev = df[(df["transaction_date"] >= prev_start) & (df["transaction_date"] <= prev_end)]
    df_last = df[(df["transaction_date"] >= last_start) & (df["transaction_date"] <= last_end)]

    prev_qty = df_prev.groupby("product_id", as_index=False).agg(qty_prev_4w=("quantity", "sum"))
    last_qty = df_last.groupby("product_id", as_index=False).agg(qty_last_4w=("quantity", "sum"))

    merged = pd.merge(prev_qty, last_qty, on="product_id", how="outer")
    merged["qty_prev_4w"] = merged["qty_prev_4w"].fillna(0).astype(int)
    merged["qty_last_4w"] = merged["qty_last_4w"].fillna(0).astype(int)

    product_lookup = df[["product_id", "product_name", "category_name"]].drop_duplicates(
        subset=["product_id"]
    )
    merged = pd.merge(merged, product_lookup, on="product_id", how="left")

    merged["avg_weekly_prev"] = merged["qty_prev_4w"] / float(num_weeks)
    merged["avg_weekly_last"] = merged["qty_last_4w"] / float(num_weeks)
    merged["avg_weekly_diff"] = merged["avg_weekly_last"] - merged["avg_weekly_prev"]
    merged["pct_change"] = np.where(
        merged["avg_weekly_prev"] > 0,
        ((merged["avg_weekly_last"] - merged["avg_weekly_prev"]) / merged["avg_weekly_prev"])
        * 100.0,
        np.nan,
    )

    if not merged.empty:
        merged["trend_status"] = merged.apply(
            lambda r: _classify_trend_status(r, float(threshold_pct)), axis=1
        )
        merged["action_label"] = merged.apply(_classify_production_action, axis=1)
        merged = (
            merged.sort_values(
                by=["pct_change", "avg_weekly_diff", "product_id"],
                ascending=[False, False, True],
                na_position="last",
            )
            .loc[:, empty_cols]
            .reset_index(drop=True)
        )
    else:
        merged = pd.DataFrame(columns=empty_cols)

    all_active_skus = product_lookup[~product_lookup["product_id"].isin(merged["product_id"])]
    inactive_count = int(len(all_active_skus))
    inactive_seasonal_count = int(
        all_active_skus["category_name"].isin(SEASONAL_CATEGORIES).sum()
    )

    prev_total_qty = int(merged["qty_prev_4w"].sum()) if not merged.empty else 0
    last_total_qty = int(merged["qty_last_4w"].sum()) if not merged.empty else 0
    overall_pct_change = (
        ((last_total_qty - prev_total_qty) / prev_total_qty) * 100.0 if prev_total_qty > 0 else None
    )

    display_df = merged.copy()
    if min_combined_qty > 0 and not display_df.empty:
        display_df = display_df[
            (display_df["qty_prev_4w"] + display_df["qty_last_4w"]) >= int(min_combined_qty)
        ].reset_index(drop=True)

    df_compared = display_df[display_df["avg_weekly_prev"] > 0].copy().reset_index(drop=True)
    df_new_products = display_df[display_df["avg_weekly_prev"] == 0].copy().reset_index(drop=True)

    return {
        "is_window_valid": is_window_valid,
        "available_span_days": available_span_days,
        "required_span_days": required_days,
        "prev_window": (prev_start, prev_end),
        "last_window": (last_start, last_end),
        "prev_total_qty": prev_total_qty,
        "last_total_qty": last_total_qty,
        "overall_pct_change": overall_pct_change,
        "df_active": merged,
        "df_compared": df_compared,
        "df_new_products": df_new_products,
        "inactive_count": inactive_count,
        "inactive_seasonal_count": inactive_seasonal_count,
    }


def compute_gross_profit(df: pd.DataFrame, df_catalog: pd.DataFrame) -> dict[str, Any]:
    """Compute C2 latest-unit-price gross profit estimate, historical audit, and 4 quadrants."""
    empty_profit = pd.DataFrame(
        columns=[
            "product_id",
            "product_name",
            "category_name",
            "total_qty",
            "latest_unit_price",
            "unit_hpp",
            "historical_revenue",
            "historical_hpp",
            "est_unit_gross_profit",
            "margin_pct",
            "est_total_gross_profit",
            "profit_share_pct",
            "historical_gross_profit",
            "diff_vs_historical",
            "quadrant",
        ]
    )
    empty_quad = pd.DataFrame(
        columns=["quadrant", "product_count", "total_qty", "total_est_profit"]
    )
    if df.empty:
        return {
            "df_profit": empty_profit,
            "df_quadrant_summary": empty_quad,
            "df_price_reconciliation": empty_profit.copy(),
            "df_unsold_catalog": df_catalog.copy() if df_catalog is not None else pd.DataFrame(),
            "total_est_profit": 0,
            "total_hist_profit": 0,
            "diff_vs_historical": 0,
            "median_qty": 0.0,
            "median_unit_margin": 0.0,
        }

    df_sorted = df.sort_values(by=["transaction_date", "sale_id"]).copy()
    df_profit = df_sorted.groupby(
        ["product_id", "product_name", "category_name"], as_index=False
    ).agg(
        total_qty=("quantity", "sum"),
        latest_unit_price=("unit_price", "last"),
        unit_hpp=("unit_hpp", "first"),
        historical_revenue=("subtotal", "sum"),
        historical_hpp=("hpp_total", "sum"),
    )

    df_profit["est_unit_gross_profit"] = df_profit["latest_unit_price"] - df_profit["unit_hpp"]
    df_profit["margin_pct"] = np.where(
        df_profit["latest_unit_price"] > 0,
        (df_profit["est_unit_gross_profit"] / df_profit["latest_unit_price"]) * 100.0,
        0.0,
    )
    df_profit["est_total_gross_profit"] = df_profit["est_unit_gross_profit"] * df_profit["total_qty"]

    grand_est_profit = float(df_profit["est_total_gross_profit"].sum())
    df_profit["profit_share_pct"] = (
        (df_profit["est_total_gross_profit"] / grand_est_profit) * 100.0
        if grand_est_profit != 0
        else 0.0
    )
    df_profit["historical_gross_profit"] = df_profit["historical_revenue"] - df_profit["historical_hpp"]
    df_profit["diff_vs_historical"] = (
        df_profit["est_total_gross_profit"] - df_profit["historical_gross_profit"]
    )

    median_qty = float(df_profit["total_qty"].median())
    median_unit_margin = float(df_profit["est_unit_gross_profit"].median())

    def _classify_quadrant(row: pd.Series) -> str:
        high_qty = row["total_qty"] >= median_qty
        high_margin = row["est_unit_gross_profit"] >= median_unit_margin
        if high_qty and high_margin:
            return QUADRANT_LABELS[0]
        if high_qty and not high_margin:
            return QUADRANT_LABELS[1]
        if not high_qty and high_margin:
            return QUADRANT_LABELS[2]
        return QUADRANT_LABELS[3]

    df_profit["quadrant"] = df_profit.apply(_classify_quadrant, axis=1)
    df_profit = df_profit.sort_values(
        by=["est_total_gross_profit", "product_id"], ascending=[False, True]
    ).reset_index(drop=True)

    quad_agg = (
        df_profit.groupby("quadrant", as_index=False)
        .agg(
            product_count=("product_id", "count"),
            total_qty=("total_qty", "sum"),
            total_est_profit=("est_total_gross_profit", "sum"),
        )
    )
    quad_order = pd.DataFrame({"quadrant": list(QUADRANT_LABELS)})
    df_quadrant_summary = quad_order.merge(quad_agg, on="quadrant", how="left").fillna(
        {"product_count": 0, "total_qty": 0, "total_est_profit": 0}
    )
    df_quadrant_summary["product_count"] = df_quadrant_summary["product_count"].astype(int)
    df_quadrant_summary["total_qty"] = df_quadrant_summary["total_qty"].astype(int)

    df_price_reconciliation = (
        df_profit[df_profit["diff_vs_historical"].abs() > 1e-6].copy().reset_index(drop=True)
    )

    if df_catalog is not None and not df_catalog.empty:
        df_unsold_catalog = (
            df_catalog[~df_catalog["product_id"].isin(df_profit["product_id"])]
            .copy()
            .sort_values("product_id")
            .reset_index(drop=True)
        )
    else:
        df_unsold_catalog = pd.DataFrame()

    total_est_profit = int(round(df_profit["est_total_gross_profit"].sum()))
    total_hist_profit = int(round(df_profit["historical_gross_profit"].sum()))

    return {
        "df_profit": df_profit,
        "df_quadrant_summary": df_quadrant_summary,
        "df_price_reconciliation": df_price_reconciliation,
        "df_unsold_catalog": df_unsold_catalog,
        "total_est_profit": total_est_profit,
        "total_hist_profit": total_hist_profit,
        "diff_vs_historical": total_est_profit - total_hist_profit,
        "median_qty": median_qty,
        "median_unit_margin": median_unit_margin,
    }


def compute_branch_performance(
    df: pd.DataFrame,
    min_active_weeks: int = 10,
    top_n: int = 5,
    include_short_sample: bool = True,
) -> dict[str, Any]:
    """Compute A3 active-week (W-TUE) normalized branch performance and top-N products."""
    empty_branches = pd.DataFrame(
        columns=[
            "branch_rank",
            "branch_id",
            "consignment_branch_name",
            "city",
            "first_date",
            "last_date",
            "span_days",
            "active_weeks",
            "total_qty",
            "avg_qty_per_active_week",
            "total_revenue",
            "avg_revenue_per_active_week",
            "unique_products",
            "sample_status",
        ]
    )
    empty_bp = pd.DataFrame(
        columns=[
            "consignment_branch_name",
            "product_rank",
            "product_id",
            "product_name",
            "category_name",
            "product_qty",
            "branch_qty_share_pct",
            "product_revenue",
        ]
    )
    if df.empty:
        return {
            "df_branches": empty_branches,
            "df_branch_products": empty_bp,
            "df_branch_top_products": empty_bp.copy(),
            "df_heatmap_matrix": pd.DataFrame(),
            "df_heatmap_qty_matrix": pd.DataFrame(),
            "short_sample_branches": [],
        }

    work = df.copy()
    work["week_period"] = work["transaction_date"].dt.to_period("W-TUE")

    df_all_branches = work.groupby("consignment_branch_name", as_index=False).agg(
        branch_id=("branch_id", "first"),
        city=("city", "first"),
        first_date=("transaction_date", "min"),
        last_date=("transaction_date", "max"),
        active_weeks=("week_period", "nunique"),
        total_qty=("quantity", "sum"),
        total_revenue=("subtotal", "sum"),
        unique_products=("product_id", "nunique"),
    )
    df_all_branches["span_days"] = (
        df_all_branches["last_date"] - df_all_branches["first_date"]
    ).dt.days + 1
    df_all_branches["avg_qty_per_active_week"] = (
        df_all_branches["total_qty"] / df_all_branches["active_weeks"]
    )
    df_all_branches["avg_revenue_per_active_week"] = (
        df_all_branches["total_revenue"] / df_all_branches["active_weeks"]
    )
    df_all_branches["sample_status"] = np.where(
        df_all_branches["active_weeks"] < int(min_active_weeks),
        f"Sampel Pendek (< {int(min_active_weeks)} pekan aktif)",
        f"Memadai (>= {int(min_active_weeks)} pekan aktif)",
    )

    short_sample_branches = (
        df_all_branches[df_all_branches["active_weeks"] < int(min_active_weeks)][
            "consignment_branch_name"
        ]
        .sort_values()
        .tolist()
    )

    df_branches = df_all_branches.copy()
    if not include_short_sample:
        df_branches = df_branches[df_branches["active_weeks"] >= int(min_active_weeks)].copy()

    df_branches = df_branches.sort_values(
        by=["avg_qty_per_active_week", "avg_revenue_per_active_week"], ascending=[False, False]
    ).reset_index(drop=True)
    df_branches["branch_rank"] = df_branches.index + 1

    included_branch_names = df_branches["consignment_branch_name"].tolist()
    work_included = work[work["consignment_branch_name"].isin(included_branch_names)]

    if work_included.empty:
        return {
            "df_branches": df_branches,
            "df_branch_products": empty_bp,
            "df_branch_top_products": empty_bp.copy(),
            "df_heatmap_matrix": pd.DataFrame(),
            "df_heatmap_qty_matrix": pd.DataFrame(),
            "short_sample_branches": short_sample_branches,
        }

    df_branch_products = work_included.groupby(
        ["consignment_branch_name", "product_id", "product_name", "category_name"],
        as_index=False,
    ).agg(product_qty=("quantity", "sum"), product_revenue=("subtotal", "sum"))

    branch_totals = df_branches[["consignment_branch_name", "total_qty"]].rename(
        columns={"total_qty": "branch_total_qty"}
    )
    df_branch_products = df_branch_products.merge(
        branch_totals, on="consignment_branch_name", how="left"
    )
    df_branch_products["branch_qty_share_pct"] = (
        df_branch_products["product_qty"] / df_branch_products["branch_total_qty"]
    ) * 100.0
    df_branch_products = df_branch_products.sort_values(
        by=["consignment_branch_name", "product_qty", "product_revenue", "product_id"],
        ascending=[True, False, False, True],
    ).reset_index(drop=True)
    df_branch_products["product_rank"] = (
        df_branch_products.groupby("consignment_branch_name").cumcount() + 1
    )
    df_branch_top_products = (
        df_branch_products[df_branch_products["product_rank"] <= int(top_n)]
        .copy()
        .reset_index(drop=True)
    )

    key_ids = df_branch_products[
        (df_branch_products["product_rank"] <= 3) & (df_branch_products["product_qty"] >= 5)
    ]["product_id"].unique()

    if len(key_ids) == 0 or len(df_branches) < 2:
        heatmap_share = pd.DataFrame()
        heatmap_qty = pd.DataFrame()
    else:
        product_totals = (
            work_included[work_included["product_id"].isin(key_ids)]
            .groupby(["product_id", "product_name", "category_name"], as_index=False)
            .agg(total_qty=("quantity", "sum"))
        )
        product_totals["cat_priority"] = (
            product_totals["category_name"].map(_CATEGORY_SORT_PRIORITY).fillna(9)
        )
        product_totals = product_totals.sort_values(
            by=["cat_priority", "total_qty", "product_id"], ascending=[True, False, True]
        )
        ordered_ids = product_totals["product_id"].tolist()
        ordered_labels = (
            product_totals["product_id"] + " - " + product_totals["product_name"]
        ).tolist()

        hm_src = df_branch_products[df_branch_products["product_id"].isin(ordered_ids)]
        heatmap_share = (
            hm_src.pivot(
                index="consignment_branch_name", columns="product_id", values="branch_qty_share_pct"
            )
            .reindex(index=included_branch_names, columns=ordered_ids, fill_value=0.0)
            .fillna(0.0)
        )
        heatmap_qty = (
            hm_src.pivot(
                index="consignment_branch_name", columns="product_id", values="product_qty"
            )
            .reindex(index=included_branch_names, columns=ordered_ids, fill_value=0)
            .fillna(0)
            .astype(int)
        )
        branch_row_labels = [
            f"{row['consignment_branch_name']} ({int(row['active_weeks'])} pkn)"
            for _, row in df_branches.iterrows()
        ]
        heatmap_share.index = branch_row_labels
        heatmap_share.columns = ordered_labels
        heatmap_qty.index = branch_row_labels
        heatmap_qty.columns = ordered_labels

    return {
        "df_branches": df_branches,
        "df_branch_products": df_branch_products,
        "df_branch_top_products": df_branch_top_products,
        "df_heatmap_matrix": heatmap_share,
        "df_heatmap_qty_matrix": heatmap_qty,
        "short_sample_branches": short_sample_branches,
    }


def compute_branch_drilldown(
    df: pd.DataFrame, branch_name: str, top_n: int = 5
) -> dict[str, pd.DataFrame]:
    """Return top-N products and W-TUE weekly timeline for a single selected branch."""
    empty_top = pd.DataFrame(
        columns=["product_id", "product_name", "category_name", "qty", "revenue", "share_pct"]
    )
    empty_weekly = pd.DataFrame(columns=["period_label", "period_start", "qty", "revenue"])
    if df.empty or not branch_name:
        return {"top_products": empty_top, "weekly": empty_weekly}

    sub = df[df["consignment_branch_name"] == branch_name].copy()
    if sub.empty:
        return {"top_products": empty_top, "weekly": empty_weekly}

    total_qty = int(sub["quantity"].sum())
    top_products = (
        sub.groupby(["product_id", "product_name", "category_name"], as_index=False)
        .agg(qty=("quantity", "sum"), revenue=("subtotal", "sum"))
        .sort_values(by=["qty", "revenue", "product_id"], ascending=[False, False, True])
        .head(int(top_n))
        .reset_index(drop=True)
    )
    top_products["share_pct"] = (
        (top_products["qty"] / total_qty) * 100.0 if total_qty > 0 else 0.0
    )

    sub["period_obj"] = sub["transaction_date"].dt.to_period("W-TUE")
    sub["period_label"] = sub["period_obj"].apply(
        lambda p: f"{p.start_time.strftime('%d %b')}–{p.end_time.strftime('%d %b %Y')}"
    )
    weekly = (
        sub.groupby(["period_obj", "period_label"], as_index=False)
        .agg(qty=("quantity", "sum"), revenue=("subtotal", "sum"))
        .sort_values("period_obj")
        .reset_index(drop=True)
    )
    weekly["period_start"] = weekly["period_obj"].apply(lambda p: p.start_time)
    weekly = weekly.loc[:, ["period_label", "period_start", "qty", "revenue"]]

    return {"top_products": top_products, "weekly": weekly}


def compute_pulse_kpis(
    df: pd.DataFrame,
    df_catalog: pd.DataFrame,
    num_weeks: int = 4,
    min_active_weeks: int = 10,
) -> dict[str, Any]:
    """Compute the 5 Executive Pulse KPI cards from filtered Transmart data."""
    catalog_count = int(len(df_catalog)) if df_catalog is not None else 0
    if df.empty:
        return {
            "total_qty": 0,
            "total_revenue": 0,
            "est_gross_profit": 0,
            "est_margin_pct": 0.0,
            "active_products": 0,
            "catalog_products": catalog_count,
            "active_branches": 0,
            "unique_sales": 0,
            "row_count": 0,
            "trend_pct_change": None,
            "trend_prev_qty": 0,
            "trend_last_qty": 0,
            "trend_window_valid": False,
            "top_branch_name": "-",
            "top_branch_avg_qty": 0.0,
        }

    profit_res = compute_gross_profit(df, df_catalog)
    trend_res = compute_weekly_trend(df, num_weeks=num_weeks)
    branch_res = compute_branch_performance(df, min_active_weeks=min_active_weeks)

    total_qty = int(df["quantity"].sum())
    total_revenue = int(round(df["subtotal"].sum()))
    est_gross_profit = int(profit_res["total_est_profit"])
    est_margin_pct = (est_gross_profit / total_revenue) * 100.0 if total_revenue > 0 else 0.0

    df_b = branch_res["df_branches"]
    top_branch_name = str(df_b.iloc[0]["consignment_branch_name"]) if not df_b.empty else "-"
    top_branch_avg_qty = float(df_b.iloc[0]["avg_qty_per_active_week"]) if not df_b.empty else 0.0

    return {
        "total_qty": total_qty,
        "total_revenue": total_revenue,
        "est_gross_profit": est_gross_profit,
        "est_margin_pct": est_margin_pct,
        "active_products": int(df["product_id"].nunique()),
        "catalog_products": catalog_count,
        "active_branches": int(df["consignment_branch_name"].nunique()),
        "unique_sales": int(df["sale_id"].nunique()),
        "row_count": int(len(df)),
        "trend_pct_change": trend_res["overall_pct_change"],
        "trend_prev_qty": trend_res["prev_total_qty"],
        "trend_last_qty": trend_res["last_total_qty"],
        "trend_window_valid": trend_res["is_window_valid"],
        "top_branch_name": top_branch_name,
        "top_branch_avg_qty": top_branch_avg_qty,
    }
