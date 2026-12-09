from __future__ import annotations

from datetime import date
from typing import Any

import pandas as pd

EVENT_WINDOW_DEFAULT: tuple[date, date] = (date(2026, 8, 31), date(2026, 10, 30))

RELIABILITY_STABLE = "Sampel Lebih Stabil (>= 2 hari)"
RELIABILITY_SINGLE_DAY = "Sampel 1 Hari"
RELIABILITY_TINY = "Sampel Sangat Kecil (< 10 trx)"

_HEATMAP_CATEGORY_PRIORITY: dict[str, int] = {
    "salt bread": 1,
    "sourdough": 2,
    "sweet bread": 3,
    "white bread": 4,
}


def apply_event_category_filters(
    df_all: pd.DataFrame,
    date_range: tuple[date, date] | None = None,
    selected_channels: list[str] | None = None,
    selected_events: list[str] | None = None,
    selected_categories: list[str] | None = None,
) -> pd.DataFrame:
    """Apply global Event & Category sidebar filters cleanly."""
    if df_all.empty:
        return df_all.copy()

    filtered = df_all.copy()
    if date_range is not None and len(date_range) == 2:
        start_ts = pd.Timestamp(min(date_range[0], date_range[1]))
        end_ts = pd.Timestamp(max(date_range[0], date_range[1]))
        filtered = filtered[
            (filtered["transaction_date"] >= start_ts) & (filtered["transaction_date"] <= end_ts)
        ]

    if selected_channels:
        filtered = filtered[filtered["sales_channel_name"].isin(selected_channels)]

    if selected_events:
        # Filter EVENT channel rows to selected_events while preserving CONSIGNMENT rows
        is_event = filtered["channel_kind"] == "EVENT"
        filtered = filtered[(~is_event) | (filtered["event_name"].isin(selected_events))]

    if selected_categories:
        filtered = filtered[filtered["category_name"].isin(selected_categories)]

    return filtered.reset_index(drop=True)


def _classify_event_reliability(trx_days: int, n_trx: int, tiny_trx_threshold: int = 10) -> str:
    if n_trx < tiny_trx_threshold:
        return RELIABILITY_TINY
    if trx_days <= 1:
        return RELIABILITY_SINGLE_DAY
    return RELIABILITY_STABLE


