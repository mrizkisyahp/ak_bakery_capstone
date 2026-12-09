from __future__ import annotations

import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots

from components.theme import (
    CATEGORY_COLORS,
    CHANNEL_COLORS,
    EVENT_RELIABILITY_COLORS,
    LIGHT_INK,
    PALETTE,
    apply_standard_layout,
    format_idr,
    format_int,
    format_pct,
)

_EVENT_SERIES_PALETTE: tuple[str, ...] = (
    "#1D4ED8",
    "#D97706",
    "#059669",
    "#7C3AED",
    "#0284C7",
    "#DC2626",
    "#0891B2",
    "#64748B",
)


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


def build_event_ranking_chart(
    df_events: pd.DataFrame,
    metric: str = "omzet_day",
    day_basis: str = "transaction",
) -> go.Figure:
    """Horizontal bar ranking events by omzet/day, qty/day, or total omzet colored by sample reliability."""
    basis_text = "Hari Terjadwal" if day_basis == "scheduled" else "Hari Transaksi"
    if metric == "qty_day":
        title = f"Peringkat Event: Rata-Rata Unit per {basis_text}"
        x_title = f"Unit / {basis_text}"
    elif metric == "omzet":
        title = "Peringkat Event: Total Omzet Aktual (Rp)"
        x_title = "Total Omzet (Rp)"
    else:
        metric = "omzet_day"
        title = f"Peringkat Event: Rata-Rata Omzet per {basis_text} (Rp)"
        x_title = f"Omzet / {basis_text} (Rp)"

    if df_events.empty:
        return _empty_figure(title, "Tidak ada data event pada filter aktif.")

    plot_df = df_events.sort_values(by=[metric, "omzet"], ascending=[True, True]).reset_index(drop=True)
    fig = go.Figure()

    for reliability, color in EVENT_RELIABILITY_COLORS.items():
        subset = plot_df[plot_df["reliability"] == reliability]
        if subset.empty:
            continue

        if metric == "qty_day":
            labels = [
                f"{row['qty_day']:.1f} unit/hr ({int(row['active_days_divisor'])} hr)".replace(".", ",")
                for _, row in subset.iterrows()
            ]
        elif metric == "omzet":
            labels = [
                f"{format_idr(row['omzet'])} ({int(row['qty'])} unit)"
                for _, row in subset.iterrows()
            ]
        else:
            labels = [
                f"{format_idr(row['omzet_day'])} ({int(row['active_days_divisor'])} hr)"
                for _, row in subset.iterrows()
            ]

        hover_texts = [
            (
                f"<b>{row['event_name']}</b> ({row['location']})<br>"
                f"Status Sampel: {row['reliability']}<br>"
                f"Omzet / {basis_text}: <b>{format_idr(row['omzet_day'])}</b><br>"
                f"Unit / {basis_text}: {row['qty_day']:.1f} unit<br>"
                f"Total Omzet: {format_idr(row['omzet'])}<br>"
                f"Total Unit: {format_int(row['qty'])} unit • {format_int(row['n_trx'])} transaksi<br>"
                f"Hari Transaksi: {int(row['trx_days'])} hr (Terjadwal: {int(row['sched_days'])} hr • "
                f"{int(row['n_periods'])} periode)<br>"
                f"Rata-rata/Transaksi: {format_idr(row['avg_trx_value'])}"
            )
            for _, row in subset.iterrows()
        ]

        fig.add_trace(
            go.Bar(
                y=subset["event_name"],
                x=subset[metric],
                orientation="h",
                name=reliability,
                marker_color=color,
                text=labels,
                textposition="outside",
                cliponaxis=False,
                hovertext=hover_texts,
                hoverinfo="text",
            )
        )

    max_val = float(plot_df[metric].max()) if not plot_df.empty else 0.0
    fig.update_layout(
        barmode="overlay",
        xaxis_title=x_title,
        yaxis_title="",
        yaxis=dict(categoryorder="array", categoryarray=plot_df["event_name"].tolist()),
        legend=dict(
            orientation="h",
            yanchor="top",
            y=-0.18,
            xanchor="center",
            x=0.5,
        ),
    )
    if max_val > 0:
        fig.update_xaxes(range=[0, max_val * 1.28])
    height = max(410, 44 * len(plot_df) + 145)
    fig = apply_standard_layout(fig, title=title, height=height)
    fig.update_layout(margin=dict(l=24, r=24, t=56, b=88))
    return fig


