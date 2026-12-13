from __future__ import annotations

from datetime import date
from typing import Any

import numpy as np
import pandas as pd

EXPENSE_PERIOD_ALL = "Semua Data (Jan – Mar 2026)"
EXPENSE_PERIOD_FEB_MAR = "Operasional Penuh (Feb – Mar 2026)"
EXPENSE_PERIOD_CUSTOM = "Pilih Manual"
EXPENSE_FEB_MAR_WINDOW: tuple[date, date] = (date(2026, 2, 1), date(2026, 3, 31))

TREATMENT_ORDER: tuple[str, ...] = (
    "OPERATING_EXPENSE",
    "COGS_PURCHASE",
    "OWNER_DRAW_OR_PETTY_CASH",
    "UNCLASSIFIED",
)
PAYMENT_METHODS_ORDER: tuple[str, ...] = ("TRANSFER", "TUNAI", "QRIS")
CYCLE_BUCKETS_ORDER: tuple[str, ...] = (
    "1. Awal Bulan (Tgl 1-9)",
    "2. Siklus Gajian (Tgl 10-11)",
    "3. Tengah Bulan (Tgl 12-25)",
    "4. Akhir Bulan / Rekap (Tgl 26-31)",
)


def _assign_cycle_bucket(day: int) -> str:
    if day <= 9:
        return CYCLE_BUCKETS_ORDER[0]
    if day <= 11:
        return CYCLE_BUCKETS_ORDER[1]
    if day <= 25:
        return CYCLE_BUCKETS_ORDER[2]
    return CYCLE_BUCKETS_ORDER[3]


def apply_expense_filters(
    df_expenses: pd.DataFrame,
    date_range: tuple[date, date] | None = None,
    selected_treatments: list[str] | None = None,
    selected_categories: list[str] | None = None,
    selected_payment_methods: list[str] | None = None,
) -> pd.DataFrame:
    """Apply global Expense sidebar filters cleanly."""
    if df_expenses.empty:
        return df_expenses.copy()

    filtered = df_expenses.copy()
    if date_range is not None and len(date_range) == 2:
        start_ts = pd.Timestamp(min(date_range[0], date_range[1]))
        end_ts = pd.Timestamp(max(date_range[0], date_range[1]))
        filtered = filtered[
            (filtered["transaction_date"] >= start_ts)
            & (filtered["transaction_date"] <= end_ts)
        ]

    if selected_treatments:
        filtered = filtered[filtered["treatment_label"].isin(selected_treatments)]

    if selected_categories:
        filtered = filtered[filtered["category_name"].isin(selected_categories)]

    if selected_payment_methods:
        filtered = filtered[filtered["payment_method"].isin(selected_payment_methods)]

    return filtered.reset_index(drop=True)


def compute_expense_pulse(df_filtered: pd.DataFrame) -> dict[str, Any]:
    """Compute top-level KPI metrics for the Expense & Cash Outflow page."""
    if df_filtered.empty:
        return {
            "total_amount": 0,
            "opex_amount": 0,
            "opex_share_pct": 0.0,
            "cogs_amount": 0,
            "cogs_share_pct": 0.0,
            "petty_cash_amount": 0,
            "unclassified_amount": 0,
            "special_amount": 0,
            "special_share_pct": 0.0,
            "trx_count": 0,
            "active_days": 0,
            "mean_amount": 0.0,
            "median_amount": 0.0,
            "max_amount": 0,
            "top_category_name": "-",
            "top_category_amount": 0,
            "top_category_share_pct": 0.0,
            "includes_partial_jan": False,
        }

    total_amount = int(df_filtered["amount"].sum())
    treat_sums = df_filtered.groupby("treatment_label")["amount"].sum().to_dict()
    opex_amount = int(treat_sums.get("OPERATING_EXPENSE", 0))
    cogs_amount = int(treat_sums.get("COGS_PURCHASE", 0))
    petty_cash_amount = int(treat_sums.get("OWNER_DRAW_OR_PETTY_CASH", 0))
    unclassified_amount = int(treat_sums.get("UNCLASSIFIED", 0))
    special_amount = petty_cash_amount + unclassified_amount

    cat_sums = (
        df_filtered.groupby("category_name", as_index=False)["amount"]
        .sum()
        .sort_values("amount", ascending=False)
    )
    top_cat_name = str(cat_sums.iloc[0]["category_name"])
    top_cat_amount = int(cat_sums.iloc[0]["amount"])

    jan_mask = df_filtered["transaction_date"].dt.strftime("%Y-%m") == "2026-01"
    includes_partial_jan = bool(
        jan_mask.any() and int(df_filtered.loc[jan_mask, "transaction_date"].nunique()) <= 2
    )

    denom = total_amount if total_amount > 0 else 1
    return {
        "total_amount": total_amount,
        "opex_amount": opex_amount,
        "opex_share_pct": opex_amount / denom * 100.0,
        "cogs_amount": cogs_amount,
        "cogs_share_pct": cogs_amount / denom * 100.0,
        "petty_cash_amount": petty_cash_amount,
        "unclassified_amount": unclassified_amount,
        "special_amount": special_amount,
        "special_share_pct": special_amount / denom * 100.0,
        "trx_count": int(len(df_filtered)),
        "active_days": int(df_filtered["transaction_date"].nunique()),
        "mean_amount": float(df_filtered["amount"].mean()),
        "median_amount": float(df_filtered["amount"].median()),
        "max_amount": int(df_filtered["amount"].max()),
        "top_category_name": top_cat_name,
        "top_category_amount": top_cat_amount,
        "top_category_share_pct": top_cat_amount / denom * 100.0,
        "includes_partial_jan": includes_partial_jan,
    }


