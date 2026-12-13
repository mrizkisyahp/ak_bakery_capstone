from __future__ import annotations

from typing import Any

import pandas as pd
import plotly.graph_objects as go

from components.theme import (
    FORECAST_MODE_COLORS,
    FORECAST_SPLIT_COLORS,
    PALETTE,
    apply_standard_layout,
    format_pct,
)
from services.forecast_metrics import PREDICTION_MODE_LABELS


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


def build_forecast_w4_bar_chart(
    df_pred: pd.DataFrame,
    target_window_label: str = "",
) -> go.Figure:
    """F1: Horizontal bar of predicted W4 weekly qty with p10-p90 conformal interval."""
    suffix = f" ({target_window_label})" if target_window_label else ""
    title = f"Prediksi Permintaan Mingguan W4 per SKU{suffix}"
    valid = df_pred[df_pred["predicted_weekly_qty_w4"].notna()].copy()
    if valid.empty:
        return _empty_figure(title, "Tidak ada prediksi SKU pada filter aktif.")

    # Display top 25 if user includes all 53 SKUs so chart remains legible
    truncated_note = ""
    if len(valid) > 25:
        valid = valid.nlargest(25, "predicted_weekly_qty_w4")
        truncated_note = " (Top 25)"
    plot_df = valid.sort_values("predicted_weekly_qty_w4", ascending=True).reset_index(drop=True)
    plot_df["sku_label"] = plot_df["product_id"] + " · " + plot_df["product_name"].str.slice(0, 26)

    fig = go.Figure()
    for mode, label in PREDICTION_MODE_LABELS.items():
        sub = plot_df[plot_df["prediction_mode"] == mode]
        if sub.empty:
            continue
        err_plus = (sub["upper_bound_p90"] - sub["predicted_weekly_qty_w4"]).clip(lower=0.0)
        err_minus = (sub["predicted_weekly_qty_w4"] - sub["lower_bound_p10"]).clip(lower=0.0)
        hover_texts = [
            (
                f"<b>{row['product_id']} — {row['product_name']}</b><br>"
                f"Kategori: {row['category_name']}<br>"
                f"Mode: {row['mode_label']}<br>"
                f"Prediksi W4: <b>{row['predicted_weekly_qty_w4']:.2f} unit</b><br>"
                f"Interval p10–p90: <b>{row['lower_bound_p10']:.2f} – {row['upper_bound_p90']:.2f} unit</b>"
            )
            for _, row in sub.iterrows()
        ]
        fig.add_trace(
            go.Bar(
                y=sub["sku_label"],
                x=sub["predicted_weekly_qty_w4"],
                orientation="h",
                name=label,
                marker_color=FORECAST_MODE_COLORS.get(mode, PALETTE["slate_neutral"]),
                error_x=dict(
                    type="data",
                    symmetric=False,
                    array=err_plus.tolist(),
                    arrayminus=err_minus.tolist(),
                    thickness=1.6,
                    width=4,
                    color=PALETTE["slate_neutral"],
                ),
                text=[f"{v:.1f}" for v in sub["predicted_weekly_qty_w4"]],
                textposition="outside",
                cliponaxis=False,
                hovertext=hover_texts,
                hoverinfo="text",
            )
        )

    height = max(420, 26 * len(plot_df) + 120)
    max_x = float(plot_df["upper_bound_p90"].max())
    fig.update_xaxes(title_text="Estimasi Kuantitas Pekan W4 (Unit)", range=[0, max_x * 1.18 if max_x > 0 else 1])
    fig.update_yaxes(title_text="", categoryorder="array", categoryarray=plot_df["sku_label"].tolist())
    fig.update_layout(
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0)
    )
    return apply_standard_layout(fig, title=f"{title}{truncated_note}", height=height)


