from __future__ import annotations

from typing import Any

import pandas as pd
import streamlit as st

from components.forecast_charts import (
    build_experiment_benchmark_chart,
    build_forecast_w4_bar_chart,
    build_per_product_error_chart,
    build_per_sku_accuracy_chart,
    build_sku_backtest_timeline_chart,
    build_whatif_comparison_chart,
)
from components.sidebar import SidebarForecastState
from components.theme import format_pct
from services.forecast_insights import (
    FORECAST_LIMITATIONS_NOTES,
    generate_forecast_insights,
)
from services.forecast_loader import ForecastArtifacts, call_forecast_api
from services.forecast_metrics import (
    INFERENCE_MODE_API,
    SKU_SCOPE_ALL,
    apply_forecast_filters,
    build_next_week_feature_records,
    compute_forecast_backtest,
    compute_forecast_pulse,
    predict_with_local_bundle,
    run_forecast_inference,
)
from services.data_loader import DataValidationError


def _df_to_csv_bytes(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode("utf-8-sig")


def _fmt_qty(val: float | None, decimals: int = 2) -> str:
    if val is None or pd.isna(val):
        return "-"
    return f"{float(val):,.{decimals}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _render_pulse_section(
    pulse: dict[str, Any],
    df_pred_filtered: pd.DataFrame,
    artifacts: ForecastArtifacts,
    target_window_label: str,
) -> None:
    c1, c2, c3, c4, c5 = st.columns(5)
    c1.metric(
        "Model Aktif",
        "Adaptive50+Ridge",
        delta=f"v{pulse['model_version']} • FS-02 • W-TUE",
        delta_color="off",
    )
    c2.metric(
        f"Estimasi W4 ({target_window_label})",
        f"{_fmt_qty(pulse['total_pred_qty'], 1)} unit",
        delta=f"p10–p90: {_fmt_qty(pulse['total_p10_qty'], 1)} – {_fmt_qty(pulse['total_p90_qty'], 1)}",
        delta_color="off",
    )
    c3.metric(
        "Cakupan SKU Aktif",
        f"{pulse['ml_count'] + pulse['fallback_count']} SKU",
        delta=f"{pulse['ml_count']} ML Eligible • {pulse['fallback_count']} Fallback",
        delta_color="off",
    )
    c4.metric(
        "Akurasi Uji (Test 6 Pekan)",
        f"MAE {_fmt_qty(pulse['test_mae'], 2)}",
        delta=f"WAPE {format_pct(pulse['test_wape'])} • RMSE {_fmt_qty(pulse['test_rmse'], 2)}",
        delta_color="off",
    )
    c5.metric(
        "Kalibrasi Interval p10–p90",
        format_pct(pulse["test_cov_pct"]),
        delta=f"Validasi: {format_pct(pulse['val_cov_pct'])} (target 80,0%)",
        delta_color="off",
    )

    st.subheader(":material/bolt: Sorotan Aksi Cepat")
    cards = generate_forecast_insights(pulse, df_pred_filtered, artifacts)
    cols = st.columns(3)
    for col, card in zip(cols, cards):
        with col:
            with st.container(border=True):
                st.markdown(f"**{card['title']}** `{card['badge']}`")
                st.markdown(card["detail"])