def compute_expense_pareto(
    df_filtered: pd.DataFrame,
    threshold_pct: float = 80.0,
) -> dict[str, Any]:
    """Compute D1 Pareto category table and accounting classification summary."""
    empty_cat = pd.DataFrame(
        columns=[
            "rank",
            "category_name",
            "treatment_label",
            "trx_count",
            "total_amount",
            "avg_amount",
            "share_pct",
            "cum_pct",
            "is_pareto_cutoff",
        ]
    )
    empty_treat = pd.DataFrame(
        columns=["treatment_label", "trx_count", "total_amount", "share_pct"]
    )
    if df_filtered.empty:
        return {
            "df_pareto": empty_cat,
            "df_treatments": empty_treat,
            "cutoff_count": 0,
            "cutoff_category": "-",
            "cutoff_cum_pct": 0.0,
            "total_amount": 0,
            "threshold_pct": float(threshold_pct),
        }

    total_amount = int(df_filtered["amount"].sum())
    denom = total_amount if total_amount > 0 else 1

    df_pareto = (
        df_filtered.groupby(["category_name", "treatment_label"], as_index=False)
        .agg(
            trx_count=("id", "count"),
            total_amount=("amount", "sum"),
            avg_amount=("amount", "mean"),
        )
        .sort_values(["total_amount", "category_name"], ascending=[False, True], kind="mergesort")
        .reset_index(drop=True)
    )
    df_pareto["rank"] = np.arange(1, len(df_pareto) + 1)
    df_pareto["share_pct"] = df_pareto["total_amount"] / denom * 100.0
    df_pareto["cum_pct"] = df_pareto["share_pct"].cumsum()

    crossing_mask = df_pareto["cum_pct"] >= float(threshold_pct)
    crossing_idx = int(crossing_mask.idxmax()) if crossing_mask.any() else len(df_pareto) - 1
    df_pareto["is_pareto_cutoff"] = False
    df_pareto.loc[:crossing_idx, "is_pareto_cutoff"] = True

    df_treatments = (
        df_filtered.groupby("treatment_label", as_index=False)
        .agg(trx_count=("id", "count"), total_amount=("amount", "sum"))
        .sort_values("total_amount", ascending=False, kind="mergesort")
        .reset_index(drop=True)
    )
    df_treatments["share_pct"] = df_treatments["total_amount"] / denom * 100.0

    return {
        "df_pareto": df_pareto,
        "df_treatments": df_treatments,
        "cutoff_count": crossing_idx + 1,
        "cutoff_category": str(df_pareto.loc[crossing_idx, "category_name"]),
        "cutoff_cum_pct": float(df_pareto.loc[crossing_idx, "cum_pct"]),
        "total_amount": total_amount,
        "threshold_pct": float(threshold_pct),
    }


