from __future__ import annotations

import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots

from components.theme import (
    PALETTE,
    QUADRANT_COLORS,
    TREND_STATUS_COLORS,
    apply_standard_layout,
    format_idr,
    format_int,
    format_pct,
)


def _empty_figure(title: str, message: str, height: int = 360) -> go.Figure:
    """Return a clean annotated Plotly placeholder when no rows are available."""
    fig = go.Figure()
    apply_standard_layout(fig, title=title, height=height)
    fig.update_xaxes(visible=False)
    fig.update_yaxes(visible=False)
    fig.add_annotation(
        text=message,
        xref="paper",
        yref="paper",
        x=0.5,
        y=0.5,
        showarrow=False,
        font=dict(size=13, color=PALETTE["stable"]),
    )
    return fig


def build_pulse_timeline_chart(
    df_timeline: pd.DataFrame, metric: str = "qty", granularity: str = "W-TUE"
) -> go.Figure:
    """Build Executive Pulse sales history chart (actuals only, strictly no trendline)."""
    metric_label = "Kuantitas (Unit)" if metric == "qty" else "Omzet Bersih (Rp)"
    gran_label = "Mingguan (W-TUE)" if granularity != "M" else "Bulanan"
    title = f"Riwayat Penjualan Transmart — {metric_label} ({gran_label})"
    if df_timeline is None or df_timeline.empty:
        return _empty_figure(title, "Tidak ada data penjualan pada filter aktif.", height=310)

    y_col = "qty" if metric == "qty" else "revenue"
    hover_lines = [
        f"<b>{row['period_label']}</b><br>"
        f"Unit terjual: {format_int(row['qty'])}<br>"
        f"Omzet bersih: {format_idr(row['revenue'])}<br>"
        f"Est. laba kotor: {format_idr(row['est_gross_profit'])}<br>"
        f"Cabang aktif: {int(row['active_branches'])}"
        for _, row in df_timeline.iterrows()
    ]

    fig = go.Figure()
    if granularity == "M":
        fig.add_trace(
            go.Bar(
                x=df_timeline["period_label"],
                y=df_timeline[y_col],
                marker_color=PALETTE["primary_blue"],
                hovertext=hover_lines,
                hoverinfo="text",
                name=metric_label,
            )
        )
    else:
        fig.add_trace(
            go.Scatter(
                x=df_timeline["period_label"],
                y=df_timeline[y_col],
                mode="lines+markers",
                line=dict(color=PALETTE["primary_blue"], width=2.5),
                marker=dict(size=5, color=PALETTE["primary_blue"]),
                fill="tozeroy",
                fillcolor="rgba(29, 78, 216, 0.12)",
                hovertext=hover_lines,
                hoverinfo="text",
                name=metric_label,
            )
        )

    if metric == "revenue" and granularity == "M" and "2026-03" in set(df_timeline["period_label"]):
        mar_val = float(df_timeline.loc[df_timeline["period_label"] == "2026-03", y_col].iloc[0])
        fig.add_annotation(
            x="2026-03",
            y=mar_val,
            text="Puncak Musiman (Lebaran)",
            showarrow=True,
            arrowhead=2,
            ay=-28,
            font=dict(size=11, color=PALETTE["seasonal"]),
        )

    apply_standard_layout(fig, title=title, height=320)
    fig.update_layout(showlegend=False)
    fig.update_yaxes(title_text=metric_label)
    fig.update_xaxes(title_text="Periode", tickangle=-30 if len(df_timeline) > 10 else 0)
    return fig