def _render_tab_predictions_and_whatif(
    state: SidebarForecastState,
    df_pred_filtered: pd.DataFrame,
    target_window_label: str,
) -> None:
    st.markdown(
        f"**Target Pekan W4:** `{target_window_label}` (kalender `W-TUE`, lead time 6 hari, "
        "fitur anti-leakage `lag_2`, `lag_3`, `rolling_mean_4`)."
    )
    st.plotly_chart(
        build_forecast_w4_bar_chart(df_pred_filtered, target_window_label=target_window_label),
        width="stretch",
        theme=None,
    )

    st.markdown("#### Tabel Rencana Permintaan Mingguan W4")
    display_cols = [
        "product_id",
        "product_name",
        "category_name",
        "mode_label",
        "lag_2",
        "lag_3",
        "rolling_mean_4",
        "lower_bound_p10",
        "predicted_weekly_qty_w4",
        "upper_bound_p90",
        "note",
    ]
    df_table = df_pred_filtered[display_cols].rename(
        columns={
            "product_id": "Kode SKU",
            "product_name": "Produk",
            "category_name": "Kategori",
            "mode_label": "Mode Prediksi",
            "lag_2": "Lag 2 (Unit)",
            "lag_3": "Lag 3 (Unit)",
            "rolling_mean_4": "Rata2 4 Pkn",
            "lower_bound_p10": "Batas Bawah (p10)",
            "predicted_weekly_qty_w4": "Prediksi W4 (Unit)",
            "upper_bound_p90": "Batas Atas (p90)",
            "note": "Catatan",
        }
    )
    st.dataframe(
        df_table,
        width="stretch",
        hide_index=True,
        column_config={
            "Lag 2 (Unit)": st.column_config.NumberColumn(format="%.1f"),
            "Lag 3 (Unit)": st.column_config.NumberColumn(format="%.1f"),
            "Rata2 4 Pkn": st.column_config.NumberColumn(format="%.2f"),
            "Batas Bawah (p10)": st.column_config.NumberColumn(format="%.2f"),
            "Prediksi W4 (Unit)": st.column_config.NumberColumn(format="%.2f"),
            "Batas Atas (p90)": st.column_config.NumberColumn(format="%.2f"),
        },
    )
    st.download_button(
        label="Unduh Tabel Prediksi Mingguan W4 (CSV)",
        data=_df_to_csv_bytes(df_table),
        file_name="prediksi_mingguan_transmart_w4.csv",
        mime="text/csv",
        icon=":material/download:",
        width="stretch",
    )

    # Interactive What-If Simulator (Decision 3A)
    st.divider()
    st.subheader(":material/tune: Simulator What-If Interaktif (Skenario Penjualan Terakhir)")
    eligible_df = df_pred_filtered[
        df_pred_filtered["prediction_mode"] == "ml_adaptive_ridge_fs02"
    ].copy()
    if eligible_df.empty:
        st.info(
            "Simulator What-If tersedia untuk 12 SKU Eligible ML. Sertakan minimal 1 SKU Eligible "
            "pada filter sidebar untuk menjalankan simulasi."
        )
        return

    sku_options = eligible_df["product_id"].tolist()
    sku_labels = dict(
        zip(
            eligible_df["product_id"],
            eligible_df["product_id"] + " — " + eligible_df["product_name"],
        )
    )
    selected_sku = st.selectbox(
        "Pilih SKU Eligible ML untuk Disimulasikan:",
        options=sku_options,
        index=0,
        format_func=lambda pid: sku_labels.get(pid, pid),
        key="fc_whatif_sku",
    )
    base_row = eligible_df[eligible_df["product_id"] == selected_sku].iloc[0].to_dict()

    default_lag2 = float(base_row["lag_2"]) if pd.notna(base_row["lag_2"]) else 0.0
    default_lag3 = float(base_row["lag_3"]) if pd.notna(base_row["lag_3"]) else 0.0
    default_rm4 = (
        float(base_row["rolling_mean_4"]) if pd.notna(base_row["rolling_mean_4"]) else 0.0
    )

    in1, in2, in3 = st.columns(3)
    sim_lag2 = in1.number_input(
        "Simulasi lag_2 (pekan terakhir, unit)",
        min_value=0.0,
        max_value=500.0,
        value=default_lag2,
        step=1.0,
        key=f"fc_sim_lag2_{selected_sku}",
    )
    sim_lag3 = in2.number_input(
        "Simulasi lag_3 (2 pekan lalu, unit)",
        min_value=0.0,
        max_value=500.0,
        value=default_lag3,
        step=1.0,
        key=f"fc_sim_lag3_{selected_sku}",
    )
    sim_rm4 = in3.number_input(
        "Simulasi rolling_mean_4 (rata-rata 4 pkn, unit)",
        min_value=0.0,
        max_value=500.0,
        value=default_rm4,
        step=0.5,
        key=f"fc_sim_rm4_{selected_sku}",
    )

    sim_record = [
        {
            "product_id": selected_sku,
            "lag_2": float(sim_lag2),
            "lag_3": float(sim_lag3),
            "rolling_mean_4": float(sim_rm4),
        }
    ]
    sim_api_err: str | None = None
    if state.inference_mode == INFERENCE_MODE_API:
        try:
            api_res = call_forecast_api(
                base_url=state.api_base_url,
                api_key=state.api_key,
                records=sim_record,
            )
            scenario_row = api_res["predictions"][0]
        except DataValidationError as exc:
            sim_api_err = str(exc)
            scenario_row = predict_with_local_bundle(state.artifacts.bundle, sim_record)[0]
    else:
        scenario_row = predict_with_local_bundle(state.artifacts.bundle, sim_record)[0]

    if sim_api_err:
        st.warning(f"Simulasi dialihkan ke bundle lokal karena FastAPI gagal: {sim_api_err}")

    base_pred = float(base_row["predicted_weekly_qty_w4"])
    scen_pred = float(scenario_row["predicted_weekly_qty_w4"])
    delta_pred = scen_pred - base_pred

    m1, m2, m3 = st.columns(3)
    m1.metric(
        "Prediksi Baseline Aktual",
        f"{_fmt_qty(base_pred)} unit",
        delta=f"p10–p90: {_fmt_qty(base_row['lower_bound_p10'], 1)} – {_fmt_qty(base_row['upper_bound_p90'], 1)}",
        delta_color="off",
    )
    m2.metric(
        "Prediksi Skenario What-If",
        f"{_fmt_qty(scen_pred)} unit",
        delta=f"{delta_pred:+.2f} unit vs baseline".replace(".", ","),
        delta_color="normal" if delta_pred != 0 else "off",
    )
    m3.metric(
        "Interval p10–p90 Skenario",
        f"{_fmt_qty(scenario_row['lower_bound_p10'], 1)} – {_fmt_qty(scenario_row['upper_bound_p90'], 1)} unit",
        delta=f"Titik tengah: {_fmt_qty(scen_pred)} unit",
        delta_color="off",
    )

    st.plotly_chart(
        build_whatif_comparison_chart(base_row, scenario_row, sku_labels[selected_sku]),
        width="stretch",
        theme=None,
    )