def build_whatif_comparison_chart(
    baseline_row: dict[str, Any],
    scenario_row: dict[str, Any],
    sku_label: str,
) -> go.Figure:
    """F2: Compare Baseline W4 forecast vs interactive What-If scenario with p10-p90 bounds."""
    title = f"Simulasi What-If: {sku_label}"
    if not baseline_row or not scenario_row:
        return _empty_figure(title, "Data simulasi belum tersedia.")

    labels = ["Baseline Aktual", "Skenario What-If"]
    preds = [
        float(baseline_row.get("predicted_weekly_qty_w4") or 0.0),
        float(scenario_row.get("predicted_weekly_qty_w4") or 0.0),
    ]
    lowers = [
        float(baseline_row.get("lower_bound_p10") or 0.0),
        float(scenario_row.get("lower_bound_p10") or 0.0),
    ]
    uppers = [
        float(baseline_row.get("upper_bound_p90") or 0.0),
        float(scenario_row.get("upper_bound_p90") or 0.0),
    ]
    err_plus = [max(0.0, u - p) for p, u in zip(preds, uppers)]
    err_minus = [max(0.0, p - l) for p, l in zip(preds, lowers)]

    fig = go.Figure(
        go.Bar(
            x=labels,
            y=preds,
            marker_color=[PALETTE["medium_blue"], PALETTE["primary_blue"]],
            width=0.45,
            error_y=dict(
                type="data",
                symmetric=False,
                array=err_plus,
                arrayminus=err_minus,
                thickness=2.0,
                width=8,
                color=PALETTE["text_dark"],
            ),
            text=[f"{p:.2f} unit<br>({l:.1f}–{u:.1f})" for p, l, u in zip(preds, lowers, uppers)],
            textposition="outside",
            cliponaxis=False,
            hovertemplate="<b>%{x}</b><br>Prediksi W4: %{y:.2f} unit<extra></extra>",
        )
    )
    max_y = max(uppers) if uppers else 1.0
    fig.update_yaxes(title_text="Estimasi Kuantitas W4 (Unit)", range=[0, max_y * 1.28 if max_y > 0 else 1])
    fig.update_xaxes(title_text="")
    return apply_standard_layout(fig, title=title, height=380)


def build_sku_backtest_timeline_chart(
    df_backtest_sku: pd.DataFrame,
    sku_label: str,
) -> go.Figure:
    """F3: Weekly W-TUE backtest timeline showing actual vs predicted + p10-p90 conformal band."""
    title = f"Histori & Backtest Mingguan (W-TUE): {sku_label}"
    if df_backtest_sku.empty:
        return _empty_figure(title, "Tidak ada histori mingguan untuk SKU terpilih.")

    plot_df = df_backtest_sku.sort_values("week_end").reset_index(drop=True)
    fig = go.Figure()

    # Shaded p10-p90 band on rows with predictions
    band_df = plot_df[plot_df["p10"].notna() & plot_df["p90"].notna()].copy()
    if not band_df.empty:
        fig.add_trace(
            go.Scatter(
                x=band_df["week_end"],
                y=band_df["p90"],
                mode="lines",
                line=dict(width=0),
                showlegend=False,
                hoverinfo="skip",
            )
        )
        fig.add_trace(
            go.Scatter(
                x=band_df["week_end"],
                y=band_df["p10"],
                mode="lines",
                line=dict(width=0),
                fill="tonexty",
                fillcolor="rgba(29, 78, 216, 0.14)",
                name="Interval Konformal p10–p90",
                hoverinfo="skip",
            )
        )
        fig.add_trace(
            go.Scatter(
                x=band_df["week_end"],
                y=band_df["pred_qty"],
                mode="lines+markers",
                name="Prediksi Model",
                line=dict(color=PALETTE["primary_blue"], width=2.2, dash="dot"),
                marker=dict(size=5, color=PALETTE["primary_blue"]),
                customdata=band_df[["p10", "p90", "dataset_split"]].to_numpy(),
                hovertemplate=(
                    "<b>%{x|%Y-%m-%d}</b> (%{customdata[2]})<br>"
                    "Prediksi: <b>%{y:.2f} unit</b><br>"
                    "p10–p90: %{customdata[0]:.2f} – %{customdata[1]:.2f}<extra></extra>"
                ),
            )
        )

    # Actual weekly_qty trace
    obs_df = plot_df[plot_df["weekly_qty"].notna()]
    fig.add_trace(
        go.Scatter(
            x=obs_df["week_end"],
            y=obs_df["weekly_qty"],
            mode="lines+markers",
            name="Aktual Tercatat",
            line=dict(color="#0F766E", width=2.4),
            marker=dict(size=6, color="#0F766E"),
            customdata=obs_df["dataset_split"],
            hovertemplate="<b>%{x|%Y-%m-%d}</b> (%{customdata})<br>Aktual: <b>%{y:.0f} unit</b><extra></extra>",
        )
    )

    # Highlight Validation and Test regions
    for split_name in ("Validation", "Test"):
        split_rows = plot_df[plot_df["dataset_split"] == split_name]
        if not split_rows.empty:
            x0 = split_rows["week_end"].min() - pd.Timedelta(days=3)
            x1 = split_rows["week_end"].max() + pd.Timedelta(days=3)
            fill_col = FORECAST_SPLIT_COLORS.get(split_name, PALETTE["slate_neutral"])
            fig.add_vrect(
                x0=x0,
                x1=x1,
                fillcolor=fill_col,
                opacity=0.08,
                line_width=0,
                annotation_text=split_name,
                annotation_position="top left",
            )

    fig.update_xaxes(title_text="Akhir Pekan (W-TUE)")
    fig.update_yaxes(title_text="Kuantitas Mingguan (Unit)")
    fig.update_layout(
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0)
    )
    return apply_standard_layout(fig, title=title, height=430)