def build_pareto_chart(
    df_pareto: pd.DataFrame,
    top_n: int | None = 15,
    threshold_pct: float = 80.0,
    threshold_row: dict | None = None,
) -> go.Figure:
    """Build A1 dual-axis Pareto chart highlighting Top 10 and cumulative threshold."""
    title = f"Pareto Kuantitas Penjualan Transmart (Batas Kumulatif {int(round(threshold_pct))}%)"
    if df_pareto is None or df_pareto.empty:
        return _empty_figure(title, "Tidak ada data produk untuk analisis Pareto.", height=430)

    df_plot = df_pareto.head(top_n).copy() if top_n is not None else df_pareto.copy()
    x_labels = [f"{r['product_id']} · {r['product_name']}" for _, r in df_plot.iterrows()]

    bar_colors = []
    for _, row in df_plot.iterrows():
        if bool(row["in_top_10"]):
            bar_colors.append(PALETTE["primary_blue"])
        elif bool(row["within_threshold"]):
            bar_colors.append(PALETTE["medium_blue"])
        else:
            bar_colors.append(PALETTE["slate_neutral"])

    hover_bar = [
        f"<b>#{int(r['rank'])} {r['product_id']} - {r['product_name']}</b><br>"
        f"Kategori: {r['category_name']}<br>"
        f"Kuantitas: {format_int(r['total_qty'])} unit ({format_pct(r['qty_share_pct'])})<br>"
        f"Kumulatif: {format_pct(r['cumulative_pct'])}"
        for _, r in df_plot.iterrows()
    ]

    fig = make_subplots(specs=[[{"secondary_y": True}]])
    fig.add_trace(
        go.Bar(
            x=x_labels,
            y=df_plot["total_qty"],
            marker_color=bar_colors,
            hovertext=hover_bar,
            hoverinfo="text",
            name="Total Kuantitas (Unit)",
        ),
        secondary_y=False,
    )
    fig.add_trace(
        go.Scatter(
            x=x_labels,
            y=df_plot["cumulative_pct"],
            mode="lines+markers",
            line=dict(color=PALETTE["text_dark"], width=2.2),
            marker=dict(size=6, color=PALETTE["text_dark"]),
            name="% Kumulatif",
            hovertemplate="Kumulatif: %{y:.2f}%<extra></extra>",
        ),
        secondary_y=True,
    )

    fig.add_hline(
        y=float(threshold_pct),
        line_dash="dash",
        line_color=PALETTE["stable"],
        secondary_y=True,
        annotation_text=f"Batas {int(round(threshold_pct))}%",
        annotation_position="top left",
    )

    if threshold_row is not None:
        thr_label = f"{threshold_row['product_id']} · {threshold_row['product_name']}"
        if thr_label in x_labels:
            fig.add_annotation(
                x=thr_label,
                y=float(threshold_row["cumulative_pct"]),
                yref="y2",
                text=(
                    f"Tembus {int(round(threshold_pct))}%: #{int(threshold_row['rank'])} "
                    f"{threshold_row['product_id']} ({format_pct(threshold_row['cumulative_pct'])})"
                ),
                showarrow=True,
                arrowhead=2,
                ay=-36,
                bgcolor="rgba(255,255,255,0.92)",
                bordercolor=PALETTE["medium_blue"],
                font=dict(size=11, color=PALETTE["text_dark"]),
            )

    apply_standard_layout(fig, title=title, height=450)
    fig.update_layout(
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1.0),
        margin=dict(l=20, r=30, t=72, b=110),
    )
    fig.update_xaxes(tickangle=-35)
    fig.update_yaxes(title_text="Kuantitas Terjual (Unit)", secondary_y=False)
    fig.update_yaxes(title_text="Kumulatif (%)", range=[0, 108], secondary_y=True)
    return fig


def build_category_share_chart(df_categories: pd.DataFrame) -> go.Figure:
    """Build horizontal bar chart of category quantity contribution."""
    title = "Kontribusi Kuantitas per Kategori Produk"
    if df_categories is None or df_categories.empty:
        return _empty_figure(title, "Tidak ada data kategori pada filter aktif.", height=340)

    ordered = df_categories.sort_values("total_qty", ascending=True)
    hover = [
        f"<b>{r['category_name']}</b><br>"
        f"Kuantitas: {format_int(r['total_qty'])} unit ({format_pct(r['qty_share_pct'])})<br>"
        f"Omzet bersih: {format_idr(r['total_revenue'])}<br>"
        f"SKU aktif: {int(r['sku_count'])}"
        for _, r in ordered.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=ordered["total_qty"],
            y=ordered["category_name"],
            orientation="h",
            marker_color=PALETTE["primary_blue"],
            text=[f"{format_int(r['total_qty'])} ({format_pct(r['qty_share_pct'])})" for _, r in ordered.iterrows()],
            textposition="outside",
            hovertext=hover,
            hoverinfo="text",
        )
    )
    apply_standard_layout(fig, title=title, height=360)
    fig.update_xaxes(title_text="Total Kuantitas (Unit)")
    fig.update_layout(margin=dict(l=20, r=90, t=54, b=36))
    return fig