def build_event_daily_timeline_chart(df_daily: pd.DataFrame) -> go.Figure:
    """Chronological daily event revenue bar chart showing day-to-day consistency."""
    title = "Konsistensi Omzet Harian Event (Per Hari Bertransaksi)"
    if df_daily.empty:
        return _empty_figure(title, "Tidak ada data harian event pada filter aktif.")

    fig = go.Figure()
    events = df_daily["event_name"].unique().tolist()
    color_map = {
        ev: _EVENT_SERIES_PALETTE[idx % len(_EVENT_SERIES_PALETTE)] for idx, ev in enumerate(events)
    }

    for ev in events:
        sub = df_daily[df_daily["event_name"] == ev]
        hover_texts = [
            (
                f"<b>{row['event_name']}</b> — {row['transaction_date'].strftime('%d %b %Y')}<br>"
                f"Lokasi: {row['location']}<br>"
                f"Omzet Harian: <b>{format_idr(row['omzet'])}</b><br>"
                f"Kuantitas: {format_int(row['qty'])} unit<br>"
                f"Transaksi: {format_int(row['n_trx'])} transaksi"
            )
            for _, row in sub.iterrows()
        ]
        fig.add_trace(
            go.Bar(
                x=sub["date_label"],
                y=sub["omzet"],
                name=ev,
                marker_color=color_map[ev],
                hovertext=hover_texts,
                hoverinfo="text",
            )
        )

    fig.update_layout(
        barmode="stack",
        xaxis_title="",
        yaxis_title="Omzet Harian (Rp)",
        xaxis=dict(
            categoryorder="array",
            categoryarray=df_daily["date_label"].tolist(),
            tickangle=-40,
        ),
        showlegend=False,
    )
    fig = apply_standard_layout(fig, title=title, height=450)
    fig.update_layout(margin=dict(l=24, r=20, t=56, b=115))
    return fig