def _render_tab_backtest(state: SidebarForecastState, df_backtest: pd.DataFrame) -> None:
    st.markdown(
        "**Histori 47 Pekan (`W-TUE`) & Backtest:** Membandingkan penjualan aktual terhadap prediksi "
        "model + pita interval konformal `p10–p90` lintas periode `Train`, `Validation`, dan `Test`."
    )
    eligible_ids = sorted(state.artifacts.bundle["eligible_products"])
    prod_map = dict(
        zip(
            state.artifacts.df_products["product_id"],
            state.artifacts.df_products["product_id"] + " — " + state.artifacts.df_products["product_name"],
        )
    )

    c1, c2 = st.columns([1.6, 1.0])
    selected_bt_sku = c1.selectbox(
        "Pilih 1 SKU Eligible untuk Inspeksi Backtest:",
        options=eligible_ids,
        index=0,
        format_func=lambda pid: prod_map.get(pid, pid),
        key="fc_bt_sku",
    )
    split_mode = c2.radio(
        "Tampilan Periode:",
        options=["Semua 47 Pekan", "Validation + Test Saja"],
        horizontal=True,
        key="fc_bt_split_mode",
    )

    sku_bt = df_backtest[df_backtest["product_id"] == selected_bt_sku].copy()
    if split_mode == "Validation + Test Saja":
        sku_bt = sku_bt[sku_bt["dataset_split"].isin(["Validation", "Test"])].copy()

    # Show test metrics strip for selected SKU if available
    df_err = state.artifacts.df_per_product_error
    if not df_err.empty and selected_bt_sku in set(df_err["product_id"]):
        erow = df_err[df_err["product_id"] == selected_bt_sku].iloc[0]
        k1, k2, k3, k4 = st.columns(4)
        k1.metric("Test MAE SKU", f"{_fmt_qty(erow['MAE'], 2)} unit", delta=f"{int(erow['test_weeks'])} pekan uji", delta_color="off")
        k2.metric("Test WAPE SKU", format_pct(float(erow["WAPE (%)"])), delta=f"Aktual total: {int(erow['total_actual'])} unit", delta_color="off")
        k3.metric("Test Bias SKU", f"{float(erow['Bias']):+.2f} unit".replace(".", ","), delta="Positif = sedikit overestimate", delta_color="off")
        k4.metric("Test Coverage p10–p90", format_pct(float(erow["cov_pct"])), delta=f"Mean aktual {_fmt_qty(erow['actual_mean'], 1)} vs pred {_fmt_qty(erow['pred_mean'], 1)}", delta_color="off")

    st.plotly_chart(
        build_sku_backtest_timeline_chart(sku_bt, prod_map.get(selected_bt_sku, selected_bt_sku)),
        width="stretch",
        theme=None,
    )
    st.plotly_chart(
        build_per_sku_accuracy_chart(df_err, state.artifacts.df_products),
        width="stretch",
        theme=None,
    )