def build_product_weekly_chart(df_weekly: pd.DataFrame, product_label: str) -> go.Figure:
    """Build weekly W-TUE sales bar chart for one selected product."""
    title = f"Konsistensi Mingguan (W-TUE) — {product_label}"
    if df_weekly is None or df_weekly.empty:
        return _empty_figure(title, "Produk terpilih belum memiliki transaksi mingguan.", height=330)

    hover = [
        f"<b>{r['period_label']}</b><br>Qty: {format_int(r['qty'])} unit<br>Omzet: {format_idr(r['revenue'])}"
        for _, r in df_weekly.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=df_weekly["period_label"],
            y=df_weekly["qty"],
            marker_color=PALETTE["volume_driver"],
            hovertext=hover,
            hoverinfo="text",
        )
    )
    apply_standard_layout(fig, title=title, height=340)
    fig.update_xaxes(tickangle=-30)
    fig.update_yaxes(title_text="Unit Terjual")
    return fig


def build_product_branch_chart(df_by_branch: pd.DataFrame, product_label: str) -> go.Figure:
    """Build branch distribution horizontal bar chart for one selected product."""
    title = f"Sebaran Cabang Penyerap — {product_label}"
    if df_by_branch is None or df_by_branch.empty:
        return _empty_figure(title, "Produk terpilih belum terjual di cabang manapun.", height=330)

    ordered = df_by_branch.sort_values("qty", ascending=True)
    hover = [
        f"<b>{r['consignment_branch_name']} ({r['city']})</b><br>"
        f"Qty: {format_int(r['qty'])} unit ({format_pct(r['share_pct'])})<br>"
        f"Omzet: {format_idr(r['revenue'])}"
        for _, r in ordered.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=ordered["qty"],
            y=ordered["consignment_branch_name"],
            orientation="h",
            marker_color=PALETTE["medium_blue"],
            text=[f"{format_int(r['qty'])} ({format_pct(r['share_pct'])})" for _, r in ordered.iterrows()],
            textposition="outside",
            hovertext=hover,
            hoverinfo="text",
        )
    )
    apply_standard_layout(fig, title=title, height=340)
    fig.update_xaxes(title_text="Unit Terjual")
    fig.update_layout(margin=dict(l=20, r=90, t=54, b=36))
    return fig


def build_diverging_trend_chart(df_compared: pd.DataFrame, threshold_pct: float = 25.0) -> go.Figure:
    """Build A2 diverging horizontal bar chart of percentage change with absolute volume hover."""
    title = f"Perubahan Rata-Rata Kuantitas/Pekan (Ambang ±{int(round(threshold_pct))}%)"
    if df_compared is None or df_compared.empty:
        return _empty_figure(title, "Tidak ada produk dengan basis pembanding > 0 pada jendela ini.", height=420)

    ordered = df_compared.sort_values("pct_change", ascending=True).reset_index(drop=True)
    y_labels = [f"{r['product_id']} · {r['product_name']}" for _, r in ordered.iterrows()]
    colors = [TREND_STATUS_COLORS.get(str(r["trend_status"]), PALETTE["stable"]) for _, r in ordered.iterrows()]

    hover = [
        f"<b>{r['product_id']} - {r['product_name']}</b><br>"
        f"Status: {r['trend_status']} ({r['action_label']})<br>"
        f"Perubahan: {format_pct(r['pct_change'], signed=True)}<br>"
        f"Qty Sebelum -> Akhir: {int(r['qty_prev_4w'])} -> {int(r['qty_last_4w'])} unit<br>"
        f"Avg/Pkn: {r['avg_weekly_prev']:.2f} -> {r['avg_weekly_last']:.2f}"
        for _, r in ordered.iterrows()
    ]

    fig = go.Figure(
        go.Bar(
            x=ordered["pct_change"],
            y=y_labels,
            orientation="h",
            marker_color=colors,
            text=[format_pct(r["pct_change"], signed=True) for _, r in ordered.iterrows()],
            textposition="outside",
            hovertext=hover,
            hoverinfo="text",
        )
    )
    fig.add_vline(x=0, line_color=PALETTE["text_dark"], line_width=1)
    fig.add_vline(x=float(threshold_pct), line_dash="dash", line_color=PALETTE["positive"])
    fig.add_vline(x=-float(threshold_pct), line_dash="dash", line_color=PALETTE["warning"])

    chart_height = max(380, min(720, 140 + len(ordered) * 24))
    apply_standard_layout(fig, title=title, height=chart_height)
    fig.update_xaxes(title_text="Perubahan Rata-Rata Mingguan (%)")
    fig.update_layout(margin=dict(l=20, r=70, t=56, b=36))
    return fig


