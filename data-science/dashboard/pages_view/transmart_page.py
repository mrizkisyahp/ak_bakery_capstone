from __future__ import annotations

import pandas as pd
import streamlit as st

from components.sidebar import SidebarState
from components.theme import format_idr, format_int, format_pct
from components.transmart_charts import (
    build_branch_performance_chart,
    build_branch_product_heatmap,
    build_branch_top_products_chart,
    build_branch_weekly_chart,
    build_category_share_chart,
    build_diverging_trend_chart,
    build_dumbbell_volume_chart,
    build_pareto_chart,
    build_product_branch_chart,
    build_product_weekly_chart,
    build_pulse_timeline_chart,
    build_quadrant_scatter_chart,
    build_quadrant_summary_chart,
    build_top_bottom_profit_chart,
)
from services.insights import DATA_LIMITATIONS_NOTES, generate_quick_action_insights
from services.transmart_metrics import (
    QUADRANT_LABELS,
    apply_global_filters,
    compute_branch_drilldown,
    compute_branch_performance,
    compute_gross_profit,
    compute_pareto,
    compute_product_drilldown,
    compute_pulse_kpis,
    compute_pulse_timeline,
    compute_weekly_trend,
)


def _df_to_csv_bytes(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode("utf-8-sig")


def _render_pulse_section(
    df_filtered: pd.DataFrame,
    df_catalog: pd.DataFrame,
    pareto_res: dict,
    trend_res: dict,
    profit_res: dict,
    branch_res: dict,
    pareto_threshold_pct: float,
    trend_threshold_pct: float,
) -> None:
    kpis = compute_pulse_kpis(df_filtered, df_catalog)

    col1, col2, col3, col4, col5 = st.columns(5)
    col1.metric(
        "Total Unit Terjual",
        f"{format_int(kpis['total_qty'])} unit",
        delta=f"{kpis['active_products']} dari {kpis['catalog_products']} SKU aktif",
        delta_color="off",
    )
    col2.metric(
        "Total Omzet Bersih",
        format_idr(kpis["total_revenue"]),
        delta="Harga bersih diterima dari Transmart",
        delta_color="off",
    )
    col3.metric(
        "Estimasi Laba Kotor",
        format_idr(kpis["est_gross_profit"]),
        delta=f"Est. margin {format_pct(kpis['est_margin_pct'])} • HPP tetap",
        delta_color="off",
    )
    if kpis["trend_window_valid"]:
        col4.metric(
            "Perubahan 4 Pekan Terakhir",
            format_pct(kpis["trend_pct_change"], signed=True),
            delta=f"{format_int(kpis['trend_last_qty'])} vs {format_int(kpis['trend_prev_qty'])} unit",
            delta_color="normal" if (kpis["trend_pct_change"] or 0) >= 0 else "inverse",
        )
    else:
        col4.metric(
            "Perubahan 4 Pekan Terakhir",
            "-",
            delta="Rentang filter < 56 hari",
            delta_color="off",
        )
    col5.metric(
        "Cabang Paling Produktif",
        kpis["top_branch_name"],
        delta=f"{kpis['top_branch_avg_qty']:.1f}".replace(".", ",") + f" unit/pkn • {kpis['active_branches']} cabang",
        delta_color="off",
    )

    st.divider()
    ctrl_l, ctrl_r = st.columns(2)
    granularity_label = ctrl_l.radio(
        "Granularitas Timeline",
        options=["Mingguan (W-TUE)", "Bulanan"],
        horizontal=True,
        key="pulse_granularity",
    )
    metric_label = ctrl_r.radio(
        "Metrik Timeline",
        options=["Kuantitas (Unit)", "Omzet Bersih (Rp)"],
        horizontal=True,
        key="pulse_metric",
    )
    gran_code = "M" if granularity_label == "Bulanan" else "W-TUE"
    metric_code = "revenue" if metric_label.startswith("Omzet") else "qty"

    df_timeline = compute_pulse_timeline(df_filtered, granularity=gran_code)
    st.plotly_chart(
        build_pulse_timeline_chart(df_timeline, metric=metric_code, granularity=gran_code),
        width="stretch",
        theme=None,
    )

    st.subheader(":material/bolt: Sorotan Aksi Cepat")
    insights = generate_quick_action_insights(
        pareto_res=pareto_res,
        trend_res=trend_res,
        profit_res=profit_res,
        branch_res=branch_res,
        pareto_threshold_pct=pareto_threshold_pct,
        trend_threshold_pct=trend_threshold_pct,
    )
    row_top = st.columns(2)
    row_bot = st.columns(2)
    slots = [row_top[0], row_top[1], row_bot[0], row_bot[1]]
    for slot, item in zip(slots, insights):
        with slot:
            st.markdown(f"**{item['title']}** · `{item['badge']}`\n\n{item['detail']}")


def _render_tab_pareto(df_filtered: pd.DataFrame) -> None:
    st.subheader("Prioritas Produksi — Analisis Pareto Kuantitas (A1)")
    c1, c2 = st.columns([1, 2])
    top_n_choice = c1.selectbox(
        "Jumlah produk pada grafik Pareto",
        options=["10", "15", "20", "Semua"],
        index=1,
        key="a1_top_n",
    )
    threshold_pct = c2.slider(
        "Ambang batas kumulatif (%)",
        min_value=70,
        max_value=90,
        value=80,
        step=5,
        key="a1_threshold_pct",
    )
    top_n = None if top_n_choice == "Semua" else int(top_n_choice)

    pareto_res = compute_pareto(df_filtered, threshold_pct=float(threshold_pct))
    df_pareto = pareto_res["df_pareto"]

    st.plotly_chart(
        build_pareto_chart(
            df_pareto,
            top_n=top_n,
            threshold_pct=float(threshold_pct),
            threshold_row=pareto_res["threshold_row"],
        ),
        width="stretch",
        theme=None,
    )

    col_cat, col_tbl = st.columns([1, 1])
    with col_cat:
        st.plotly_chart(
            build_category_share_chart(pareto_res["df_categories"]),
            width="stretch",
            theme=None,
        )
    with col_tbl:
        st.markdown("**Ringkasan Konsentrasi Pareto**")
        thr_rank = pareto_res["threshold_rank"]
        thr_row = pareto_res["threshold_row"]
        thr_desc = (
            f"Produk ke-{thr_rank} ({thr_row['product_id']} - {thr_row['product_name']}, {format_pct(thr_row['cumulative_pct'])})"
            if thr_row is not None
            else "-"
        )
        st.info(
            f"- **Total Kuantitas:** {format_int(pareto_res['total_qty'])} unit\n"
            f"- **Kontribusi Top 10:** {format_int(pareto_res['top10_qty'])} unit ({format_pct(pareto_res['top10_share_pct'])})\n"
            f"- **Titik Tembus {threshold_pct}%:** {thr_desc}"
        )

    st.divider()
    st.markdown("**Drill-down Konsistensi & Sebaran Cabang per Produk**")
    if not df_pareto.empty:
        prod_options = [f"{r['product_id']} · {r['product_name']}" for _, r in df_pareto.iterrows()]
        selected_label = st.selectbox(
            "Pilih 1 produk untuk melihat riwayat mingguan dan sebaran cabangnya:",
            options=prod_options,
            index=0,
            key="a1_drill_product",
        )
        selected_pid = selected_label.split(" · ")[0]
        drill = compute_product_drilldown(df_filtered, selected_pid)
        d1, d2 = st.columns(2)
        d1.plotly_chart(
            build_product_weekly_chart(drill["weekly"], selected_label),
            width="stretch",
            theme=None,
        )
        d2.plotly_chart(
            build_product_branch_chart(drill["by_branch"], selected_label),
            width="stretch",
            theme=None,
        )

    st.dataframe(df_pareto, width="stretch", hide_index=True)
    st.download_button(
        "Unduh Tabel Pareto A1 (CSV)",
        data=_df_to_csv_bytes(df_pareto),
        file_name="transmart_a1_pareto.csv",
        mime="text/csv",
        icon=":material/download:",
        width="stretch",
    )


def _render_tab_weekly_trend(df_filtered: pd.DataFrame) -> None:
    st.subheader("Penyesuaian Kuota Produksi — Perbandingan N Pekan (A2)")
    c1, c2, c3, c4 = st.columns([1.2, 1, 1.2, 1.4])
    threshold_pct = c1.slider(
        "Ambang perubahan (±X%)",
        min_value=10,
        max_value=50,
        value=25,
        step=5,
        key="a2_threshold_pct",
    )
    num_weeks = c2.selectbox(
        "Durasi jendela (pekan)",
        options=[2, 4, 6, 8],
        index=1,
        key="a2_num_weeks",
    )
    status_filter = c3.selectbox(
        "Filter status perubahan",
        options=["Semua", "Naik Signifikan", "Turun Signifikan", "Stabil"],
        index=0,
        key="a2_status_filter",
    )
    hide_small = c4.checkbox(
        "Sembunyikan volume kecil (< 10 unit / 2 jendela)",
        value=False,
        key="a2_hide_small",
    )

    trend_res = compute_weekly_trend(
        df_filtered,
        num_weeks=int(num_weeks),
        threshold_pct=float(threshold_pct),
        min_combined_qty=10 if hide_small else 0,
    )

    if not trend_res["is_window_valid"]:
        st.warning(
            f"Rentang tanggal aktif hanya mencakup **{trend_res['available_span_days']} hari**, "
            f"sedangkan perbandingan {num_weeks} pekan vs {num_weeks} pekan membutuhkan minimal "
            f"**{trend_res['required_span_days']} hari**. Perlebar rentang tanggal di sidebar atau "
            "turunkan durasi jendela ke **2 pekan**."
        )

    df_comp = trend_res["df_compared"]
    if status_filter != "Semua" and not df_comp.empty:
        df_comp = df_comp[df_comp["trend_status"] == status_filter].reset_index(drop=True)

    left_ch, right_ch = st.columns(2)
    left_ch.plotly_chart(
        build_diverging_trend_chart(df_comp, threshold_pct=float(threshold_pct)),
        width="stretch",
        theme=None,
    )
    right_ch.plotly_chart(
        build_dumbbell_volume_chart(df_comp, num_weeks=int(num_weeks)),
        width="stretch",
        theme=None,
    )

    p1, p2 = st.columns(2)
    with p1:
        st.markdown("**Produk Baru Muncul (Basis Periode Sebelum = 0)**")
        df_new = trend_res["df_new_products"]
        if df_new.empty:
            st.caption("Tidak ada produk baru muncul pada jendela perbandingan ini.")
        else:
            st.dataframe(
                df_new[["product_id", "product_name", "category_name", "qty_last_4w", "avg_weekly_last", "action_label"]],
                width="stretch",
                hide_index=True,
            )
    with p2:
        st.markdown("**Ringkasan Produk Non-Aktif di Jendela Ini**")
        st.info(
            f"- **Produk non-aktif:** {trend_res['inactive_count']} SKU tidak terjual pada "
            f"{num_weeks * 2} pekan terakhir.\n"
            f"- **Termasuk kategori musiman (`cookies`/`hampers`):** {trend_res['inactive_seasonal_count']} SKU."
        )

    df_export = trend_res["df_active"]
    st.dataframe(df_export, width="stretch", hide_index=True)
    st.download_button(
        "Unduh Tabel Momentum Mingguan A2 (CSV)",
        data=_df_to_csv_bytes(df_export),
        file_name="transmart_a2_momentum.csv",
        mime="text/csv",
        icon=":material/download:",
        width="stretch",
    )


def _render_tab_profit(df_filtered: pd.DataFrame, df_catalog: pd.DataFrame) -> None:
    st.subheader("Estimasi Laba Kotor & Peta Kelayakan Produk (C2)")
    c1, c2, c3 = st.columns([1.4, 1.2, 1])
    quad_filter = c1.selectbox(
        "Filter kuadran kelayakan",
        options=["Semua Kuadran", *QUADRANT_LABELS],
        index=0,
        key="c2_quadrant_filter",
    )
    sort_options = {
        "Est. Laba Kotor Total": "est_total_gross_profit",
        "Est. Margin/Unit": "est_unit_gross_profit",
        "Margin (%)": "margin_pct",
    }
    sort_label = c2.selectbox(
        "Urutkan peringkat berdasarkan",
        options=list(sort_options.keys()),
        index=0,
        key="c2_sort_metric",
    )
    scale_label = c3.radio(
        "Skala sumbu kuadran",
        options=["Log-Log Simetris", "Linear"],
        horizontal=True,
        key="c2_scale_mode",
    )

    profit_res = compute_gross_profit(df_filtered, df_catalog)
    df_profit_all = profit_res["df_profit"]
    df_profit_view = (
        df_profit_all
        if quad_filter == "Semua Kuadran"
        else df_profit_all[df_profit_all["quadrant"] == quad_filter].reset_index(drop=True)
    )

    fig_scatter, fell_back = build_quadrant_scatter_chart(
        df_profit_view,
        median_qty=profit_res["median_qty"],
        median_unit_margin=profit_res["median_unit_margin"],
        use_log_scale=(scale_label == "Log-Log Simetris"),
    )
    if fell_back:
        st.warning(
            "Terdapat produk dengan kuantitas atau estimasi margin/unit <= 0 sehingga skala sumbu "
            "otomatis dialihkan ke Linear."
        )
    st.plotly_chart(fig_scatter, width="stretch", theme=None)

    st.plotly_chart(
        build_top_bottom_profit_chart(df_profit_view, sort_col=sort_options[sort_label]),
        width="stretch",
        theme=None,
    )
    st.plotly_chart(
        build_quadrant_summary_chart(profit_res["df_quadrant_summary"]),
        width="stretch",
        theme=None,
    )

    with st.expander(
        "Audit Transparansi: 2 SKU Beda Harga & Produk Katalog Belum Terjual",
        icon=":material/fact_check:",
    ):
        st.markdown(
            f"- **Total Estimasi Laba Kotor (harga terbaru):** {format_idr(profit_res['total_est_profit'])}\n"
            f"- **Total Laba Kotor Historis (aktual transaksi):** {format_idr(profit_res['total_hist_profit'])}\n"
            f"- **Selisih:** {format_idr(profit_res['diff_vs_historical'])}"
        )
        if not profit_res["df_price_reconciliation"].empty:
            st.markdown("**SKU dengan > 1 Tingkat Harga Bersih:**")
            st.dataframe(
                profit_res["df_price_reconciliation"][
                    [
                        "product_id",
                        "product_name",
                        "total_qty",
                        "latest_unit_price",
                        "unit_hpp",
                        "est_total_gross_profit",
                        "historical_gross_profit",
                        "diff_vs_historical",
                    ]
                ],
                width="stretch",
                hide_index=True,
            )
        st.markdown(
            f"**Produk Katalog Belum Terjual pada Cakupan Ini ({len(profit_res['df_unsold_catalog'])} SKU):**"
        )
        if not profit_res["df_unsold_catalog"].empty:
            st.dataframe(profit_res["df_unsold_catalog"], width="stretch", hide_index=True)

    st.dataframe(df_profit_view, width="stretch", hide_index=True)
    st.download_button(
        "Unduh Tabel Estimasi Laba Kotor C2 (CSV)",
        data=_df_to_csv_bytes(df_profit_view),
        file_name="transmart_c2_estimasi_laba.csv",
        mime="text/csv",
        icon=":material/download:",
        width="stretch",
    )


def _render_tab_branches(df_filtered: pd.DataFrame) -> None:
    st.subheader("Performa Cabang per Pekan Aktif & Alokasi Produk (A3)")
    include_short = st.checkbox(
        "Sertakan sampel pendek (< 10 pkn aktif)",
        value=True,
        key="a3_include_short",
    )
    top_n_state = int(st.session_state.get("a3_top_n", 5))

    branch_res = compute_branch_performance(
        df_filtered,
        min_active_weeks=10,
        top_n=top_n_state,
        include_short_sample=include_short,
    )
    df_branches = branch_res["df_branches"]

    st.plotly_chart(
        build_branch_performance_chart(df_branches, min_active_weeks=10),
        width="stretch",
        theme=None,
    )

    if len(df_branches) < 2:
        st.info("Pilih minimal 2 cabang di sidebar untuk membandingkan pola bauran produk antarcabang.")
    else:
        st.plotly_chart(
            build_branch_product_heatmap(
                branch_res["df_heatmap_matrix"],
                branch_res["df_heatmap_qty_matrix"],
            ),
            width="stretch",
            theme=None,
        )

    st.divider()
    st.markdown("**Drill-down Alokasi Produk & Aktivitas Mingguan per Cabang**")
    if not df_branches.empty:
        branch_names = df_branches["consignment_branch_name"].tolist()
        d1, d2 = st.columns([2, 1])
        selected_branch = d1.selectbox(
            "Pilih 1 cabang Transmart:",
            options=branch_names,
            index=0,
            key="a3_drill_branch",
        )
        top_n = d2.selectbox(
            "Jumlah Top N produk per cabang",
            options=[3, 5, 10],
            index=1,
            key="a3_top_n",
        )
        drill = compute_branch_drilldown(df_filtered, selected_branch, top_n=int(top_n))
        b1, b2 = st.columns(2)
        b1.plotly_chart(
            build_branch_top_products_chart(drill["top_products"], selected_branch),
            width="stretch",
            theme=None,
        )
        b2.plotly_chart(
            build_branch_weekly_chart(drill["weekly"], selected_branch),
            width="stretch",
            theme=None,
        )

    st.dataframe(df_branches, width="stretch", hide_index=True)
    st.download_button(
        "Unduh Ringkasan Performa Cabang A3 (CSV)",
        data=_df_to_csv_bytes(df_branches),
        file_name="transmart_a3_cabang.csv",
        mime="text/csv",
        icon=":material/download:",
        width="stretch",
    )


def render_transmart_page(state: SidebarState) -> None:
    """Render the full Analysis 02 Transmart dashboard page."""
    st.title(":material/analytics: Dashboard Analitik Konsinyasi Transmart")

    if state.upload_error:
        st.error(
            f"File CSV unggahan ditolak: {state.upload_error} "
            "Dashboard otomatis kembali menggunakan dataset lokal default."
        )

    df_filtered = apply_global_filters(
        state.dataset.df_transmart,
        date_range=state.date_range,
        branches=state.selected_branches,
        category_mode=state.category_mode,
        selected_categories=state.selected_categories,
    )

    start_str = state.date_range[0].strftime("%d %b %Y")
    end_str = state.date_range[1].strftime("%d %b %Y")
    st.caption(
        f"Periode aktif: **{start_str} – {end_str}** • "
        f"**{format_int(len(df_filtered))} baris • {format_int(df_filtered['sale_id'].nunique() if not df_filtered.empty else 0)} transaksi** • "
        f"Sumber: **{state.dataset.source_label}** • "
        "Catatan: seluruh angka profit berstatus **estimasi laba kotor**."
    )

    if df_filtered.empty:
        st.info(
            "Tidak ada transaksi yang cocok dengan kombinasi filter saat ini. "
            "Klik **Reset Semua Filter** di sidebar untuk kembali ke data penuh."
        )
        return

    pareto_thr = float(st.session_state.get("a1_threshold_pct", 80))
    trend_thr = float(st.session_state.get("a2_threshold_pct", 25))
    trend_weeks = int(st.session_state.get("a2_num_weeks", 4))
    include_short = bool(st.session_state.get("a3_include_short", True))
    top_n_branch = int(st.session_state.get("a3_top_n", 5))

    pareto_pulse = compute_pareto(df_filtered, threshold_pct=pareto_thr)
    trend_pulse = compute_weekly_trend(df_filtered, num_weeks=trend_weeks, threshold_pct=trend_thr)
    profit_pulse = compute_gross_profit(df_filtered, state.dataset.df_catalog_products)
    branch_pulse = compute_branch_performance(
        df_filtered, min_active_weeks=10, top_n=top_n_branch, include_short_sample=include_short
    )

    _render_pulse_section(
        df_filtered=df_filtered,
        df_catalog=state.dataset.df_catalog_products,
        pareto_res=pareto_pulse,
        trend_res=trend_pulse,
        profit_res=profit_pulse,
        branch_res=branch_pulse,
        pareto_threshold_pct=pareto_thr,
        trend_threshold_pct=trend_thr,
    )

    st.divider()
    tab1, tab2, tab3, tab4 = st.tabs(
        [
            "1. Prioritas Produksi (A1)",
            "2. Kuota 4 Pekan (A2)",
            "3. Estimasi Laba & Kuadran (C2)",
            "4. Performa & Cabang (A3)",
        ]
    )
    with tab1:
        _render_tab_pareto(df_filtered)
    with tab2:
        _render_tab_weekly_trend(df_filtered)
    with tab3:
        _render_tab_profit(df_filtered, state.dataset.df_catalog_products)
    with tab4:
        _render_tab_branches(df_filtered)

    st.divider()
    with st.expander("Catatan Metodologi & Keterbatasan Data", icon=":material/info:"):
        for idx, note in enumerate(DATA_LIMITATIONS_NOTES, start=1):
            st.markdown(f"{idx}. {note}")