def compute_event_performance(
    df_filtered: pd.DataFrame,
    df_event_periods: pd.DataFrame,
    day_basis: str = "transaction",
    hide_tiny_sample: bool = False,
    tiny_trx_threshold: int = 10,
) -> dict[str, Any]:
    """Compute P4 event performance per active transaction day (or scheduled day)."""
    empty_events = pd.DataFrame(
        columns=[
            "event_name",
            "location",
            "n_periods",
            "n_trx",
            "qty",
            "omzet",
            "n_products",
            "sched_days",
            "trx_days",
            "active_days_divisor",
            "omzet_day",
            "qty_day",
            "avg_trx_value",
            "reliability",
        ]
    )
    empty_periods = pd.DataFrame(
        columns=[
            "event_period_id",
            "event_name",
            "starts_at",
            "ends_at",
            "location",
            "sched_days",
            "trx_days",
            "n_trx",
            "qty",
            "omzet",
            "omzet_day",
            "qty_day",
        ]
    )
    if df_filtered.empty:
        return {
            "has_event_data": False,
            "df_events": empty_events,
            "df_periods_active": empty_periods,
            "total_trx": 0,
            "total_qty": 0,
            "total_omzet": 0.0,
            "total_events": 0,
            "total_periods": 0,
            "total_trx_days": 0,
            "total_sched_days": 0,
            "best_event_row": None,
            "most_reliable_event_row": None,
            "tiny_sample_events": [],
            "day_basis": day_basis,
        }

    ev_df = df_filtered[df_filtered["channel_kind"] == "EVENT"].copy()
    if ev_df.empty:
        return {
            "has_event_data": False,
            "df_events": empty_events,
            "df_periods_active": empty_periods,
            "total_trx": 0,
            "total_qty": 0,
            "total_omzet": 0.0,
            "total_events": 0,
            "total_periods": 0,
            "total_trx_days": 0,
            "total_sched_days": 0,
            "best_event_row": None,
            "most_reliable_event_row": None,
            "tiny_sample_events": [],
            "day_basis": day_basis,
        }

    per_agg = (
        ev_df.groupby("event_period_id", as_index=False)
        .agg(
            trx_days=("transaction_date", "nunique"),
            n_trx=("sale_id", "nunique"),
            qty=("quantity", "sum"),
            omzet=("subtotal", "sum"),
        )
    )

    if not df_event_periods.empty:
        periods_active = df_event_periods.merge(per_agg, on="event_period_id", how="inner")
        # Ensure scheduled days is never smaller than active transaction days under narrow date filters
        min_date = ev_df["transaction_date"].min()
        max_date = ev_df["transaction_date"].max()
        clipped_start = periods_active["starts_at"].clip(lower=min_date)
        clipped_end = periods_active["ends_at"].clip(upper=max_date)
        clipped_sched = ((clipped_end - clipped_start).dt.days + 1).clip(lower=1)
        periods_active["sched_days"] = clipped_sched.combine(periods_active["trx_days"], max).astype(int)
    else:
        fallback_per = (
            ev_df.groupby(["event_period_id", "event_name", "location"], as_index=False)
            .agg(
                starts_at=("transaction_date", "min"),
                ends_at=("transaction_date", "max"),
            )
        )
        periods_active = fallback_per.merge(per_agg, on="event_period_id", how="inner")
        periods_active["sched_days"] = periods_active["trx_days"].astype(int)

    periods_active["omzet_day"] = periods_active["omzet"] / periods_active["trx_days"]
    periods_active["qty_day"] = periods_active["qty"] / periods_active["trx_days"]
    periods_active = periods_active.sort_values(["starts_at", "event_name"]).reset_index(drop=True)

    ev_agg = (
        ev_df.groupby("event_name", as_index=False)
        .agg(
            n_trx=("sale_id", "nunique"),
            qty=("quantity", "sum"),
            omzet=("subtotal", "sum"),
            n_products=("product_id", "nunique"),
            n_periods=("event_period_id", "nunique"),
        )
    )
    per_by_event = (
        periods_active.groupby("event_name", as_index=False)
        .agg(
            location=("location", lambda s: ", ".join(dict.fromkeys(str(v) for v in s if str(v)))),
            sched_days=("sched_days", "sum"),
            trx_days=("trx_days", "sum"),
        )
    )
    df_events = ev_agg.merge(per_by_event, on="event_name", how="left")
    df_events["sched_days"] = df_events["sched_days"].fillna(df_events["trx_days"]).astype(int)
    df_events["trx_days"] = df_events["trx_days"].astype(int)
    divisor_col = "sched_days" if day_basis == "scheduled" else "trx_days"
    df_events["active_days_divisor"] = df_events[divisor_col].clip(lower=1).astype(int)
    df_events["omzet_day"] = df_events["omzet"] / df_events["active_days_divisor"]
    df_events["qty_day"] = df_events["qty"] / df_events["active_days_divisor"]
    df_events["avg_trx_value"] = df_events["omzet"] / df_events["n_trx"].clip(lower=1)
    df_events["reliability"] = [
        _classify_event_reliability(int(td), int(nt), tiny_trx_threshold=tiny_trx_threshold)
        for td, nt in zip(df_events["trx_days"], df_events["n_trx"])
    ]

    tiny_sample_events = sorted(
        df_events.loc[df_events["n_trx"] < tiny_trx_threshold, "event_name"].tolist()
    )

    if hide_tiny_sample:
        df_events = df_events[df_events["n_trx"] >= tiny_trx_threshold].copy()
        periods_active = periods_active[periods_active["event_name"].isin(df_events["event_name"])].copy()

    df_events = df_events.sort_values(
        by=["omzet_day", "omzet", "event_name"], ascending=[False, False, True]
    ).reset_index(drop=True)

    df_events = df_events.loc[
        :,
        [
            "event_name",
            "location",
            "n_periods",
            "n_trx",
            "qty",
            "omzet",
            "n_products",
            "sched_days",
            "trx_days",
            "active_days_divisor",
            "omzet_day",
            "qty_day",
            "avg_trx_value",
            "reliability",
        ],
    ]

    best_event_row = df_events.iloc[0].to_dict() if not df_events.empty else None
    stable_df = df_events[df_events["reliability"] == RELIABILITY_STABLE]
    most_reliable_event_row = stable_df.iloc[0].to_dict() if not stable_df.empty else best_event_row

    return {
        "has_event_data": not df_events.empty,
        "df_events": df_events,
        "df_periods_active": periods_active.loc[
            :,
            [
                "event_period_id",
                "event_name",
                "starts_at",
                "ends_at",
                "location",
                "sched_days",
                "trx_days",
                "n_trx",
                "qty",
                "omzet",
                "omzet_day",
                "qty_day",
            ],
        ].reset_index(drop=True),
        "total_trx": int(df_events["n_trx"].sum()) if not df_events.empty else 0,
        "total_qty": int(df_events["qty"].sum()) if not df_events.empty else 0,
        "total_omzet": float(df_events["omzet"].sum()) if not df_events.empty else 0.0,
        "total_events": int(len(df_events)),
        "total_periods": int(len(periods_active)),
        "total_trx_days": int(df_events["trx_days"].sum()) if not df_events.empty else 0,
        "total_sched_days": int(df_events["sched_days"].sum()) if not df_events.empty else 0,
        "best_event_row": best_event_row,
        "most_reliable_event_row": most_reliable_event_row,
        "tiny_sample_events": tiny_sample_events,
        "day_basis": day_basis,
    }


