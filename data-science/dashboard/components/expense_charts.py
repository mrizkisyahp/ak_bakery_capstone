from __future__ import annotations

from typing import Any

import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots

from components.theme import (
    EXPENSE_TREATMENT_COLORS,
    PALETTE,
    PAYMENT_METHOD_COLORS,
    apply_standard_layout,
    format_idr,
    format_int,
    format_pct,
)
from services.expense_metrics import PAYMENT_METHODS_ORDER, TREATMENT_ORDER


def _empty_figure(title: str, message: str, height: int = 360) -> go.Figure:
    fig = go.Figure()
    fig.add_annotation(
        text=message,
        x=0.5,
        y=0.5,
        xref="paper",
        yref="paper",
        showarrow=False,
        font=dict(size=14, color=PALETTE["stable"]),
    )
    fig.update_xaxes(visible=False)
    fig.update_yaxes(visible=False)
    return apply_standard_layout(fig, title=title, height=height)


def build_expense_pareto_chart(
    pareto_result: dict[str, Any],
    threshold_pct: float = 80.0,
) -> go.Figure:
    """D1a: Dual-axis Pareto chart of expense categories colored by report_treatment."""
    title = f"Pareto Pengeluaran per Kategori (Ambang {threshold_pct:.0f}%)"
    df_pareto = pareto_result.get("df_pareto", pd.DataFrame())
    if df_pareto.empty:
        return _empty_figure(title, "Tidak ada data pengeluaran pada filter aktif.")

    fig = make_subplots(specs=[[{"secondary_y": True}]])

    # Add bar traces grouped by treatment_label so legend stays clean
    categories = df_pareto["category_name"].tolist()
    for treatment in TREATMENT_ORDER:
        sub = df_pareto[df_pareto["treatment_label"] == treatment]
        if sub.empty:
            continue
        hover_texts = [
            (
                f"<b>{row['category_name']}</b> (#{int(row['rank'])})<br>"
                f"Klasifikasi: {row['treatment_label']}<br>"
                f"Total: <b>{format_idr(row['total_amount'])}</b> ({format_pct(row['share_pct'])})<br>"
                f"Kumulatif: <b>{format_pct(row['cum_pct'])}</b><br>"
                f"Frekuensi: {format_int(row['trx_count'])} trx • Rata-rata {format_idr(row['avg_amount'])}"
            )
            for _, row in sub.iterrows()
        ]
        fig.add_trace(
            go.Bar(
                x=sub["category_name"],
                y=sub["total_amount"],
                name=treatment,
                marker_color=EXPENSE_TREATMENT_COLORS.get(treatment, PALETTE["slate_neutral"]),
                hovertext=hover_texts,
                hoverinfo="text",
            ),
            secondary_y=False,
        )

    fig.add_trace(
        go.Scatter(
            x=categories,
            y=df_pareto["cum_pct"],
            name="Kumulatif (%)",
            mode="lines+markers",
            line=dict(color=PALETTE["text_dark"], width=2.5),
            marker=dict(size=7, color=PALETTE["text_dark"]),
            hovertemplate="<b>%{x}</b><br>Kumulatif: %{y:.2f}%<extra></extra>",
        ),
        secondary_y=True,
    )

    fig.add_hline(
        y=float(threshold_pct),
        line_dash="dash",
        line_color=PALETTE["warning"],
        line_width=1.6,
        secondary_y=True,
    )

    cutoff_cat = pareto_result.get("cutoff_category", "-")
    cutoff_pct = pareto_result.get("cutoff_cum_pct", 0.0)
    cutoff_cnt = pareto_result.get("cutoff_count", 0)
    if cutoff_cnt > 0 and cutoff_cat in categories:
        fig.add_annotation(
            x=cutoff_cat,
            y=cutoff_pct,
            yref="y2",
            text=f"Top {cutoff_cnt} = {format_pct(cutoff_pct)}",
            showarrow=True,
            arrowhead=2,
            ax=38,
            ay=-28,
            font=dict(size=12, color=PALETTE["warning"]),
        )

    fig.update_xaxes(categoryorder="array", categoryarray=categories, tickangle=-28)
    fig.update_yaxes(title_text="Total Pengeluaran (Rp)", secondary_y=False)
    fig.update_yaxes(
        title_text="Persentase Kumulatif (%)",
        range=[0, 108],
        showgrid=False,
        secondary_y=True,
    )
    fig.update_layout(
        barmode="relative",
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0),
    )
    return apply_standard_layout(fig, title=title, height=450)