def build_dumbbell_volume_chart(df_compared: pd.DataFrame, num_weeks: int = 4) -> go.Figure:
    """Build dumbbell chart comparing absolute weekly average volume (prev vs last window)."""
    title = f"Konteks Volume Nyata: Avg Unit/Pekan ({num_weeks} Pkn Sebelum vs Terakhir)"
    if df_compared is None or df_compared.empty:
        return _empty_figure(title, "Tidak ada data pembanding volume mingguan.", height=420)

    ordered = df_compared.sort_values("avg_weekly_last", ascending=True).reset_index(drop=True)
    y_labels = [f"{r['product_id']} · {r['product_name']}" for _, r in ordered.iterrows()]

    fig = go.Figure()
    for idx, row in ordered.iterrows():
        label = y_labels[idx]
        fig.add_trace(
            go.Scatter(
                x=[row["avg_weekly_prev"], row["avg_weekly_last"]],
                y=[label, label],
                mode="lines",
                line=dict(color=PALETTE["slate_neutral"], width=2),
                showlegend=False,
                hoverinfo="skip",
            )
        )

    fig.add_trace(
        go.Scatter(
            x=ordered["avg_weekly_prev"],
            y=y_labels,
            mode="markers",
            name=f"{num_weeks} Pkn Sebelumnya",
            marker=dict(size=9, color=PALETTE["stable"]),
            hovertemplate="<b>%{y}</b><br>Avg Sebelum: %{x:.2f} unit/pkn<extra></extra>",
        )
    )
    last_colors = [TREND_STATUS_COLORS.get(str(r["trend_status"]), PALETTE["primary_blue"]) for _, r in ordered.iterrows()]
    fig.add_trace(
        go.Scatter(
            x=ordered["avg_weekly_last"],
            y=y_labels,
            mode="markers",
            name=f"{num_weeks} Pkn Terakhir",
            marker=dict(size=10, color=last_colors),
            hovertemplate="<b>%{y}</b><br>Avg Terakhir: %{x:.2f} unit/pkn<extra></extra>",
        )
    )

    chart_height = max(380, min(720, 140 + len(ordered) * 24))
    apply_standard_layout(fig, title=title, height=chart_height)
    fig.update_layout(legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1.0))
    fig.update_xaxes(title_text="Rata-Rata Unit Terjual per Pekan")
    return fig