def compute_expense_time_patterns(df_filtered: pd.DataFrame) -> dict[str, Any]:
    """Compute D2 daily timeline, cycle buckets, monthly stats, and Feb-vs-Mar MoM comparison."""
    empty_daily = pd.DataFrame(
        columns=["transaction_date", "trx_count", "total_amount", "year_month"]
    )
    empty_monthly = pd.DataFrame(
        columns=[
            "year_month",
            "trx_count",
            "active_days",
            "total_amount",
            "mean_amount",
            "median_amount",
            "max_amount",
            "share_pct",
        ]
    )
    empty_cycle = pd.DataFrame(
        columns=["cycle_bucket", "trx_count", "active_days", "total_amount", "share_pct"]
    )
    empty_top = pd.DataFrame(columns=["transaction_date", "trx_count", "total_amount"])
    empty_mom = pd.DataFrame(
        columns=["category_name", "treatment_label", "month_a", "month_b", "delta_rp", "delta_pct"]
    )

    if df_filtered.empty:
        return {
            "df_daily": empty_daily,
            "df_monthly": empty_monthly,
            "df_cycle": empty_cycle,
            "df_top_days": empty_top,
            "has_mom_comparison": False,
            "month_a": None,
            "month_b": None,
            "total_a": 0,
            "total_b": 0,
            "delta_rp": 0,
            "delta_pct": None,
            "df_mom_category": empty_mom,
            "df_mom_treatment": pd.DataFrame(),
            "top_cycle_bucket": "-",
            "top_cycle_amount": 0,
            "top_cycle_share_pct": 0.0,
        }

    total_amount = int(df_filtered["amount"].sum())
    denom = total_amount if total_amount > 0 else 1

    enriched = df_filtered.copy()
    enriched["year_month"] = enriched["transaction_date"].dt.strftime("%Y-%m")
    enriched["cycle_bucket"] = enriched["transaction_date"].dt.day.map(_assign_cycle_bucket)

    daily_active = (
        enriched.groupby(["transaction_date", "year_month"], as_index=False)
        .agg(trx_count=("id", "count"), total_amount=("amount", "sum"))
        .sort_values("transaction_date")
        .reset_index(drop=True)
    )
    full_cal = pd.date_range(
        enriched["transaction_date"].min(), enriched["transaction_date"].max(), freq="D"
    )
    df_daily = (
        pd.DataFrame({"transaction_date": full_cal})
        .merge(daily_active[["transaction_date", "trx_count", "total_amount"]], on="transaction_date", how="left")
        .fillna({"trx_count": 0, "total_amount": 0})
    )
    df_daily["trx_count"] = df_daily["trx_count"].astype("int64")
    df_daily["total_amount"] = df_daily["total_amount"].astype("int64")
    df_daily["year_month"] = df_daily["transaction_date"].dt.strftime("%Y-%m")

    df_top_days = (
        daily_active.nlargest(10, "total_amount")[["transaction_date", "trx_count", "total_amount"]]
        .reset_index(drop=True)
    )

    df_monthly = (
        enriched.groupby("year_month", as_index=False)
        .agg(
            trx_count=("id", "count"),
            active_days=("transaction_date", "nunique"),
            total_amount=("amount", "sum"),
            mean_amount=("amount", "mean"),
            median_amount=("amount", "median"),
            max_amount=("amount", "max"),
        )
        .sort_values("year_month")
        .reset_index(drop=True)
    )
    df_monthly["share_pct"] = df_monthly["total_amount"] / denom * 100.0

    df_cycle = (
        enriched.groupby("cycle_bucket", as_index=False)
        .agg(
            trx_count=("id", "count"),
            active_days=("transaction_date", "nunique"),
            total_amount=("amount", "sum"),
        )
    )
    df_cycle["cycle_bucket"] = pd.Categorical(
        df_cycle["cycle_bucket"], categories=list(CYCLE_BUCKETS_ORDER), ordered=True
    )
    df_cycle = df_cycle.sort_values("cycle_bucket").reset_index(drop=True)
    df_cycle["share_pct"] = df_cycle["total_amount"] / denom * 100.0

    top_cycle_row = df_cycle.sort_values("total_amount", ascending=False).iloc[0]

    # MoM comparison: prioritize 2026-02 vs 2026-03 when both exist
    months = sorted(enriched["year_month"].unique().tolist())
    has_mom = len(months) >= 2
    month_a: str | None = None
    month_b: str | None = None
    total_a = 0
    total_b = 0
    delta_rp = 0
    delta_pct: float | None = None
    df_mom_cat = empty_mom
    df_mom_treat = pd.DataFrame()

    if has_mom:
        if "2026-02" in months and "2026-03" in months:
            month_a, month_b = "2026-02", "2026-03"
        else:
            month_a, month_b = months[-2], months[-1]

        df_ab = enriched[enriched["year_month"].isin([month_a, month_b])].copy()
        piv_cat = pd.pivot_table(
            df_ab,
            index=["category_name", "treatment_label"],
            columns="year_month",
            values="amount",
            aggfunc="sum",
            fill_value=0,
        ).reset_index()
        if month_a not in piv_cat.columns:
            piv_cat[month_a] = 0
        if month_b not in piv_cat.columns:
            piv_cat[month_b] = 0
        piv_cat = piv_cat.rename(columns={month_a: "amount_a", month_b: "amount_b"})
        piv_cat["delta_rp"] = piv_cat["amount_b"] - piv_cat["amount_a"]
        piv_cat["delta_pct"] = np.where(
            piv_cat["amount_a"] > 0,
            (piv_cat["delta_rp"] / piv_cat["amount_a"]) * 100.0,
            np.nan,
        )
        piv_cat["combined_ab"] = piv_cat["amount_a"] + piv_cat["amount_b"]
        df_mom_cat = piv_cat.sort_values("combined_ab", ascending=False).reset_index(drop=True)

        df_mom_treat = (
            df_mom_cat.groupby("treatment_label", as_index=False)[["amount_a", "amount_b"]]
            .sum()
            .assign(
                delta_rp=lambda d: d["amount_b"] - d["amount_a"],
                delta_pct=lambda d: np.where(
                    d["amount_a"] > 0,
                    (d["amount_b"] - d["amount_a"]) / d["amount_a"] * 100.0,
                    np.nan,
                ),
            )
            .sort_values("amount_a", ascending=False)
            .reset_index(drop=True)
        )

        total_a = int(df_mom_cat["amount_a"].sum())
        total_b = int(df_mom_cat["amount_b"].sum())
        delta_rp = total_b - total_a
        delta_pct = (delta_rp / total_a * 100.0) if total_a > 0 else None

    return {
        "df_daily": df_daily,
        "df_monthly": df_monthly,
        "df_cycle": df_cycle,
        "df_top_days": df_top_days,
        "has_mom_comparison": has_mom,
        "month_a": month_a,
        "month_b": month_b,
        "total_a": total_a,
        "total_b": total_b,
        "delta_rp": delta_rp,
        "delta_pct": delta_pct,
        "df_mom_category": df_mom_cat,
        "df_mom_treatment": df_mom_treat,
        "top_cycle_bucket": str(top_cycle_row["cycle_bucket"]),
        "top_cycle_amount": int(top_cycle_row["total_amount"]),
        "top_cycle_share_pct": float(top_cycle_row["share_pct"]),
    }