def build_expense_treatment_chart(df_treatments: pd.DataFrame) -> go.Figure:
    """D1b: Horizontal bar breakdown by accounting classification (report_treatment)."""
    title = "Proporsi Klasifikasi Akuntansi (report_treatment)"
    if df_treatments.empty:
        return _empty_figure(title, "Tidak ada data klasifikasi pada filter aktif.")

    plot_df = df_treatments.sort_values("total_amount", ascending=True).reset_index(drop=True)
    colors = [
        EXPENSE_TREATMENT_COLORS.get(t, PALETTE["slate_neutral"])
        for t in plot_df["treatment_label"]
    ]
    labels = [
        f"{format_idr(row['total_amount'])} ({format_pct(row['share_pct'])})"
        for _, row in plot_df.iterrows()
    ]
    hover_texts = [
        (
            f"<b>{row['treatment_label']}</b><br>"
            f"Total: <b>{format_idr(row['total_amount'])}</b> ({format_pct(row['share_pct'])})<br>"
            f"Transaksi: {format_int(row['trx_count'])} trx"
        )
        for _, row in plot_df.iterrows()
    ]

    fig = go.Figure(
        go.Bar(
            y=plot_df["treatment_label"],
            x=plot_df["total_amount"],
            orientation="h",
            marker_color=colors,
            text=labels,
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_texts,
            hoverinfo="text",
        )
    )
    max_x = float(plot_df["total_amount"].max())
    fig.update_xaxes(title_text="Total Pengeluaran (Rp)", range=[0, max_x * 1.38 if max_x > 0 else 1])
    fig.update_yaxes(title_text="")
    return apply_standard_layout(fig, title=title, height=450)


def build_expense_daily_timeline_chart(
    df_daily: pd.DataFrame,
    includes_partial_jan: bool = False,
) -> go.Figure:
    """D2a: Daily cash outflow bar timeline highlighting spikes & partial January."""
    title = "Timeline Arus Kas Keluar Harian"
    if df_daily.empty:
        return _empty_figure(title, "Tidak ada data harian pada filter aktif.")

    hover_texts = [
        (
            f"<b>{row['transaction_date'].strftime('%Y-%m-%d')}</b><br>"
            f"Total Keluar: <b>{format_idr(row['total_amount'])}</b><br>"
            f"Transaksi: {format_int(row['trx_count'])} trx"
        )
        for _, row in df_daily.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=df_daily["transaction_date"],
            y=df_daily["total_amount"],
            marker_color=PALETTE["primary_blue"],
            name="Pengeluaran Harian",
            hovertext=hover_texts,
            hoverinfo="text",
        )
    )

    if includes_partial_jan:
        jan_rows = df_daily[df_daily["year_month"] == "2026-01"]
        if not jan_rows.empty:
            fig.add_vrect(
                x0=jan_rows["transaction_date"].min(),
                x1=pd.Timestamp("2026-01-31"),
                fillcolor="#F59E0B",
                opacity=0.12,
                line_width=0,
                annotation_text="Jan: Gaji Saja (Belum Penuh)",
                annotation_position="top left",
            )

    # Annotate top 3 peak outflow dates
    top3 = df_daily[df_daily["total_amount"] > 0].nlargest(3, "total_amount")
    for _, row in top3.iterrows():
        fig.add_annotation(
            x=row["transaction_date"],
            y=row["total_amount"],
            text=f"{row['transaction_date'].strftime('%d %b')}: {format_idr(row['total_amount'])}",
            showarrow=True,
            arrowhead=2,
            ay=-26,
            font=dict(size=11, color=PALETTE["text_dark"]),
        )

    max_y = float(df_daily["total_amount"].max())
    fig.update_xaxes(title_text="Tanggal")
    fig.update_yaxes(
        title_text="Pengeluaran Harian (Rp)",
        range=[0, max_y * 1.24 if max_y > 0 else 1],
    )
    return apply_standard_layout(fig, title=title, height=430)