def build_quadrant_scatter_chart(
    df_profit: pd.DataFrame,
    median_qty: float,
    median_unit_margin: float,
    use_log_scale: bool = True,
) -> tuple[go.Figure, bool]:
    """Build C2 feasibility quadrant scatter plot with automatic safe fallback to linear scale."""
    title = "Peta Kuadran Kelayakan Produk (Total Kuantitas vs Est. Margin/Unit)"
    if df_profit is None or df_profit.empty:
        return _empty_figure(title, "Tidak ada data produk untuk peta kuadran.", height=460), False

    can_use_log = bool(
        (df_profit["total_qty"] > 0).all() and (df_profit["est_unit_gross_profit"] > 0).all()
    )
    fell_back_to_linear = bool(use_log_scale and not can_use_log)
    axis_type = "log" if (use_log_scale and can_use_log) else "linear"

    fig = go.Figure()
    for quadrant_name, color in QUADRANT_COLORS.items():
        subset = df_profit[df_profit["quadrant"] == quadrant_name]
        if subset.empty:
            continue
        hover = [
            f"<b>{r['product_id']} - {r['product_name']}</b><br>"
            f"Kategori: {r['category_name']}<br>"
            f"Kuadran: {r['quadrant']}<br>"
            f"Total Qty: {format_int(r['total_qty'])} unit<br>"
            f"Est. Margin/Unit: {format_idr(r['est_unit_gross_profit'])} ({format_pct(r['margin_pct'])})<br>"
            f"Est. Laba Kotor Total: {format_idr(r['est_total_gross_profit'])}"
            for _, r in subset.iterrows()
        ]
        fig.add_trace(
            go.Scatter(
                x=subset["total_qty"],
                y=subset["est_unit_gross_profit"],
                mode="markers",
                name=quadrant_name.split(" (")[0],
                marker=dict(size=10, color=color, line=dict(width=1, color="white")),
                hovertext=hover,
                hoverinfo="text",
            )
        )

    if median_qty > 0 or axis_type == "linear":
        fig.add_vline(
            x=median_qty,
            line_dash="dash",
            line_color=PALETTE["stable"],
            annotation_text=f"Median Qty: {int(round(median_qty))}",
            annotation_position="top right",
        )
    if median_unit_margin > 0 or axis_type == "linear":
        fig.add_hline(
            y=median_unit_margin,
            line_dash="dash",
            line_color=PALETTE["stable"],
            annotation_text=f"Median Margin: {format_idr(median_unit_margin)}",
            annotation_position="bottom right",
        )

    apply_standard_layout(fig, title=title, height=470)
    fig.update_xaxes(type=axis_type, title_text=f"Total Kuantitas Terjual ({'Skala Log' if axis_type == 'log' else 'Skala Linear'})")
    fig.update_yaxes(type=axis_type, title_text=f"Estimasi Margin/Unit (Rp - {'Skala Log' if axis_type == 'log' else 'Skala Linear'})")
    fig.update_layout(legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0))
    return fig, fell_back_to_linear


def build_top_bottom_profit_chart(
    df_profit: pd.DataFrame, sort_col: str = "est_total_gross_profit"
) -> go.Figure:
    """Build 2-panel horizontal bar comparing Top 10 and Bottom 10 products."""
    metric_titles = {
        "est_total_gross_profit": "Est. Laba Kotor Total (Rp)",
        "est_unit_gross_profit": "Est. Margin per Unit (Rp)",
        "margin_pct": "Persentase Margin (%)",
    }
    col = sort_col if sort_col in metric_titles else "est_total_gross_profit"
    title = f"Top 10 vs Bottom 10 Produk — {metric_titles[col]}"
    if df_profit is None or df_profit.empty:
        return _empty_figure(title, "Tidak ada data profitabilitas untuk ditampilkan.", height=400)

    ordered = df_profit.sort_values(by=[col, "product_id"], ascending=[False, True]).reset_index(drop=True)
    top10 = ordered.head(10).sort_values(by=col, ascending=True)
    bottom10 = ordered.tail(10).sort_values(by=col, ascending=True)

    def _fmt(val: float) -> str:
        return format_pct(val) if col == "margin_pct" else format_idr(val)

    fig = make_subplots(
        rows=1,
        cols=2,
        subplot_titles=("Top 10 Tertinggi", "Bottom 10 Terendah"),
        horizontal_spacing=0.22,
    )
    fig.add_trace(
        go.Bar(
            x=top10[col],
            y=[f"{r['product_id']} · {r['product_name']}" for _, r in top10.iterrows()],
            orientation="h",
            marker_color=PALETTE["primary_blue"],
            text=[_fmt(float(r[col])) for _, r in top10.iterrows()],
            textposition="outside",
            showlegend=False,
        ),
        row=1,
        col=1,
    )
    fig.add_trace(
        go.Bar(
            x=bottom10[col],
            y=[f"{r['product_id']} · {r['product_name']}" for _, r in bottom10.iterrows()],
            orientation="h",
            marker_color=PALETTE["slate_neutral"],
            text=[_fmt(float(r[col])) for _, r in bottom10.iterrows()],
            textposition="outside",
            showlegend=False,
        ),
        row=1,
        col=2,
    )
    apply_standard_layout(fig, title=title, height=430)
    fig.update_layout(margin=dict(l=20, r=60, t=72, b=36))
    return fig