def build_event_efficiency_scatter_chart(
    df_events: pd.DataFrame,
    day_basis: str = "transaction",
) -> go.Figure:
    """Bubble scatter comparing active days vs omzet/day with bubble size scaled by total qty."""
    basis_text = "Hari Terjadwal" if day_basis == "scheduled" else "Hari Transaksi"
    title = f"Peta Efisiensi Event ({basis_text} vs Omzet/Hari)"
    if df_events.empty:
        return _empty_figure(title, "Tidak ada data event untuk peta efisiensi.")

    max_qty = max(float(df_events["qty"].max()), 1.0)
    max_y = max(float(df_events["omzet_day"].max()), 1.0)
    fig = go.Figure()

    # Compute non-overlapping text positions per x-column (e.g. BRILIAN/WALKOT/SMESCO at x=3)
    label_pos_map: dict[str, tuple[str, str]] = {}
    for _, grp in df_events.groupby("active_days_divisor"):
        grp_sorted = grp.sort_values("omzet_day", ascending=False).reset_index(drop=True)
        n_pts = len(grp_sorted)
        if n_pts == 1:
            ev_name = str(grp_sorted.iloc[0]["event_name"])
            label_pos_map[ev_name] = ("top center", ev_name)
            continue

        # Identify tightly packed vertical neighbors (within 22% of max_y)
        positions_cycle = ["top center", "middle right", "bottom center", "middle left"]
        for idx, row in grp_sorted.iterrows():
            ev_name = str(row["event_name"])
            prev_close = (
                idx > 0
                and abs(float(grp_sorted.iloc[idx - 1]["omzet_day"]) - float(row["omzet_day"]))
                < max_y * 0.22
            )
            next_close = (
                idx < n_pts - 1
                and abs(float(row["omzet_day"]) - float(grp_sorted.iloc[idx + 1]["omzet_day"]))
                < max_y * 0.22
            )
            if not prev_close and not next_close:
                label_pos_map[ev_name] = ("top center", ev_name)
            elif not prev_close and next_close:
                label_pos_map[ev_name] = ("top center", ev_name)
            elif prev_close and next_close:
                label_pos_map[ev_name] = ("middle right", f"  {ev_name}")
            else:
                if idx == n_pts - 1 and n_pts >= 3:
                    label_pos_map[ev_name] = ("bottom center", ev_name)
                elif idx % 2 == 1:
                    label_pos_map[ev_name] = ("middle left", f"{ev_name}  ")
                else:
                    pos = positions_cycle[idx % len(positions_cycle)]
                    label_pos_map[ev_name] = (pos, ev_name)

    for reliability, color in EVENT_RELIABILITY_COLORS.items():
        subset = df_events[df_events["reliability"] == reliability]
        if subset.empty:
            continue
        sizes = [max(16.0, (float(q) / max_qty) * 40.0) for q in subset["qty"]]
        text_positions = [label_pos_map.get(str(n), ("top center", str(n)))[0] for n in subset["event_name"]]
        display_labels = [label_pos_map.get(str(n), ("top center", str(n)))[1] for n in subset["event_name"]]
        hover_texts = [
            (
                f"<b>{row['event_name']}</b><br>"
                f"Status: {row['reliability']}<br>"
                f"{basis_text}: {int(row['active_days_divisor'])} hari<br>"
                f"Omzet/Hari: <b>{format_idr(row['omzet_day'])}</b><br>"
                f"Total Omzet: {format_idr(row['omzet'])}<br>"
                f"Total Qty: {format_int(row['qty'])} unit ({format_int(row['n_trx'])} trx)"
            )
            for _, row in subset.iterrows()
        ]
        fig.add_trace(
            go.Scatter(
                x=subset["active_days_divisor"],
                y=subset["omzet_day"],
                mode="markers+text",
                name=reliability,
                text=display_labels,
                textposition=text_positions,
                textfont=dict(size=11, color=LIGHT_INK),
                marker=dict(
                    size=sizes,
                    color=color,
                    opacity=0.88,
                    line=dict(width=1.2, color="#FFFFFF"),
                ),
                hovertext=hover_texts,
                hoverinfo="text",
            )
        )

    max_x = float(df_events["active_days_divisor"].max())
    fig.update_layout(
        xaxis_title=f"Jumlah {basis_text}",
        yaxis_title=f"Rata-Rata Omzet / {basis_text} (Rp)",
        xaxis=dict(dtick=1, range=[0.4, max(max_x + 0.85, 3.85)]),
        yaxis=dict(range=[0, max_y * 1.24 if max_y > 0 else 1]),
        legend=dict(
            orientation="h",
            yanchor="top",
            y=-0.20,
            xanchor="center",
            x=0.5,
        ),
    )
    fig = apply_standard_layout(fig, title=title, height=450)
    fig.update_layout(margin=dict(l=24, r=24, t=56, b=115))
    return fig