def build_expense_cycle_bucket_chart(df_cycle: pd.DataFrame) -> go.Figure:
    """D2b: Cash outflow distribution across monthly date cycles (Awal, Tgl 10-11, Tengah, Akhir)."""
    title = "Konsentrasi Arus Kas Keluar per Siklus Tanggal"
    if df_cycle.empty:
        return _empty_figure(title, "Tidak ada data siklus tanggal pada filter aktif.")

    labels = [
        f"{format_idr(row['total_amount'])} ({format_pct(row['share_pct'])})"
        for _, row in df_cycle.iterrows()
    ]
    hover_texts = [
        (
            f"<b>{row['cycle_bucket']}</b><br>"
            f"Total: <b>{format_idr(row['total_amount'])}</b> ({format_pct(row['share_pct'])})<br>"
            f"Transaksi: {format_int(row['trx_count'])} trx • {int(row['active_days'])} hari aktif"
        )
        for _, row in df_cycle.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=df_cycle["cycle_bucket"].astype(str),
            y=df_cycle["total_amount"],
            marker_color=[
                PALETTE["medium_blue"],
                PALETTE["warning"],
                PALETTE["primary_blue"],
                "#D97706",
            ][: len(df_cycle)],
            text=labels,
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_texts,
            hoverinfo="text",
        )
    )
    max_y = float(df_cycle["total_amount"].max())
    fig.update_xaxes(title_text="Periode Siklus dalam Sebulan")
    fig.update_yaxes(title_text="Total Pengeluaran (Rp)", range=[0, max_y * 1.22 if max_y > 0 else 1])
    return apply_standard_layout(fig, title=title, height=400)


def build_expense_mom_comparison_chart(
    df_mom_category: pd.DataFrame,
    month_a: str | None,
    month_b: str | None,
) -> go.Figure:
    """D2c: Grouped horizontal bar comparing Month A vs Month B across categories."""
    title = (
        f"Perbandingan Kategori: {month_a} vs {month_b}"
        if month_a and month_b
        else "Perbandingan Antarbulan per Kategori"
    )
    if df_mom_category.empty or not month_a or not month_b:
        return _empty_figure(
            title, "Diperlukan minimal 2 bulan berbeda pada filter aktif untuk perbandingan antarbulan."
        )

    plot_df = df_mom_category.sort_values("combined_ab", ascending=True).reset_index(drop=True)
    fig = go.Figure()
    fig.add_trace(
        go.Bar(
            y=plot_df["category_name"],
            x=plot_df["amount_a"],
            name=month_a,
            orientation="h",
            marker_color=PALETTE["medium_blue"],
            hovertemplate="<b>%{y}</b> (" + month_a + ")<br>Rp %{x:,.0f}<extra></extra>",
        )
    )
    fig.add_trace(
        go.Bar(
            y=plot_df["category_name"],
            x=plot_df["amount_b"],
            name=month_b,
            orientation="h",
            marker_color=PALETTE["primary_blue"],
            hovertemplate="<b>%{y}</b> (" + month_b + ")<br>Rp %{x:,.0f}<extra></extra>",
        )
    )
    fig.update_layout(
        barmode="group",
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0),
    )
    fig.update_xaxes(title_text="Total Pengeluaran (Rp)")
    fig.update_yaxes(title_text="")
    return apply_standard_layout(fig, title=title, height=440)


def build_payment_value_vs_freq_chart(df_payments: pd.DataFrame) -> go.Figure:
    """D3a: Side-by-side comparison of Value Share (%) vs Transaction Frequency Share (%)."""
    title = "Porsi Nilai (Rp) vs Frekuensi Transaksi per Metode Pembayaran"
    if df_payments.empty:
        return _empty_figure(title, "Tidak ada data metode pembayaran pada filter aktif.")

    fig = go.Figure()
    fig.add_trace(
        go.Bar(
            x=df_payments["payment_method"].astype(str),
            y=df_payments["amount_share_pct"],
            name="Porsi Nilai (Rp %)",
            marker_color=PALETTE["primary_blue"],
            text=[format_pct(v) for v in df_payments["amount_share_pct"]],
            textposition="outside",
            cliponaxis=False,
            customdata=df_payments["total_amount"],
            hovertemplate="<b>%{x}</b><br>Porsi Nilai: %{y:.1f}%<br>Total: Rp %{customdata:,.0f}<extra></extra>",
        )
    )
    fig.add_trace(
        go.Bar(
            x=df_payments["payment_method"].astype(str),
            y=df_payments["trx_share_pct"],
            name="Porsi Frekuensi (Trx %)",
            marker_color=PALETTE["medium_blue"],
            text=[format_pct(v) for v in df_payments["trx_share_pct"]],
            textposition="outside",
            cliponaxis=False,
            customdata=df_payments["trx_count"],
            hovertemplate="<b>%{x}</b><br>Porsi Frekuensi: %{y:.1f}%<br>Jumlah: %{customdata} trx<extra></extra>",
        )
    )
    fig.update_layout(
        barmode="group",
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0),
    )
    fig.update_xaxes(title_text="Metode Pembayaran")
    fig.update_yaxes(title_text="Persentase (%)", range=[0, 68])
    return apply_standard_layout(fig, title=title, height=410)