def build_quadrant_summary_chart(df_quadrant_summary: pd.DataFrame) -> go.Figure:
    """Build horizontal bar summarizing total estimated gross profit across the 4 quadrants."""
    title = "Total Estimasi Laba Kotor per Kuadran Kelayakan"
    if df_quadrant_summary is None or df_quadrant_summary.empty or int(df_quadrant_summary["product_count"].sum()) == 0:
        return _empty_figure(title, "Tidak ada ringkasan kuadran untuk ditampilkan.", height=300)

    ordered = df_quadrant_summary.iloc[::-1].copy()
    short_labels = [str(q).split(" (")[0] for q in ordered["quadrant"]]
    colors = [QUADRANT_COLORS.get(str(q), PALETTE["slate_neutral"]) for q in ordered["quadrant"]]
    hover = [
        f"<b>{r['quadrant']}</b><br>"
        f"Jumlah SKU: {int(r['product_count'])}<br>"
        f"Total Qty: {format_int(r['total_qty'])} unit<br>"
        f"Est. Laba Kotor: {format_idr(r['total_est_profit'])}"
        for _, r in ordered.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=ordered["total_est_profit"],
            y=short_labels,
            orientation="h",
            marker_color=colors,
            text=[f"{format_idr(r['total_est_profit'])} ({int(r['product_count'])} SKU)" for _, r in ordered.iterrows()],
            textposition="outside",
            hovertext=hover,
            hoverinfo="text",
        )
    )
    apply_standard_layout(fig, title=title, height=300)
    fig.update_xaxes(title_text="Total Estimasi Laba Kotor (Rp)")
    fig.update_layout(margin=dict(l=20, r=110, t=54, b=36))
    return fig


def build_branch_performance_chart(
    df_branches: pd.DataFrame, min_active_weeks: int = 10
) -> go.Figure:
    """Build A3 2-panel horizontal bar chart of branch unit & revenue per active week."""
    title = "Performa Cabang Transmart per Pekan Aktif (W-TUE)"
    if df_branches is None or df_branches.empty:
        return _empty_figure(title, "Tidak ada cabang aktif pada filter yang dipilih.", height=380)

    ordered = df_branches.sort_values(
        by=["avg_qty_per_active_week", "avg_revenue_per_active_week"], ascending=[True, True]
    ).reset_index(drop=True)
    y_labels = [f"{r['consignment_branch_name']} ({int(r['active_weeks'])} pkn)" for _, r in ordered.iterrows()]
    colors = [
        PALETTE["primary_blue"] if int(r["active_weeks"]) >= int(min_active_weeks) else PALETTE["slate_neutral"]
        for _, r in ordered.iterrows()
    ]

    hover = [
        f"<b>#{int(r['branch_rank'])} {r['consignment_branch_name']} ({r['city']})</b><br>"
        f"Status sampel: {r['sample_status']}<br>"
        f"Avg Unit/Pkn Aktif: {r['avg_qty_per_active_week']:.2f}<br>"
        f"Avg Omzet/Pkn Aktif: {format_idr(r['avg_revenue_per_active_week'])}<br>"
        f"Total Qty: {format_int(r['total_qty'])} unit | Total Omzet: {format_idr(r['total_revenue'])}"
        for _, r in ordered.iterrows()
    ]

    fig = make_subplots(
        rows=1,
        cols=2,
        shared_yaxes=True,
        subplot_titles=("Rata-Rata Unit / Pekan Aktif", "Rata-Rata Omzet / Pekan Aktif (Rp)"),
        horizontal_spacing=0.08,
    )
    fig.add_trace(
        go.Bar(
            x=ordered["avg_qty_per_active_week"],
            y=y_labels,
            orientation="h",
            marker_color=colors,
            text=[f"{v:.1f}".replace(".", ",") for v in ordered["avg_qty_per_active_week"]],
            textposition="outside",
            hovertext=hover,
            hoverinfo="text",
            showlegend=False,
        ),
        row=1,
        col=1,
    )
    fig.add_trace(
        go.Bar(
            x=ordered["avg_revenue_per_active_week"],
            y=y_labels,
            orientation="h",
            marker_color=colors,
            text=[format_idr(v) for v in ordered["avg_revenue_per_active_week"]],
            textposition="outside",
            hovertext=hover,
            hoverinfo="text",
            showlegend=False,
        ),
        row=1,
        col=2,
    )
    apply_standard_layout(fig, title=title, height=max(360, 120 + len(ordered) * 34))
    fig.update_layout(margin=dict(l=20, r=90, t=72, b=36))
    return fig