def build_event_top_products_drilldown_chart(
    df_event_products: pd.DataFrame,
    event_name: str,
    top_n: int = 3,
) -> go.Figure:
    """Horizontal bar of Top-N products for a single selected event colored by product category."""
    title = f"Top {top_n} Produk Terlaris — {event_name}"
    if df_event_products.empty:
        return _empty_figure(title, f"Tidak ada data produk untuk event {event_name}.")

    plot_df = df_event_products.head(top_n).sort_values(
        by=["qty", "omzet"], ascending=[True, True]
    ).reset_index(drop=True)

    colors = [CATEGORY_COLORS.get(str(cat), PALETTE["stable"]) for cat in plot_df["category_name"]]
    labels = [
        f"{format_int(row['qty'])} unit ({format_idr(row['omzet'])})"
        for _, row in plot_df.iterrows()
    ]
    hover_texts = [
        (
            f"<b>#{int(row['rank'])} {row['product_name']}</b><br>"
            f"Kategori: {row['category_name']}<br>"
            f"Kuantitas: <b>{format_int(row['qty'])} unit</b> ({format_pct(row['event_qty_share_pct'])} dari event)<br>"
            f"Omzet Aktual: <b>{format_idr(row['omzet'])}</b>"
        )
        for _, row in plot_df.iterrows()
    ]

    fig = go.Figure(
        go.Bar(
            y=plot_df["product_name"],
            x=plot_df["qty"],
            orientation="h",
            marker_color=colors,
            text=labels,
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_texts,
            hoverinfo="text",
            showlegend=False,
        )
    )
    max_qty = float(plot_df["qty"].max()) if not plot_df.empty else 0.0
    fig.update_layout(xaxis_title="Kuantitas Terjual (Unit)", yaxis_title="")
    if max_qty > 0:
        fig.update_xaxes(range=[0, max_qty * 1.42])
    height = max(320, 56 * len(plot_df) + 120)
    return apply_standard_layout(fig, title=title, height=height)


def build_event_product_heatmap_chart(
    df_heatmap_qty: pd.DataFrame,
    df_heatmap_omzet: pd.DataFrame,
) -> go.Figure:
    """Monochrome blue heatmap (Event x Top-3 Union Products) revealing salt bread vs sourdough clusters."""
    title = "Peta Pola Produk Unggulan per Event (Gabungan Top-3 Tiap Event)"
    if df_heatmap_qty.empty or df_heatmap_qty.shape[0] < 1 or df_heatmap_qty.shape[1] < 1:
        return _empty_figure(title, "Data tidak mencukupi untuk menampilkan heatmap antarevent.")

    z_vals = df_heatmap_qty.values
    text_matrix = [[str(int(v)) if int(v) > 0 else "" for v in row] for row in z_vals]
    hover_matrix = []
    for ev_name in df_heatmap_qty.index:
        row_hover = []
        for prod_name in df_heatmap_qty.columns:
            qty_val = int(df_heatmap_qty.loc[ev_name, prod_name])
            omz_val = (
                float(df_heatmap_omzet.loc[ev_name, prod_name])
                if not df_heatmap_omzet.empty
                and ev_name in df_heatmap_omzet.index
                and prod_name in df_heatmap_omzet.columns
                else 0.0
            )
            row_hover.append(
                f"<b>{ev_name}</b><br>Produk: {prod_name}<br>"
                f"Kuantitas: <b>{format_int(qty_val)} unit</b><br>"
                f"Omzet: {format_idr(omz_val)}"
            )
        hover_matrix.append(row_hover)

    fig = go.Figure(
        go.Heatmap(
            z=z_vals,
            x=df_heatmap_qty.columns.tolist(),
            y=df_heatmap_qty.index.tolist(),
            colorscale="Blues",
            text=text_matrix,
            texttemplate="%{text}",
            textfont=dict(size=12),
            hovertext=hover_matrix,
            hoverinfo="text",
            colorbar=dict(title="Unit"),
        )
    )
    fig.update_yaxes(autorange="reversed")
    fig.update_xaxes(tickangle=-32)
    height = max(380, 44 * len(df_heatmap_qty.index) + 140)
    return apply_standard_layout(fig, title=title, height=height)