def build_payment_ticket_distribution_chart(df_filtered: pd.DataFrame) -> go.Figure:
    """D3b: Log-scale boxplot of transaction ticket size per payment method."""
    title = "Sebaran Ukuran Transaksi per Metode Pembayaran (Skala Log)"
    if df_filtered.empty:
        return _empty_figure(title, "Tidak ada data transaksi pada filter aktif.")

    fig = go.Figure()
    for method in PAYMENT_METHODS_ORDER:
        sub = df_filtered[df_filtered["payment_method"] == method]
        if sub.empty:
            continue
        hover_texts = [
            (
                f"<b>{row['description']}</b><br>"
                f"Tanggal: {row['transaction_date'].strftime('%Y-%m-%d')}<br>"
                f"Kategori: {row['category_name']}<br>"
                f"Nominal: <b>{format_idr(row['amount'])}</b>"
            )
            for _, row in sub.iterrows()
        ]
        fig.add_trace(
            go.Box(
                y=sub["amount"],
                x=sub["payment_method"],
                name=method,
                marker_color=PAYMENT_METHOD_COLORS.get(method, PALETTE["slate_neutral"]),
                boxpoints="all",
                jitter=0.35,
                pointpos=0.0,
                marker=dict(size=5, opacity=0.65),
                hovertext=hover_texts,
                hoverinfo="text",
            )
        )

    fig.update_yaxes(title_text="Nominal per Transaksi (Rp, Log)", type="log")
    fig.update_xaxes(title_text="Metode Pembayaran")
    fig.update_layout(showlegend=False)
    return apply_standard_layout(fig, title=title, height=410)


def build_category_payment_heatmap_chart(
    df_cat_payment_pct: pd.DataFrame,
    df_cat_payment_rp: pd.DataFrame,
) -> go.Figure:
    """D3c: Heatmap showing % of category spend paid via TRANSFER, TUNAI, QRIS."""
    title = "Porsi Metode Pembayaran pada Tiap Kategori (% Nilai)"
    if df_cat_payment_pct.empty:
        return _empty_figure(title, "Tidak ada data kategori x metode pembayaran.")

    z_vals = df_cat_payment_pct.values.tolist()
    x_cols = list(df_cat_payment_pct.columns)
    y_rows = list(df_cat_payment_pct.index)

    text_matrix = [[f"{val:.1f}%" for val in row] for row in z_vals]
    hover_matrix = []
    for r_idx, cat_name in enumerate(y_rows):
        row_h = []
        for c_idx, pay_name in enumerate(x_cols):
            pct_val = df_cat_payment_pct.iloc[r_idx, c_idx]
            rp_val = df_cat_payment_rp.iloc[r_idx, c_idx]
            row_h.append(
                f"<b>{cat_name}</b> • {pay_name}<br>"
                f"Porsi: <b>{pct_val:.1f}%</b><br>"
                f"Nominal: {format_idr(rp_val)}"
            )
        hover_matrix.append(row_h)

    fig = go.Figure(
        go.Heatmap(
            z=z_vals,
            x=x_cols,
            y=y_rows,
            colorscale="Blues",
            zmin=0,
            zmax=100,
            text=text_matrix,
            texttemplate="%{text}",
            hovertext=hover_matrix,
            hoverinfo="text",
            colorbar=dict(title="Porsi (%)"),
        )
    )
    fig.update_yaxes(autorange="reversed", title_text="")
    fig.update_xaxes(title_text="Metode Pembayaran")
    return apply_standard_layout(fig, title=title, height=450)