def build_per_sku_accuracy_chart(
    df_per_product_error: pd.DataFrame,
    df_products: pd.DataFrame,
) -> go.Figure:
    """F4: Compare actual_mean vs pred_mean on the Test window across the 12 eligible SKUs."""
    title = "Perbandingan Rata-rata Aktual vs Prediksi pada Set Uji (12 SKU)"
    if df_per_product_error.empty:
        return _empty_figure(title, "Data evaluasi per produk belum tersedia.")

    merged = df_per_product_error.copy()
    if not df_products.empty:
        merged = merged.merge(
            df_products[["product_id", "product_name"]], on="product_id", how="left"
        )
    else:
        merged["product_name"] = merged["product_id"]

    merged = merged.sort_values("actual_mean", ascending=False).reset_index(drop=True)
    fig = go.Figure()
    fig.add_trace(
        go.Bar(
            x=merged["product_id"],
            y=merged["actual_mean"],
            name="Rata-rata Aktual (Test)",
            marker_color="#0F766E",
            customdata=merged["product_name"],
            hovertemplate="<b>%{x} — %{customdata}</b><br>Aktual Mean: %{y:.2f} unit/pkn<extra></extra>",
        )
    )
    fig.add_trace(
        go.Bar(
            x=merged["product_id"],
            y=merged["pred_mean"],
            name="Rata-rata Prediksi (Test)",
            marker_color=PALETTE["primary_blue"],
            customdata=merged[["product_name", "cov_pct", "MAE"]].to_numpy(),
            hovertemplate=(
                "<b>%{x} — %{customdata[0]}</b><br>"
                "Prediksi Mean: %{y:.2f} unit/pkn<br>"
                "MAE: %{customdata[2]:.2f} • Coverage: %{customdata[1]:.1f}%<extra></extra>"
            ),
        )
    )
    fig.update_layout(
        barmode="group",
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0),
    )
    fig.update_xaxes(title_text="Kode SKU Eligible")
    fig.update_yaxes(title_text="Rata-rata Unit / Pekan")
    return apply_standard_layout(fig, title=title, height=400)