def compute_event_daily_timeline(
    df_filtered: pd.DataFrame,
    allowed_events: list[str] | None = None,
) -> pd.DataFrame:
    """Compute chronological daily revenue, qty, and transaction count per active event day."""
    cols = ["transaction_date", "date_label", "event_name", "location", "n_trx", "qty", "omzet"]
    if df_filtered.empty:
        return pd.DataFrame(columns=cols)
    ev_df = df_filtered[df_filtered["channel_kind"] == "EVENT"].copy()
    if allowed_events is not None:
        ev_df = ev_df[ev_df["event_name"].isin(allowed_events)]
    if ev_df.empty:
        return pd.DataFrame(columns=cols)

    daily = (
        ev_df.groupby(["transaction_date", "event_name", "location"], as_index=False)
        .agg(
            n_trx=("sale_id", "nunique"),
            qty=("quantity", "sum"),
            omzet=("subtotal", "sum"),
        )
        .sort_values(["transaction_date", "event_name"])
        .reset_index(drop=True)
    )
    daily["date_label"] = daily["transaction_date"].dt.strftime("%d %b") + " • " + daily["event_name"]
    return daily.loc[:, cols]


def compute_event_top_products(
    df_filtered: pd.DataFrame,
    event_order: list[str] | None = None,
    top_n: int = 3,
    include_tiny_in_heatmap: bool = True,
    tiny_events: set[str] | None = None,
) -> dict[str, Any]:
    """Compute Top-N products per event (qty desc, omzet desc tie-break), overall Top products, and heatmap."""
    empty_ranked = pd.DataFrame(
        columns=[
            "event_name",
            "rank",
            "product_id",
            "product_name",
            "category_name",
            "qty",
            "omzet",
            "event_qty_share_pct",
        ]
    )
    empty_overall = pd.DataFrame(
        columns=[
            "product_id",
            "product_name",
            "category_name",
            "qty",
            "omzet",
            "n_events",
            "avg_event_price",
        ]
    )
    if df_filtered.empty:
        return {
            "df_all_ranked": empty_ranked,
            "df_top_n": empty_ranked,
            "df_overall_top_products": empty_overall,
            "df_heatmap_qty": pd.DataFrame(),
            "df_heatmap_omzet": pd.DataFrame(),
        }

    ev_df = df_filtered[df_filtered["channel_kind"] == "EVENT"].copy()
    if ev_df.empty:
        return {
            "df_all_ranked": empty_ranked,
            "df_top_n": empty_ranked,
            "df_overall_top_products": empty_overall,
            "df_heatmap_qty": pd.DataFrame(),
            "df_heatmap_omzet": pd.DataFrame(),
        }

    ranked = (
        ev_df.groupby(["event_name", "product_id", "product_name", "category_name"], as_index=False)
        .agg(qty=("quantity", "sum"), omzet=("subtotal", "sum"))
        .sort_values(
            by=["event_name", "qty", "omzet", "product_id"],
            ascending=[True, False, False, True],
        )
        .reset_index(drop=True)
    )
    ranked["rank"] = ranked.groupby("event_name").cumcount() + 1
    ev_totals = ranked.groupby("event_name")["qty"].transform("sum").clip(lower=1)
    ranked["event_qty_share_pct"] = (ranked["qty"] / ev_totals) * 100.0

    if event_order:
        order_map = {name: idx for idx, name in enumerate(event_order)}
        ranked["_ev_order"] = ranked["event_name"].map(order_map).fillna(9999)
        ranked = ranked.sort_values(["_ev_order", "rank"]).drop(columns=["_ev_order"]).reset_index(drop=True)

    ranked = ranked.loc[
        :,
        [
            "event_name",
            "rank",
            "product_id",
            "product_name",
            "category_name",
            "qty",
            "omzet",
            "event_qty_share_pct",
        ],
    ]
    df_top_n = ranked[ranked["rank"] <= top_n].reset_index(drop=True)

    overall = (
        ev_df.groupby(["product_id", "product_name", "category_name"], as_index=False)
        .agg(
            qty=("quantity", "sum"),
            omzet=("subtotal", "sum"),
            n_events=("event_name", "nunique"),
        )
        .sort_values(by=["qty", "omzet", "product_id"], ascending=[False, False, True])
        .reset_index(drop=True)
    )
    overall["avg_event_price"] = overall["omzet"] / overall["qty"].clip(lower=1)

    # Build Event x Top-3 Union Heatmap
    heatmap_events = list(event_order) if event_order else sorted(ev_df["event_name"].unique().tolist())
    if not include_tiny_in_heatmap and tiny_events:
        heatmap_events = [ev_name for ev_name in heatmap_events if ev_name not in tiny_events]

    ranked_for_hm = ranked[ranked["event_name"].isin(heatmap_events)]
    union_top3 = ranked_for_hm[ranked_for_hm["rank"] <= 3]
    selected_skus = union_top3["product_id"].unique().tolist()

    if len(heatmap_events) >= 1 and len(selected_skus) >= 1:
        sku_meta = (
            ev_df[ev_df["product_id"].isin(selected_skus)]
            .groupby(["product_id", "product_name", "category_name"], as_index=False)
            .agg(total_qty=("quantity", "sum"))
        )
        sku_meta["cat_prio"] = sku_meta["category_name"].map(_HEATMAP_CATEGORY_PRIORITY).fillna(9)
        sku_meta = sku_meta.sort_values(
            by=["cat_prio", "total_qty", "product_id"], ascending=[True, False, True]
        )
        ordered_product_names = sku_meta["product_name"].tolist()

        ev_hm_src = ev_df[
            (ev_df["event_name"].isin(heatmap_events)) & (ev_df["product_id"].isin(selected_skus))
        ]
        hm_qty = (
            ev_hm_src.pivot_table(
                index="event_name",
                columns="product_name",
                values="quantity",
                aggfunc="sum",
                fill_value=0,
            )
            .reindex(index=heatmap_events, columns=ordered_product_names, fill_value=0)
            .astype(int)
        )
        hm_omzet = (
            ev_hm_src.pivot_table(
                index="event_name",
                columns="product_name",
                values="subtotal",
                aggfunc="sum",
                fill_value=0,
            )
            .reindex(index=heatmap_events, columns=ordered_product_names, fill_value=0)
            .astype(float)
        )
    else:
        hm_qty = pd.DataFrame()
        hm_omzet = pd.DataFrame()

    return {
        "df_all_ranked": ranked,
        "df_top_n": df_top_n,
        "df_overall_top_products": overall,
        "df_heatmap_qty": hm_qty,
        "df_heatmap_omzet": hm_omzet,
    }