def build_overall_event_top_products_chart(
    df_overall_products: pd.DataFrame,
    top_n: int = 10,
) -> go.Figure:
    """Horizontal bar of Top-N products aggregated across all active events."""
    title = f"Top {top_n} Produk Terlaris Lintas Seluruh Event"
    if df_overall_products.empty:
        return _empty_figure(title, "Tidak ada data produk event pada filter aktif.")

    plot_df = df_overall_products.head(top_n).sort_values(
        by=["qty", "omzet"], ascending=[True, True]
    ).reset_index(drop=True)
    colors = [CATEGORY_COLORS.get(str(cat), PALETTE["stable"]) for cat in plot_df["category_name"]]
    labels = [
        f"{format_int(row['qty'])} unit • {int(row['n_events'])} event"
        for _, row in plot_df.iterrows()
    ]
    hover_texts = [
        (
            f"<b>{row['product_name']}</b> ({row['category_name']})<br>"
            f"Total Kuantitas Event: <b>{format_int(row['qty'])} unit</b><br>"
            f"Total Omzet Event: <b>{format_idr(row['omzet'])}</b><br>"
            f"Muncul di: {int(row['n_events'])} event<br>"
            f"Rata-rata Harga Jual Event: {format_idr(row['avg_event_price'])}/unit"
        )
        for _, row in plot_df.iterrows()
    ]

    fig = go.Figure(
        go.Bar(
            y=plot_df["product_name"],
            x=plot_df["qty"],
            orientation="h",
            marker_color=colors,
            text=labels,
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_texts,
            hoverinfo="text",
            showlegend=False,
        )
    )
    max_qty = float(plot_df["qty"].max()) if not plot_df.empty else 0.0
    fig.update_layout(xaxis_title="Total Kuantitas di Event (Unit)", yaxis_title="")
    if max_qty > 0:
        fig.update_xaxes(range=[0, max_qty * 1.32])
    height = max(360, 38 * len(plot_df) + 110)
    return apply_standard_layout(fig, title=title, height=height)


def build_category_qty_vs_omzet_chart(df_categories_stat: pd.DataFrame) -> go.Figure:
    """Dual-panel horizontal bar comparing category % quantity vs % revenue (matching Notebook 03 Cell 15)."""
    title = "Kontribusi Kategori Produk: Kuantitas (%) vs Omzet (%)"
    if df_categories_stat.empty:
        return _empty_figure(title, "Tidak ada data kategori pada filter aktif.")

    plot_df = df_categories_stat.iloc[::-1].reset_index(drop=True)
    fig = make_subplots(
        rows=1,
        cols=2,
        shared_yaxes=True,
        subplot_titles=("Kontribusi Kuantitas (%)", "Kontribusi Omzet (%)"),
        horizontal_spacing=0.08,
    )

    hover_qty = [
        (
            f"<b>{row['category_name']}</b><br>"
            f"Kontribusi Kuantitas: <b>{format_pct(row['qty_pct'])}</b><br>"
            f"Total Unit: {format_int(row['qty'])} unit<br>"
            f"Total Omzet: {format_idr(row['omzet'])} ({format_pct(row['omzet_pct'])})<br>"
            f"SKU Aktif: {int(row['active_sku'])} produk"
        )
        for _, row in plot_df.iterrows()
    ]
    hover_omz = [
        (
            f"<b>{row['category_name']}</b><br>"
            f"Kontribusi Omzet: <b>{format_pct(row['omzet_pct'])}</b><br>"
            f"Kumulatif Omzet: {format_pct(row['omzet_cum_pct'])}<br>"
            f"Total Omzet: {format_idr(row['omzet'])}<br>"
            f"Rata-rata Omzet/Unit: {format_idr(row['avg_unit_price'])}/unit"
        )
        for _, row in plot_df.iterrows()
    ]

    fig.add_trace(
        go.Bar(
            y=plot_df["category_name"],
            x=plot_df["qty_pct"],
            orientation="h",
            name="Kuantitas (%)",
            marker_color=PALETTE["primary_blue"],
            text=[format_pct(v) for v in plot_df["qty_pct"]],
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_qty,
            hoverinfo="text",
        ),
        row=1,
        col=1,
    )
    fig.add_trace(
        go.Bar(
            y=plot_df["category_name"],
            x=plot_df["omzet_pct"],
            orientation="h",
            name="Omzet (%)",
            marker_color="#D97706",
            text=[format_pct(v) for v in plot_df["omzet_pct"]],
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_omz,
            hoverinfo="text",
        ),
        row=1,
        col=2,
    )

    max_qty_pct = max(float(plot_df["qty_pct"].max()), 10.0)
    max_omz_pct = max(float(plot_df["omzet_pct"].max()), 10.0)
    fig.update_xaxes(title_text="% Kuantitas", range=[0, max_qty_pct * 1.24], row=1, col=1)
    fig.update_xaxes(title_text="% Omzet", range=[0, max_omz_pct * 1.24], row=1, col=2)
    fig.update_layout(showlegend=False)
    height = max(430, 38 * len(plot_df) + 120)
    return apply_standard_layout(fig, title=title, height=height)