def build_experiment_benchmark_chart(df_ranking: pd.DataFrame) -> go.Figure:
    """F5: Val MAE vs Test MAE across 17 candidate models highlighting the serving model."""
    title = "Benchmark Kandidat Model Forecasting: Val MAE vs Test MAE"
    if df_ranking.empty:
        return _empty_figure(title, "Data benchmark experiment_ranking.csv tidak tersedia.")

    plot_df = df_ranking.sort_values("Test_MAE", ascending=True).reset_index(drop=True)
    serving_mask = plot_df["Model"].astype(str).str.contains(r"Adaptive50\+Ridge\(a=50\.0\)", regex=True)
    colors = [
        PALETTE["primary_blue"] if is_serv else PALETTE["slate_neutral"]
        for is_serv in serving_mask
    ]

    fig = go.Figure()
    fig.add_trace(
        go.Bar(
            y=plot_df["Model"],
            x=plot_df["Test_MAE"],
            orientation="h",
            name="Test MAE",
            marker_color=colors,
            customdata=plot_df[["Rank", "Tipe", "Val_MAE", "Test_WAPE (%)", "Test_Cov (%)"]].to_numpy(),
            hovertemplate=(
                "<b>%{y}</b> (Rank #%{customdata[0]} • %{customdata[1]})<br>"
                "Test MAE: <b>%{x:.3f}</b><br>"
                "Val MAE: %{customdata[2]:.3f}<br>"
                "Test WAPE: %{customdata[3]:.1f}% • Cov: %{customdata[4]:.1f}%<extra></extra>"
            ),
        )
    )
    fig.add_trace(
        go.Scatter(
            y=plot_df["Model"],
            x=plot_df["Val_MAE"],
            mode="markers",
            name="Val MAE",
            marker=dict(size=9, color="#D97706", symbol="diamond"),
            hovertemplate="<b>%{y}</b><br>Val MAE: %{x:.3f}<extra></extra>",
        )
    )
    fig.update_yaxes(autorange="reversed", title_text="")
    fig.update_xaxes(title_text="Mean Absolute Error (Unit / Pekan — Lebih Kecil Lebih Baik)")
    fig.update_layout(
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0.0)
    )
    return apply_standard_layout(fig, title=title, height=max(460, 26 * len(plot_df) + 120))


def build_per_product_error_chart(
    df_per_product_error: pd.DataFrame,
    df_products: pd.DataFrame,
) -> go.Figure:
    """F6: Horizontal bar of Test MAE and WAPE (%) per eligible SKU."""
    title = "Error Uji per Produk (MAE & WAPE %)"
    if df_per_product_error.empty:
        return _empty_figure(title, "Data error per produk belum tersedia.")

    merged = df_per_product_error.copy()
    if not df_products.empty:
        merged = merged.merge(
            df_products[["product_id", "product_name"]], on="product_id", how="left"
        )
    else:
        merged["product_name"] = merged["product_id"]

    plot_df = merged.sort_values("MAE", ascending=True).reset_index(drop=True)
    plot_df["sku_label"] = plot_df["product_id"] + " · " + plot_df["product_name"].str.slice(0, 22)

    colors = [
        PALETTE["warning"] if wape > 60 else (PALETTE["medium_blue"] if wape > 35 else PALETTE["positive"])
        for wape in plot_df["WAPE (%)"]
    ]
    labels = [
        f"MAE {row['MAE']:.2f} • WAPE {format_pct(row['WAPE (%)'])}"
        for _, row in plot_df.iterrows()
    ]
    hover_texts = [
        (
            f"<b>{row['product_id']} — {row['product_name']}</b><br>"
            f"MAE: <b>{row['MAE']:.2f}</b> | WAPE: <b>{row['WAPE (%)']:.1f}%</b><br>"
            f"Bias: {row['Bias']:+.2f} | Coverage: {row['cov_pct']:.1f}% ({int(row['test_weeks'])} pekan)"
        )
        for _, row in plot_df.iterrows()
    ]
    fig = go.Figure(
        go.Bar(
            y=plot_df["sku_label"],
            x=plot_df["MAE"],
            orientation="h",
            marker_color=colors,
            text=labels,
            textposition="outside",
            cliponaxis=False,
            hovertext=hover_texts,
            hoverinfo="text",
        )
    )
    max_x = float(plot_df["MAE"].max())
    fig.update_xaxes(title_text="Test MAE (Unit)", range=[0, max_x * 1.45 if max_x > 0 else 1])
    fig.update_yaxes(title_text="")
    return apply_standard_layout(fig, title=title, height=440)