def _render_tab_benchmark(artifacts: ForecastArtifacts) -> None:
    st.markdown(
        "**Evaluasi & Pemilihan Model:** Perbandingan kinerja seluruh kandidat model (*Baseline*, "
        "*Starter ML*, *Tuned ML*, *DL Keras*, & *Hybrid*) serta rincian error per produk pada set Uji."
    )
    st.plotly_chart(
        build_experiment_benchmark_chart(artifacts.df_experiment_ranking),
        width="stretch",
        theme=None,
    )
    st.plotly_chart(
        build_per_product_error_chart(artifacts.df_per_product_error, artifacts.df_products),
        width="stretch",
        theme=None,
    )

    col_l, col_r = st.columns(2)
    with col_l:
        st.markdown("#### Peringkat Eksperimen Model (`Val vs Test`)")
        if not artifacts.df_experiment_ranking.empty:
            rank_view = artifacts.df_experiment_ranking[
                ["Rank", "Tipe", "Model", "Feature Set", "Val_MAE", "Test_MAE", "Test_WAPE (%)", "Test_Cov (%)"]
            ].copy()
            st.dataframe(
                rank_view,
                width="stretch",
                hide_index=True,
                column_config={
                    "Val_MAE": st.column_config.NumberColumn(format="%.3f"),
                    "Test_MAE": st.column_config.NumberColumn(format="%.3f"),
                    "Test_WAPE (%)": st.column_config.NumberColumn(format="%.1f%%"),
                    "Test_Cov (%)": st.column_config.NumberColumn(format="%.1f%%"),
                },
            )
    with col_r:
        st.markdown("#### Error Uji per Produk (12 SKU Eligible)")
        if not artifacts.df_per_product_error.empty:
            err_view = artifacts.df_per_product_error.merge(
                artifacts.df_products[["product_id", "product_name"]], on="product_id", how="left"
            )[["product_id", "product_name", "test_weeks", "actual_mean", "pred_mean", "MAE", "WAPE (%)", "Bias", "cov_pct"]]
            st.dataframe(
                err_view,
                width="stretch",
                hide_index=True,
                column_config={
                    "actual_mean": st.column_config.NumberColumn(format="%.2f"),
                    "pred_mean": st.column_config.NumberColumn(format="%.2f"),
                    "MAE": st.column_config.NumberColumn(format="%.2f"),
                    "WAPE (%)": st.column_config.NumberColumn(format="%.1f%%"),
                    "Bias": st.column_config.NumberColumn(format="%+.2f"),
                    "cov_pct": st.column_config.NumberColumn(format="%.1f%%"),
                },
            )


def render_forecast_page(state: SidebarForecastState) -> None:
    """Render the complete Weekly Transmart Forecasting dashboard page."""
    st.title(":material/trending_up: Forecasting Mingguan Konsinyasi Transmart")

    include_fallback = state.sku_scope == SKU_SCOPE_ALL
    feature_payload = build_next_week_feature_records(
        state.artifacts.df_panel,
        state.artifacts.bundle,
        state.artifacts.df_products,
        include_fallback=include_fallback,
    )
    inf_result = run_forecast_inference(
        artifacts=state.artifacts,
        feature_payload=feature_payload,
        inference_mode=state.inference_mode,
        api_base_url=state.api_base_url,
        api_key=state.api_key,
    )

    target_start = feature_payload["target_week_start"].strftime("%d %b %Y")
    target_end = feature_payload["target_week_end"].strftime("%d %b %Y")
    target_window_label = f"{target_start} – {target_end}"
    origin_str = feature_payload["forecast_origin"].strftime("%Y-%m-%d")
    last_obs_str = feature_payload["last_week_end"].strftime("%Y-%m-%d")

    mode_badge = (
        "Live API FastAPI"
        if inf_result["used_mode"] == "api"
        else f"Bundle Lokal ({state.artifacts.bundle_source_label})"
    )
    st.caption(
        f"Model: **{inf_result['model_name']}** (`v{inf_result['model_version']}`) • "
        f"Sumber Inferensi: **{mode_badge}** • "
        f"Histori terakhir: **{last_obs_str}** • Origin: **{origin_str}** • "
        f"Target W4: **{target_window_label}**"
    )

    if inf_result["api_error"]:
        st.warning(
            f"Layanan Live FastAPI tidak dapat dijangkau/gagal ({inf_result['api_error']}). "
            "Prediksi otomatis dijalankan menggunakan bundle lokal `.joblib`."
        )

    df_pred_filtered = apply_forecast_filters(
        inf_result["df_predictions"],
        selected_categories=state.selected_categories,
        selected_skus=state.selected_skus,
    )
    if df_pred_filtered.empty:
        st.warning(
            "Tidak ada SKU yang cocok dengan kombinasi filter sidebar saat ini. "
            "Klik **Reset Filter Forecasting** di sidebar untuk kembali ke cakupan penuh."
        )
        return

    pulse = compute_forecast_pulse(df_pred_filtered, state.artifacts)
    _render_pulse_section(pulse, df_pred_filtered, state.artifacts, target_window_label)

    df_backtest = compute_forecast_backtest(
        state.artifacts.df_panel, state.artifacts.bundle, state.artifacts.df_products
    )

    st.divider()
    tab1, tab2, tab3 = st.tabs(
        [
            "1. Prediksi Pekan Target & Simulator What-If",
            "2. Histori & Backtest per SKU",
            "3. Evaluasi & Benchmark Model",
        ]
    )
    with tab1:
        _render_tab_predictions_and_whatif(state, df_pred_filtered, target_window_label)
    with tab2:
        _render_tab_backtest(state, df_backtest)
    with tab3:
        _render_tab_benchmark(state.artifacts)

    with st.expander("Catatan Metodologi & Keterbatasan Forecasting"):
        for note in FORECAST_LIMITATIONS_NOTES:
            st.markdown(f"- {note}")