def build_channel_category_mix_chart(
    df_channel_matrix: pd.DataFrame,
    metric_mode: str = "omzet_pct",
) -> go.Figure:
    """Grouped horizontal bar comparing category mix across Mitra Bisnis vs Event."""
    if metric_mode == "qty_pct":
        title = "Komposisi Kuantitas Kategori per Channel (%)"
        x_title = "Kontribusi dalam Channel (% Kuantitas)"
        is_pct = True
        is_idr = False
    elif metric_mode == "omzet_abs":
        title = "Perbandingan Omzet Kategori per Channel (Rp)"
        x_title = "Total Omzet (Rp)"
        is_pct = False
        is_idr = True
    elif metric_mode == "qty_abs":
        title = "Perbandingan Kuantitas Kategori per Channel (Unit)"
        x_title = "Total Kuantitas (Unit)"
        is_pct = False
        is_idr = False
    else:
        title = "Komposisi Omzet Kategori per Channel (%)"
        x_title = "Kontribusi dalam Channel (% Omzet)"
        is_pct = True
        is_idr = False

    if df_channel_matrix.empty or df_channel_matrix.shape[1] < 1:
        return _empty_figure(title, "Data antarchannel tidak tersedia pada filter aktif.")

    plot_df = df_channel_matrix.iloc[::-1]
    fig = go.Figure()

    for channel_name in plot_df.columns:
        series = plot_df[channel_name]
        color = CHANNEL_COLORS.get(str(channel_name), PALETTE["stable"])
        if is_pct:
            text_vals = [format_pct(v) if v > 0 else "" for v in series]
            hover_vals = [
                f"<b>{cat}</b> — {channel_name}<br>Kontribusi: <b>{format_pct(v)}</b>"
                for cat, v in series.items()
            ]
        elif is_idr:
            text_vals = [format_idr(v) if v > 0 else "" for v in series]
            hover_vals = [
                f"<b>{cat}</b> — {channel_name}<br>Omzet: <b>{format_idr(v)}</b>"
                for cat, v in series.items()
            ]
        else:
            text_vals = [f"{format_int(v)} unit" if v > 0 else "" for v in series]
            hover_vals = [
                f"<b>{cat}</b> — {channel_name}<br>Kuantitas: <b>{format_int(v)} unit</b>"
                for cat, v in series.items()
            ]

        fig.add_trace(
            go.Bar(
                y=plot_df.index.tolist(),
                x=series.values,
                orientation="h",
                name=str(channel_name),
                marker_color=color,
                text=text_vals,
                textposition="outside",
                cliponaxis=False,
                hovertext=hover_vals,
                hoverinfo="text",
            )
        )

    max_val = float(plot_df.to_numpy().max()) if plot_df.size > 0 else 0.0
    fig.update_layout(
        barmode="group",
        xaxis_title=x_title,
        yaxis_title="",
        legend=dict(
            orientation="h",
            yanchor="top",
            y=-0.14,
            xanchor="center",
            x=0.5,
        ),
    )
    if max_val > 0:
        fig.update_xaxes(range=[0, max_val * 1.24])
    height = max(480, 44 * len(plot_df.index) + 145)
    fig = apply_standard_layout(fig, title=title, height=height)
    fig.update_layout(margin=dict(l=24, r=24, t=56, b=88))
    return fig