def compute_expense_payment_profile(df_filtered: pd.DataFrame) -> dict[str, Any]:
    """Compute D3 payment method value vs frequency, category-payment matrix, and special items."""
    empty_pay = pd.DataFrame(
        columns=[
            "payment_method",
            "trx_count",
            "trx_share_pct",
            "total_amount",
            "amount_share_pct",
            "mean_amount",
            "median_amount",
            "q25_amount",
            "q75_amount",
            "max_amount",
        ]
    )
    if df_filtered.empty:
        return {
            "df_payments": empty_pay,
            "df_cat_payment_pct": pd.DataFrame(),
            "df_cat_payment_rp": pd.DataFrame(),
            "df_special_items": pd.DataFrame(),
        }

    total_amount = int(df_filtered["amount"].sum())
    total_trx = len(df_filtered)
    denom_amt = total_amount if total_amount > 0 else 1
    denom_trx = total_trx if total_trx > 0 else 1

    df_payments = (
        df_filtered.groupby("payment_method", as_index=False)
        .agg(
            trx_count=("id", "count"),
            total_amount=("amount", "sum"),
            mean_amount=("amount", "mean"),
            median_amount=("amount", "median"),
            q25_amount=("amount", lambda s: s.quantile(0.25)),
            q75_amount=("amount", lambda s: s.quantile(0.75)),
            max_amount=("amount", "max"),
        )
    )
    df_payments["trx_share_pct"] = df_payments["trx_count"] / denom_trx * 100.0
    df_payments["amount_share_pct"] = df_payments["total_amount"] / denom_amt * 100.0
    df_payments["payment_method"] = pd.Categorical(
        df_payments["payment_method"], categories=list(PAYMENT_METHODS_ORDER), ordered=True
    )
    df_payments = df_payments.sort_values("payment_method").reset_index(drop=True)

    cat_order = (
        df_filtered.groupby("category_name")["amount"]
        .sum()
        .sort_values(ascending=False)
        .index.tolist()
    )
    piv_rp = pd.pivot_table(
        df_filtered,
        index="category_name",
        columns="payment_method",
        values="amount",
        aggfunc="sum",
        fill_value=0,
    )
    for col in PAYMENT_METHODS_ORDER:
        if col not in piv_rp.columns:
            piv_rp[col] = 0
    piv_rp = piv_rp[list(PAYMENT_METHODS_ORDER)].loc[cat_order]
    row_totals = piv_rp.sum(axis=1).replace(0, 1)
    piv_pct = piv_rp.div(row_totals, axis=0) * 100.0

    special_mask = df_filtered["treatment_label"].isin(
        ["OWNER_DRAW_OR_PETTY_CASH", "UNCLASSIFIED"]
    )
    df_special = (
        df_filtered.loc[
            special_mask,
            [
                "transaction_date",
                "category_name",
                "treatment_label",
                "payment_method",
                "amount",
                "description",
            ],
        ]
        .sort_values(["transaction_date", "amount"], ascending=[True, False])
        .reset_index(drop=True)
    )

    return {
        "df_payments": df_payments,
        "df_cat_payment_pct": piv_pct,
        "df_cat_payment_rp": piv_rp,
        "df_special_items": df_special,
    }