def compute_category_contribution(
    df_filtered: pd.DataFrame,
    df_categories: pd.DataFrame,
    include_zero_categories: bool = True,
    sort_by: str = "omzet",
) -> dict[str, Any]:
    """Compute P5 category contribution (purely quantity & revenue) and cross-channel mix."""
    empty_cat = pd.DataFrame(
        columns=[
            "category_name",
            "qty",
            "qty_pct",
            "omzet",
            "omzet_pct",
            "omzet_cum_pct",
            "qty_cum_pct",
            "avg_unit_price",
            "active_sku",
        ]
    )
    if df_filtered.empty:
        return {
            "df_categories_stat": empty_cat,
            "df_channel_omzet_pct": pd.DataFrame(),
            "df_channel_qty_pct": pd.DataFrame(),
            "df_channel_omzet_abs": pd.DataFrame(),
            "df_channel_qty_abs": pd.DataFrame(),
            "active_channels": [],
            "total_qty": 0,
            "total_omzet": 0.0,
            "top3_omzet_share_pct": 0.0,
            "bottom3_omzet_share_pct": 0.0,
            "bottom4_omzet_share_pct": 0.0,
        }

    cat_agg = (
        df_filtered.groupby("category_name", as_index=False)
        .agg(
            qty=("quantity", "sum"),
            omzet=("subtotal", "sum"),
            active_sku=("product_id", "nunique"),
        )
    )

    if include_zero_categories and not df_categories.empty:
        all_cat_names = df_categories["category_name"].tolist()
        extra_cats = [c for c in cat_agg["category_name"].tolist() if c not in all_cat_names]
        full_index = all_cat_names + extra_cats
        cat_agg = (
            cat_agg.set_index("category_name")
            .reindex(full_index, fill_value=0)
            .reset_index()
            .rename(columns={"index": "category_name"})
        )

    cat_agg["qty"] = cat_agg["qty"].astype(int)
    cat_agg["active_sku"] = cat_agg["active_sku"].astype(int)
    cat_agg["omzet"] = cat_agg["omzet"].astype(float)

    total_qty = int(cat_agg["qty"].sum())
    total_omzet = float(cat_agg["omzet"].sum())

    cat_agg["qty_pct"] = (cat_agg["qty"] / total_qty * 100.0) if total_qty > 0 else 0.0
    cat_agg["omzet_pct"] = (cat_agg["omzet"] / total_omzet * 100.0) if total_omzet > 0 else 0.0
    cat_agg["avg_unit_price"] = [
        (omz / q) if q > 0 else 0.0 for omz, q in zip(cat_agg["omzet"], cat_agg["qty"])
    ]

    # Always compute canonical cumulative omzet % sorted by omzet descending first
    by_omzet = cat_agg.sort_values(
        by=["omzet", "qty", "category_name"], ascending=[False, False, True]
    ).reset_index(drop=True)
    top3_omzet_share_pct = float(by_omzet.head(3)["omzet_pct"].sum())
    bottom3_omzet_share_pct = float(by_omzet.tail(3)["omzet_pct"].sum())
    bottom4_omzet_share_pct = float(by_omzet.tail(4)["omzet_pct"].sum())

    if sort_by == "qty":
        sort_cols = ["qty", "omzet", "category_name"]
    elif sort_by == "avg_unit_price":
        sort_cols = ["avg_unit_price", "omzet", "category_name"]
    else:
        sort_cols = ["omzet", "qty", "category_name"]

    cat_stat = cat_agg.sort_values(by=sort_cols, ascending=[False, False, True]).reset_index(drop=True)
    cat_stat["omzet_cum_pct"] = cat_stat["omzet_pct"].cumsum()
    cat_stat["qty_cum_pct"] = cat_stat["qty_pct"].cumsum()

    cat_order = cat_stat["category_name"].tolist()
    active_channels = sorted(df_filtered["sales_channel_name"].dropna().unique().tolist())

    ch_omzet_abs = (
        df_filtered.pivot_table(
            index="category_name",
            columns="sales_channel_name",
            values="subtotal",
            aggfunc="sum",
            fill_value=0,
        )
        .reindex(index=cat_order, fill_value=0)
        .astype(float)
    )
    ch_qty_abs = (
        df_filtered.pivot_table(
            index="category_name",
            columns="sales_channel_name",
            values="quantity",
            aggfunc="sum",
            fill_value=0,
        )
        .reindex(index=cat_order, fill_value=0)
        .astype(int)
    )

    ch_omzet_sums = ch_omzet_abs.sum(axis=0).replace(0, pd.NA)
    ch_qty_sums = ch_qty_abs.sum(axis=0).replace(0, pd.NA)
    ch_omzet_pct = (ch_omzet_abs.div(ch_omzet_sums, axis=1) * 100.0).fillna(0.0)
    ch_qty_pct = (ch_qty_abs.div(ch_qty_sums, axis=1) * 100.0).fillna(0.0)

    return {
        "df_categories_stat": cat_stat.loc[
            :,
            [
                "category_name",
                "qty",
                "qty_pct",
                "omzet",
                "omzet_pct",
                "omzet_cum_pct",
                "qty_cum_pct",
                "avg_unit_price",
                "active_sku",
            ],
        ],
        "df_channel_omzet_pct": ch_omzet_pct,
        "df_channel_qty_pct": ch_qty_pct,
        "df_channel_omzet_abs": ch_omzet_abs,
        "df_channel_qty_abs": ch_qty_abs,
        "active_channels": active_channels,
        "total_qty": total_qty,
        "total_omzet": total_omzet,
        "top3_omzet_share_pct": top3_omzet_share_pct,
        "bottom3_omzet_share_pct": bottom3_omzet_share_pct,
        "bottom4_omzet_share_pct": bottom4_omzet_share_pct,
    }