def build_category_value_cumulative_chart(df_categories_stat: pd.DataFrame) -> go.Figure:
    """Dual-panel pure quantity & revenue chart: Avg Revenue/Unit (Rp/pcs) & Cumulative Revenue (%)."""
    title = "Nilai Omzet per Unit & Konsentrasi Kumulatif Omzet per Kategori"
    if df_categories_stat.empty:
        return _empty_figure(title, "Tidak ada data kategori pada filter aktif.")

    plot_df = df_categories_stat.iloc[::-1].reset_index(drop=True)
    fig = make_subplots(
        rows=1,
        cols=2,
        shared_yaxes=True,
        subplot_titles=("Rata-Rata Omzet / Unit (Rp/pcs)", "Kumulatif Kontribusi Omzet (%)"),
        horizontal_spacing=0.08,
    )

    colors_unit = [CATEGORY_COLORS.get(str(cat), PALETTE["stable"]) for cat in plot_df["category_name"]]
    hover_unit = [
        (
            f"<b>{row['category_name']}</b><br>"
            f"Rata-rata Omzet/Unit: <b>{format_idr(row['avg_unit_price'])}/pcs</b><br>"
            f"Total Qty: {format_int(row['qty'])} unit ({format_pct(row['qty_pct'])})<br>"
            f"Total Omzet: {format_idr(row['omzet'])} ({format_pct(row['omzet_pct'])})"
        )
        for _, row in plot_df.iterrows()
    ]
    hover_cum = [
        (
            f"<b>{row['category_name']}</b><br>"
            f"Kumulatif Omzet: <b>{format_pct(row['omzet_cum_pct'])}</b><br>"
            f"Kontribusi Kategori: {format_pct(row['omzet_pct'])} ({format_idr(row['omzet'])})"
        )
        for _, row in plot_df.iterrows()
    ]

    fig.add_trace(
        go.Bar(
            y=plot_df["category_name"],
            x=plot_df["avg_unit_price"],
            orientation="h",
            name="Rata-rata Omzet/Unit",
            marker_color=colors_unit,
            text=[format_idr(v) if v > 0 else "Rp 0" for v in plot_df["avg_unit_price"]],
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_unit,
            hoverinfo="text",
        ),
        row=1,
        col=1,
    )
    fig.add_trace(
        go.Scatter(
            y=plot_df["category_name"],
            x=plot_df["omzet_cum_pct"],
            mode="lines+markers+text",
            name="Kumulatif Omzet (%)",
            line=dict(color=PALETTE["primary_blue"], width=2.5),
            marker=dict(size=8, color=PALETTE["primary_blue"]),
            text=[format_pct(v) for v in plot_df["omzet_cum_pct"]],
            textposition="middle right",
            hovertext=hover_cum,
            hoverinfo="text",
        ),
        row=1,
        col=2,
    )
    fig.add_vline(
        x=75.0,
        line_dash="dash",
        line_color=PALETTE["stable"],
        annotation_text="75%",
        annotation_position="top",
        row=1,
        col=2,
    )

    max_price = max(float(plot_df["avg_unit_price"].max()), 10000.0)
    fig.update_xaxes(title_text="Rp / Unit", range=[0, max_price * 1.34], row=1, col=1)
    fig.update_xaxes(title_text="Kumulatif Omzet (%)", range=[0, 118], row=1, col=2)
    fig.update_layout(showlegend=False)
    height = max(430, 38 * len(plot_df) + 120)
    return apply_standard_layout(fig, title=title, height=height)
