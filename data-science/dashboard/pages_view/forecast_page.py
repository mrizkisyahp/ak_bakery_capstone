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
from components.ui_shell import (
    render_insight_cards,
    render_page_header,
    render_section_header,
)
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


def _render_kpi_row(
    pulse: dict[str, Any],
    target_window_label: str,
) -> None:
    c1, c2, c3, c4, c5 = st.columns(5)
    c1.metric(
        "Model Aktif",
        "Adaptive50+Ridge",
        delta=f"v{pulse['model_version']} · FS-02",
        delta_color="off",
        help="Model prediksi permintaan mingguan khusus Konsinyasi Transmart.",
    )
    c2.metric(
        "Estimasi W4",
        f"{_fmt_qty(pulse['total_pred_qty'], 1)} unit",
        delta=f"Rentang {_fmt_qty(pulse['total_p10_qty'], 1)}–{_fmt_qty(pulse['total_p90_qty'], 1)}",
        delta_color="off",
        help=f"Total perkiraan unit permintaan pekan target ({target_window_label}) beserta batas bawah–atas.",
    )
    c3.metric(
        "Cakupan SKU",
        f"{pulse['ml_count'] + pulse['fallback_count']} SKU",
        delta=f"{pulse['ml_count']} Utama · {pulse['fallback_count']} Historis",
        delta_color="off",
        help="Jumlah produk yang dihitung dengan model utama dan estimasi historis.",
    )
    c4.metric(
        "Akurasi Uji (6 Pkn)",
        f"MAE {_fmt_qty(pulse['test_mae'], 2)}",
        delta=f"WAPE {format_pct(pulse['test_wape'])}",
        delta_color="off",
        help="Rata-rata selisih prediksi terhadap penjualan aktual pada 6 pekan pengujian terakhir.",
    )
    c5.metric(
        "Cakupan Rentang",
        format_pct(pulse["test_cov_pct"]),
        delta=f"Val: {format_pct(pulse['val_cov_pct'])}",
        delta_color="off",
        help="Persentase penjualan aktual yang berada di dalam rentang batas bawah–atas prediksi.",
    )