def compute_event_category_pulse(
    df_filtered: pd.DataFrame,
    df_event_periods: pd.DataFrame,
    df_categories: pd.DataFrame,
    df_catalog: pd.DataFrame,
) -> dict[str, Any]:
    """Compute top-level Executive Pulse KPIs for the Event & Category page."""
    if df_filtered.empty:
        return {
            "total_qty": 0,
            "total_omzet": 0.0,
            "total_rows": 0,
            "total_sales": 0,
            "active_channels": [],
            "active_products": 0,
            "catalog_products": int(len(df_catalog)),
            "mitra_qty_share_pct": 0.0,
            "event_qty_share_pct": 0.0,
            "mitra_omzet_share_pct": 0.0,
            "event_omzet_share_pct": 0.0,
            "best_event_name": "-",
            "best_event_omzet_day": 0.0,
            "best_event_trx_days": 0,
            "most_reliable_event_name": "-",
            "event_total_omzet": 0.0,
            "event_total_qty": 0,
            "event_count": 0,
            "event_trx_days": 0,
            "top_category_name": "-",
            "top_category_qty_pct": 0.0,
            "top_category_omzet_pct": 0.0,
            "catalog_categories_count": int(len(df_categories)),
        }

    total_qty = int(df_filtered["quantity"].sum())
    total_omzet = float(df_filtered["subtotal"].sum())
    ev_mask = df_filtered["channel_kind"] == "EVENT"
    ev_qty = int(df_filtered.loc[ev_mask, "quantity"].sum())
    ev_omzet = float(df_filtered.loc[ev_mask, "subtotal"].sum())
    mb_qty = total_qty - ev_qty
    mb_omzet = total_omzet - ev_omzet

    ev_perf = compute_event_performance(df_filtered, df_event_periods, day_basis="transaction")
    cat_res = compute_category_contribution(df_filtered, df_categories, include_zero_categories=True)

    best_ev = ev_perf["best_event_row"]
    reliable_ev = ev_perf["most_reliable_event_row"]
    df_cat_stat = cat_res["df_categories_stat"]
    top_cat = df_cat_stat.iloc[0].to_dict() if not df_cat_stat.empty else None

    return {
        "total_qty": total_qty,
        "total_omzet": total_omzet,
        "total_rows": int(len(df_filtered)),
        "total_sales": int(df_filtered["sale_id"].nunique()),
        "active_channels": sorted(df_filtered["sales_channel_name"].dropna().unique().tolist()),
        "active_products": int(df_filtered["product_id"].nunique()),
        "catalog_products": int(len(df_catalog)),
        "mitra_qty_share_pct": (mb_qty / total_qty * 100.0) if total_qty > 0 else 0.0,
        "event_qty_share_pct": (ev_qty / total_qty * 100.0) if total_qty > 0 else 0.0,
        "mitra_omzet_share_pct": (mb_omzet / total_omzet * 100.0) if total_omzet > 0 else 0.0,
        "event_omzet_share_pct": (ev_omzet / total_omzet * 100.0) if total_omzet > 0 else 0.0,
        "best_event_name": str(best_ev["event_name"]) if best_ev else "-",
        "best_event_omzet_day": float(best_ev["omzet_day"]) if best_ev else 0.0,
        "best_event_trx_days": int(best_ev["trx_days"]) if best_ev else 0,
        "most_reliable_event_name": str(reliable_ev["event_name"]) if reliable_ev else "-",
        "event_total_omzet": float(ev_perf["total_omzet"]),
        "event_total_qty": int(ev_perf["total_qty"]),
        "event_count": int(ev_perf["total_events"]),
        "event_trx_days": int(ev_perf["total_trx_days"]),
        "top_category_name": str(top_cat["category_name"]) if top_cat else "-",
        "top_category_qty_pct": float(top_cat["qty_pct"]) if top_cat else 0.0,
        "top_category_omzet_pct": float(top_cat["omzet_pct"]) if top_cat else 0.0,
        "catalog_categories_count": int(len(df_categories)),
    }