def build_branch_product_heatmap(
    df_heatmap_matrix: pd.DataFrame, df_heatmap_qty_matrix: pd.DataFrame
) -> go.Figure:
    """Build monochrome blue heatmap of key product share (%) across branches."""
    title = "Peta Bauran Produk Unggulan Antar Cabang (% Kontribusi Kuantitas)"
    if df_heatmap_matrix is None or df_heatmap_matrix.empty:
        return _empty_figure(title, "Butuh minimal 2 cabang dan produk unggulan untuk heatmap.", height=400)

    qty_values = (
        df_heatmap_qty_matrix.values
        if df_heatmap_qty_matrix is not None and not df_heatmap_qty_matrix.empty
        else df_heatmap_matrix.values
    )

    fig = go.Figure(
        data=go.Heatmap(
            z=df_heatmap_matrix.values,
            x=list(df_heatmap_matrix.columns),
            y=list(df_heatmap_matrix.index),
            customdata=qty_values,
            colorscale="Blues",
            texttemplate="%{z:.1f}%",
            hovertemplate=(
                "<b>%{y}</b><br>Produk: %{x}<br>"
                "Kontribusi Cabang: %{z:.1f}%<br>"
                "Kuantitas: %{customdata} unit<extra></extra>"
            ),
            colorbar=dict(title="% Qty Cabang"),
        )
    )
    apply_standard_layout(fig, title=title, height=max(380, 140 + len(df_heatmap_matrix) * 34))
    fig.update_yaxes(autorange="reversed")
    fig.update_xaxes(tickangle=-30)
    fig.update_layout(margin=dict(l=20, r=20, t=56, b=110))
    return fig


def build_branch_top_products_chart(df_top_products: pd.DataFrame, branch_name: str) -> go.Figure:
    """Build horizontal bar chart of Top-N products for a single selected branch."""
    title = f"Top Produk Terlaris — {branch_name}"
    if df_top_products is None or df_top_products.empty:
        return _empty_figure(title, "Cabang terpilih belum memiliki transaksi.", height=330)

    ordered = df_top_products.sort_values("qty", ascending=True)
    y_labels = [f"{r['product_id']} · {r['product_name']}" for _, r in ordered.iterrows()]
    hover = [
        f"<b>{r['product_id']} - {r['product_name']}</b><br>"
        f"Kategori: {r['category_name']}<br>"
        f"Kuantitas: {format_int(r['qty'])} unit ({format_pct(r['share_pct'])})<br>"
        f"Omzet: {format_idr(r['revenue'])}"
        for _, r in ordered.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=ordered["qty"],
            y=y_labels,
            orientation="h",
            marker_color=PALETTE["primary_blue"],
            text=[f"{format_int(r['qty'])} ({format_pct(r['share_pct'])})" for _, r in ordered.iterrows()],
            textposition="outside",
            hovertext=hover,
            hoverinfo="text",
        )
    )
    apply_standard_layout(fig, title=title, height=340)
    fig.update_xaxes(title_text="Unit Terjual")
    fig.update_layout(margin=dict(l=20, r=90, t=54, b=36))
    return fig


def build_branch_weekly_chart(df_weekly: pd.DataFrame, branch_name: str) -> go.Figure:
    """Build weekly W-TUE activity bar chart for a single selected branch."""
    title = f"Aktivitas Mingguan (W-TUE) — {branch_name}"
    if df_weekly is None or df_weekly.empty:
        return _empty_figure(title, "Tidak ada riwayat mingguan untuk cabang ini.", height=330)

    hover = [
        f"<b>{r['period_label']}</b><br>Qty: {format_int(r['qty'])} unit<br>Omzet: {format_idr(r['revenue'])}"
        for _, r in df_weekly.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            x=df_weekly["period_label"],
            y=df_weekly["qty"],
            marker_color=PALETTE["medium_blue"],
            hovertext=hover,
            hoverinfo="text",
        )
    )
    apply_standard_layout(fig, title=title, height=340)
    fig.update_xaxes(tickangle=-30)
    fig.update_yaxes(title_text="Unit Terjual")
    return fig