def _render_tab_predictions_and_whatif(
    state: SidebarForecastState,
    df_pred_filtered: pd.DataFrame,
    target_window_label: str,
) -> None:
    with st.container(border=True):
        st.plotly_chart(
            build_forecast_w4_bar_chart(df_pred_filtered, target_window_label=target_window_label),
            width="stretch",
            theme=None,
        )

    with st.expander("Lihat Tabel Rencana Permintaan Mingguan & Unduh CSV", expanded=False):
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
                "product_id": "Kode Produk",
                "product_name": "Nama Produk",
                "category_name": "Kategori",
                "mode_label": "Metode Prediksi",
                "lag_2": "Penjualan Pekan Lalu (Unit)",
                "lag_3": "Penjualan 2 Pekan Lalu (Unit)",
                "rolling_mean_4": "Rata-rata 4 Pekan (Unit)",
                "lower_bound_p10": "Batas Aman Bawah (Unit)",
                "predicted_weekly_qty_w4": "Perkiraan Pekan Depan (Unit)",
                "upper_bound_p90": "Batas Aman Atas (Unit)",
                "note": "Catatan",
            }
        )
        st.dataframe(
            df_table,
            width="stretch",
            hide_index=True,
            column_config={
                "Penjualan Pekan Lalu (Unit)": st.column_config.NumberColumn(format="%.1f"),
                "Penjualan 2 Pekan Lalu (Unit)": st.column_config.NumberColumn(format="%.1f"),
                "Rata-rata 4 Pekan (Unit)": st.column_config.NumberColumn(format="%.2f"),
                "Batas Aman Bawah (Unit)": st.column_config.NumberColumn(format="%.2f"),
                "Perkiraan Pekan Depan (Unit)": st.column_config.NumberColumn(format="%.2f"),
                "Batas Aman Atas (Unit)": st.column_config.NumberColumn(format="%.2f"),
            },
        )
        st.download_button(
            label="Unduh Tabel Prediksi Mingguan (CSV)",
            data=_df_to_csv_bytes(df_table),
            file_name="prediksi_mingguan_transmart_w4.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )

    with st.container(border=True):
        render_section_header(
            "Simulator Skenario Penjualan (What-If)",
            "Ubah penjualan beberapa pekan terakhir untuk menguji proyeksi pekan depan.",
        )
        eligible_df = df_pred_filtered[
            df_pred_filtered["prediction_mode"] == "ml_adaptive_ridge_fs02"
        ].copy()
        if eligible_df.empty:
            st.info(
                "Simulator What-If tersedia untuk 12 SKU Eligible ML. Sertakan minimal 1 SKU Eligible di sidebar."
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
            "Pilih Produk",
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
            "Pekan lalu (lag_2)",
            min_value=0.0,
            max_value=500.0,
            value=default_lag2,
            step=1.0,
            key=f"fc_sim_lag2_{selected_sku}",
        )
        sim_lag3 = in2.number_input(
            "2 pekan lalu (lag_3)",
            min_value=0.0,
            max_value=500.0,
            value=default_lag3,
            step=1.0,
            key=f"fc_sim_lag3_{selected_sku}",
        )
        sim_rm4 = in3.number_input(
            "Rata-rata 4 pkn",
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
            "Baseline Aktual",
            f"{_fmt_qty(base_pred)} unit",
            delta=f"{_fmt_qty(base_row['lower_bound_p10'], 1)}–{_fmt_qty(base_row['upper_bound_p90'], 1)}",
            delta_color="off",
        )
        m2.metric(
            "Skenario What-If",
            f"{_fmt_qty(scen_pred)} unit",
            delta=f"{delta_pred:+.2f} unit vs baseline".replace(".", ","),
            delta_color="normal" if delta_pred != 0 else "off",
        )
        m3.metric(
            "Rentang Skenario",
            f"{_fmt_qty(scenario_row['lower_bound_p10'], 1)}–{_fmt_qty(scenario_row['upper_bound_p90'], 1)} unit",
            delta=f"Titik tengah {_fmt_qty(scen_pred)}",
            delta_color="off",
        )

        st.plotly_chart(
            build_whatif_comparison_chart(base_row, scenario_row, sku_labels[selected_sku]),
            width="stretch",
            theme=None,
        )


def _render_tab_backtest(state: SidebarForecastState, df_backtest: pd.DataFrame) -> None:
    eligible_ids = sorted(state.artifacts.bundle["eligible_products"])
    prod_map = dict(
        zip(
            state.artifacts.df_products["product_id"],
            state.artifacts.df_products["product_id"] + " — " + state.artifacts.df_products["product_name"],
        )
    )

    with st.container(border=True):
        c1, c2 = st.columns([1.6, 1.0])
        selected_bt_sku = c1.selectbox(
            "Pilih Produk",
            options=eligible_ids,
            index=0,
            format_func=lambda pid: prod_map.get(pid, pid),
            key="fc_bt_sku",
        )
        split_mode = c2.radio(
            "Periode",
            options=["Semua 47 Pekan", "Validation + Test Saja"],
            horizontal=True,
            key="fc_bt_split_mode",
        )

        sku_bt = df_backtest[df_backtest["product_id"] == selected_bt_sku].copy()
        if split_mode == "Validation + Test Saja":
            sku_bt = sku_bt[sku_bt["dataset_split"].isin(["Validation", "Test"])].copy()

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

    with st.container(border=True):
        st.plotly_chart(
            build_per_sku_accuracy_chart(df_err, state.artifacts.df_products),
            width="stretch",
            theme=None,
        )


def _render_tab_benchmark(artifacts: ForecastArtifacts) -> None:
    with st.container(border=True):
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

    with st.expander("Lihat Tabel Peringkat & Error Model", expanded=False):
        col_l, col_r = st.columns(2)
        with col_l:
            render_section_header("Peringkat Eksperimen Model")
            if not artifacts.df_experiment_ranking.empty:
                rank_view = artifacts.df_experiment_ranking[
                    ["Rank", "Tipe", "Model", "Feature Set", "Val_MAE", "Test_MAE", "Test_WAPE (%)", "Test_Cov (%)"]
                ].rename(
                    columns={
                        "Rank": "Peringkat",
                        "Tipe": "Tipe Model",
                        "Model": "Nama Model",
                        "Feature Set": "Set Fitur",
                        "Val_MAE": "Error Validasi (MAE)",
                        "Test_MAE": "Error Uji (MAE)",
                        "Test_WAPE (%)": "Persentase Error Uji (%)",
                        "Test_Cov (%)": "Cakupan Rentang Aman (%)",
                    }
                )
                st.dataframe(
                    rank_view,
                    width="stretch",
                    hide_index=True,
                    column_config={
                        "Error Validasi (MAE)": st.column_config.NumberColumn(format="%.3f"),
                        "Error Uji (MAE)": st.column_config.NumberColumn(format="%.3f"),
                        "Persentase Error Uji (%)": st.column_config.NumberColumn(format="%.1f%%"),
                        "Cakupan Rentang Aman (%)": st.column_config.NumberColumn(format="%.1f%%"),
                    },
                )
        with col_r:
            render_section_header("Error Uji per Produk (12 SKU Utama)")
            if not artifacts.df_per_product_error.empty:
                err_view = artifacts.df_per_product_error.merge(
                    artifacts.df_products[["product_id", "product_name"]], on="product_id", how="left"
                )[["product_id", "product_name", "test_weeks", "actual_mean", "pred_mean", "MAE", "WAPE (%)", "Bias", "cov_pct"]].rename(
                    columns={
                        "product_id": "Kode Produk",
                        "product_name": "Nama Produk",
                        "test_weeks": "Jumlah Pekan Uji",
                        "actual_mean": "Rata-rata Aktual (Unit)",
                        "pred_mean": "Rata-rata Prediksi (Unit)",
                        "MAE": "Rata-rata Selisih (MAE)",
                        "WAPE (%)": "Persentase Error (%)",
                        "Bias": "Bias Prediksi (Unit)",
                        "cov_pct": "Cakupan Rentang Aman (%)",
                    }
                )
                st.dataframe(
                    err_view,
                    width="stretch",
                    hide_index=True,
                    column_config={
                        "Rata-rata Aktual (Unit)": st.column_config.NumberColumn(format="%.2f"),
                        "Rata-rata Prediksi (Unit)": st.column_config.NumberColumn(format="%.2f"),
                        "Rata-rata Selisih (MAE)": st.column_config.NumberColumn(format="%.2f"),
                        "Persentase Error (%)": st.column_config.NumberColumn(format="%.1f%%"),
                        "Bias Prediksi (Unit)": st.column_config.NumberColumn(format="%+.2f"),
                        "Cakupan Rentang Aman (%)": st.column_config.NumberColumn(format="%.1f%%"),
                    },
                )


def render_forecast_page(state: SidebarForecastState) -> None:
    """Render the Weekly Transmart Forecasting page with FigCraft UX."""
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
        "Live API"
        if inf_result["used_mode"] == "api"
        else f"Lokal ({state.artifacts.bundle_source_label})"
    )
    render_page_header(
        title="Forecasting Mingguan — Konsinyasi Transmart",
        subtitle="Perkiraan kebutuhan produksi pekan Rabu–Selasa khusus Konsinyasi Transmart.",
        active_period=f"Target: {target_window_label}",
        meta_summary=(
            f"Histori s/d {last_obs_str} (Origin {origin_str}) · "
            f"{mode_badge} · {inf_result['model_name']} v{inf_result['model_version']}"
        ),
    )

    if inf_result["api_error"]:
        st.warning(
            f"Layanan Live FastAPI gagal ({inf_result['api_error']}); dialihkan ke bundle lokal `.joblib`."
        )

    df_pred_filtered = apply_forecast_filters(
        inf_result["df_predictions"],
        selected_categories=state.selected_categories,
        selected_skus=state.selected_skus,
    )
    if df_pred_filtered.empty:
        st.warning(
            "Tidak ada SKU pada kombinasi filter saat ini. Klik **Reset Filter** di sidebar."
        )
        return

    pulse = compute_forecast_pulse(df_pred_filtered, state.artifacts)
    _render_kpi_row(pulse, target_window_label)

    df_backtest = compute_forecast_backtest(
        state.artifacts.df_panel, state.artifacts.bundle, state.artifacts.df_products
    )

    tab1, tab2, tab3 = st.tabs(
        [
            "Prediksi & Simulasi",
            "Histori & Akurasi",
            "Evaluasi Model",
        ]
    )
    with tab1:
        _render_tab_predictions_and_whatif(state, df_pred_filtered, target_window_label)
    with tab2:
        _render_tab_backtest(state, df_backtest)
    with tab3:
        _render_tab_benchmark(state.artifacts)

    cards = generate_forecast_insights(pulse, df_pred_filtered, state.artifacts)
    render_insight_cards(cards, columns=3)

    with st.expander("Catatan Metodologi & Keterbatasan Forecasting", icon=":material/info:", expanded=False):
        for note in FORECAST_LIMITATIONS_NOTES:
            st.markdown(f"- {note}")
