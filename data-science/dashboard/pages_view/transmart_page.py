from __future__ import annotations

import pandas as pd
import streamlit as st

from components.sidebar import SidebarState
from components.theme import format_idr, format_int, format_pct
from components.ui_shell import (
    render_insight_cards,
    render_page_header,
    render_section_header,
)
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


def _prepare_table_view(df: pd.DataFrame, column_map: dict[str, str]) -> pd.DataFrame:
    """Select and rename DataFrame columns in display order with clear Indonesian labels."""
    cols = [col for col in column_map if col in df.columns]
    return df[cols].rename(columns=column_map)


def _render_kpi_row(
    df_filtered: pd.DataFrame,
    df_catalog: pd.DataFrame,
) -> None:
    kpis = compute_pulse_kpis(df_filtered, df_catalog)

    col1, col2, col3, col4, col5 = st.columns(5)
    col1.metric(
        "Total Unit Terjual",
        f"{format_int(kpis['total_qty'])} unit",
        delta=f"{kpis['active_products']}/{kpis['catalog_products']} SKU aktif",
        delta_color="off",
        help="Jumlah seluruh unit roti konsinyasi Transmart yang terjual pada filter aktif.",
    )
    col2.metric(
        "Total Omzet Bersih",
        format_idr(kpis["total_revenue"]),
        delta="Net Transmart",
        delta_color="off",
        help="Pendapatan bersih konsinyasi Transmart setelah potongan pihak mitra pada filter aktif.",
    )
    col3.metric(
        "Estimasi Laba Kotor",
        format_idr(kpis["est_gross_profit"]),
        delta=f"Margin {format_pct(kpis['est_margin_pct'])}",
        delta_color="off",
        help="Dihitung dari Omzet Bersih dikurangi HPP tetap produk pada katalog aktif.",
    )
    if kpis["trend_window_valid"]:
        col4.metric(
            "Perubahan 4 Pekan",
            format_pct(kpis["trend_pct_change"], signed=True),
            delta=f"{format_int(kpis['trend_last_qty'])} vs {format_int(kpis['trend_prev_qty'])} unit",
            delta_color="normal" if (kpis["trend_pct_change"] or 0) >= 0 else "inverse",
            help="Membandingkan total unit 4 pekan terakhir terhadap 4 pekan sebelumnya.",
        )
    else:
        col4.metric(
            "Perubahan 4 Pekan",
            "-",
            delta="Filter < 56 hari",
            delta_color="off",
            help="Membutuhkan rentang filter minimal 56 hari untuk membandingkan 4 pekan vs 4 pekan sebelumnya.",
        )
    col5.metric(
        "Cabang Terproduktif",
        kpis["top_branch_name"],
        delta=f"{kpis['top_branch_avg_qty']:.1f}".replace(".", ",") + f" unit/pkn · {kpis['active_branches']} cab.",
        delta_color="off",
        help="Cabang dengan rata-rata penjualan unit tertinggi per pekan aktif.",
    )


def _render_tab_pulse(df_filtered: pd.DataFrame) -> None:
    with st.container(border=True):
        ctrl_l, ctrl_r = st.columns(2)
        granularity_label = ctrl_l.radio(
            "Granularitas",
            options=["Mingguan (W-TUE)", "Bulanan"],
            horizontal=True,
            key="pulse_granularity",
        )
        metric_label = ctrl_r.radio(
            "Metrik",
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


def _render_tab_pareto(df_filtered: pd.DataFrame) -> None:
    with st.container(border=True):
        c1, c2 = st.columns([1, 2])
        top_n_choice = c1.selectbox(
            "Tampilkan",
            options=["10", "15", "20", "Semua"],
            index=1,
            key="a1_top_n",
        )
        threshold_pct = c2.slider(
            "Batas Pareto (%)",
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

    with st.container(border=True):
        st.plotly_chart(
            build_category_share_chart(pareto_res["df_categories"]),
            width="stretch",
            theme=None,
        )
        thr_rank = pareto_res["threshold_rank"]
        thr_row = pareto_res["threshold_row"]
        thr_desc = (
            f"Produk ke-{thr_rank} ({thr_row['product_name']}, {format_pct(thr_row['cumulative_pct'])})"
            if thr_row is not None
            else "-"
        )
        st.caption(
            f"Total: **{format_int(pareto_res['total_qty'])} unit** · "
            f"Top 10: **{format_pct(pareto_res['top10_share_pct'])}** · "
            f"Titik tembus {threshold_pct}%: **{thr_desc}**"
        )

    if not df_pareto.empty:
        with st.container(border=True):
            prod_options = [f"{r['product_id']} · {r['product_name']}" for _, r in df_pareto.iterrows()]
            selected_label = st.selectbox(
                "Pilih Produk",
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

    with st.expander("Lihat Tabel Pareto & Unduh CSV", expanded=False):
        pareto_view = _prepare_table_view(
            df_pareto,
            {
                "rank": "Peringkat",
                "product_id": "Kode Produk",
                "product_name": "Nama Produk",
                "category_name": "Kategori",
                "total_qty": "Total Unit",
                "total_revenue": "Omzet Bersih (Rp)",
                "qty_share_pct": "Porsi Unit (%)",
                "cumulative_pct": "Kumulatif (%)",
                "in_top_10": "Masuk Top 10",
                "within_threshold": f"Masuk Batas {int(threshold_pct)}%",
            },
        )
        st.dataframe(
            pareto_view,
            width="stretch",
            hide_index=True,
            column_config={
                "Omzet Bersih (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Porsi Unit (%)": st.column_config.NumberColumn(format="%.1f%%"),
                "Kumulatif (%)": st.column_config.NumberColumn(format="%.1f%%"),
            },
        )
        st.download_button(
            "Unduh Tabel Pareto Produk (CSV)",
            data=_df_to_csv_bytes(pareto_view),
            file_name="transmart_a1_pareto.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )


def _render_tab_weekly_trend(df_filtered: pd.DataFrame) -> None:
    with st.container(border=True):
        c1, c2, c3, c4 = st.columns([1.2, 1, 1.2, 1.1])
        threshold_pct = c1.slider(
            "Ambang (±%)",
            min_value=10,
            max_value=50,
            value=25,
            step=5,
            key="a2_threshold_pct",
        )
        num_weeks = c2.selectbox(
            "Jendela (Pkn)",
            options=[2, 4, 6, 8],
            index=1,
            key="a2_num_weeks",
        )
        status_filter = c3.selectbox(
            "Status",
            options=["Semua", "Naik Signifikan", "Turun Signifikan", "Stabil"],
            index=0,
            key="a2_status_filter",
        )
        hide_small = c4.checkbox(
            "Volume >= 10",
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
                f"Rentang aktif **{trend_res['available_span_days']} hari** (< minimal **{trend_res['required_span_days']} hari**). "
                "Perlebar tanggal di sidebar atau pilih jendela **2 pekan**."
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

    with st.expander("Produk Baru, Non-Aktif & Tabel Momentum (CSV)", expanded=False):
        p1, p2 = st.columns(2)
        with p1:
            st.markdown("**Produk Baru Muncul (Periode Sebelum = 0)**")
            df_new = trend_res["df_new_products"]
            if df_new.empty:
                st.caption("Tidak ada produk baru muncul pada jendela ini.")
            else:
                new_view = _prepare_table_view(
                    df_new,
                    {
                        "product_id": "Kode Produk",
                        "product_name": "Nama Produk",
                        "category_name": "Kategori",
                        "qty_last_4w": f"Unit {int(num_weeks)} Pekan Terakhir",
                        "avg_weekly_last": "Rata-rata per Pekan",
                        "action_label": "Rekomendasi Aksi",
                    },
                )
                st.dataframe(
                    new_view,
                    width="stretch",
                    hide_index=True,
                    column_config={
                        "Rata-rata per Pekan": st.column_config.NumberColumn(format="%.1f"),
                    },
                )
        with p2:
            st.markdown("**Ringkasan Produk Non-Aktif**")
            st.caption(
                f"Non-aktif: **{trend_res['inactive_count']} SKU** pada {num_weeks * 2} pekan terakhir "
                f"(termasuk musiman: **{trend_res['inactive_seasonal_count']} SKU**)."
            )

        momentum_view = _prepare_table_view(
            trend_res["df_active"],
            {
                "product_id": "Kode Produk",
                "product_name": "Nama Produk",
                "category_name": "Kategori",
                "qty_prev_4w": f"Unit {int(num_weeks)} Pekan Lalu",
                "qty_last_4w": f"Unit {int(num_weeks)} Pekan Terakhir",
                "avg_weekly_prev": "Rata-rata per Pekan Lalu",
                "avg_weekly_last": "Rata-rata per Pekan Terakhir",
                "avg_weekly_diff": "Selisih per Pekan",
                "pct_change": "Perubahan (%)",
                "trend_status": "Status Tren",
                "action_label": "Rekomendasi Aksi",
            },
        )
        st.dataframe(
            momentum_view,
            width="stretch",
            hide_index=True,
            column_config={
                "Rata-rata per Pekan Lalu": st.column_config.NumberColumn(format="%.1f"),
                "Rata-rata per Pekan Terakhir": st.column_config.NumberColumn(format="%.1f"),
                "Selisih per Pekan": st.column_config.NumberColumn(format="%+.1f"),
                "Perubahan (%)": st.column_config.NumberColumn(format="%+.1f%%"),
            },
        )
        st.download_button(
            "Unduh Tabel Momentum Mingguan (CSV)",
            data=_df_to_csv_bytes(momentum_view),
            file_name="transmart_a2_momentum.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )


def _render_tab_profit(df_filtered: pd.DataFrame, df_catalog: pd.DataFrame) -> None:
    with st.container(border=True):
        c1, c2, c3 = st.columns([1.4, 1.2, 1])
        quad_filter = c1.selectbox(
            "Kuadran",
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
            "Urutkan",
            options=list(sort_options.keys()),
            index=0,
            key="c2_sort_metric",
        )
        scale_label = c3.radio(
            "Skala",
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
                "Terdapat produk dengan kuantitas atau margin/unit <= 0; skala dialihkan ke Linear."
            )
        st.plotly_chart(fig_scatter, width="stretch", theme=None)

    with st.container(border=True):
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
        "Audit Harga & Produk Katalog Belum Terjual",
        icon=":material/fact_check:",
        expanded=False,
    ):
        st.markdown(
            f"- **Est. Laba Kotor (harga terbaru):** {format_idr(profit_res['total_est_profit'])}\n"
            f"- **Laba Kotor Historis (aktual):** {format_idr(profit_res['total_hist_profit'])}\n"
            f"- **Selisih:** {format_idr(profit_res['diff_vs_historical'])}"
        )
        if not profit_res["df_price_reconciliation"].empty:
            st.markdown("**Produk dengan > 1 Tingkat Harga Bersih:**")
            reconcile_view = _prepare_table_view(
                profit_res["df_price_reconciliation"],
                {
                    "product_id": "Kode Produk",
                    "product_name": "Nama Produk",
                    "total_qty": "Total Unit",
                    "latest_unit_price": "Harga Bersih Terbaru (Rp)",
                    "unit_hpp": "HPP per Unit (Rp)",
                    "est_total_gross_profit": "Est. Laba Kotor Terbaru (Rp)",
                    "historical_gross_profit": "Laba Kotor Historis (Rp)",
                    "diff_vs_historical": "Selisih vs Historis (Rp)",
                },
            )
            st.dataframe(
                reconcile_view,
                width="stretch",
                hide_index=True,
                column_config={
                    "Harga Bersih Terbaru (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "HPP per Unit (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Est. Laba Kotor Terbaru (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Laba Kotor Historis (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Selisih vs Historis (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                },
            )
        if not profit_res["df_unsold_catalog"].empty:
            st.markdown(
                f"**Katalog Belum Terjual ({len(profit_res['df_unsold_catalog'])} Produk):**"
            )
            unsold_view = _prepare_table_view(
                profit_res["df_unsold_catalog"],
                {
                    "product_id": "Kode Produk",
                    "product_name": "Nama Produk",
                    "category_name": "Kategori",
                    "price": "Harga Jual Katalog (Rp)",
                    "hpp": "HPP per Unit (Rp)",
                },
            )
            st.dataframe(
                unsold_view,
                width="stretch",
                hide_index=True,
                column_config={
                    "Harga Jual Katalog (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "HPP per Unit (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                },
            )

    with st.expander("Lihat Tabel Estimasi Laba & Unduh CSV", expanded=False):
        profit_display = _prepare_table_view(
            df_profit_view,
            {
                "product_id": "Kode Produk",
                "product_name": "Nama Produk",
                "category_name": "Kategori",
                "total_qty": "Total Unit",
                "latest_unit_price": "Harga Bersih Terbaru (Rp)",
                "unit_hpp": "HPP per Unit (Rp)",
                "historical_revenue": "Omzet Aktual (Rp)",
                "historical_hpp": "Total HPP (Rp)",
                "est_unit_gross_profit": "Est. Margin per Unit (Rp)",
                "margin_pct": "Margin (%)",
                "est_total_gross_profit": "Est. Laba Kotor (Rp)",
                "profit_share_pct": "Porsi Laba (%)",
                "historical_gross_profit": "Laba Kotor Historis (Rp)",
                "diff_vs_historical": "Selisih vs Historis (Rp)",
                "quadrant": "Kuadran Kelayakan",
            },
        )
        st.dataframe(
            profit_display,
            width="stretch",
            hide_index=True,
            column_config={
                "Harga Bersih Terbaru (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "HPP per Unit (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Omzet Aktual (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Total HPP (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Est. Margin per Unit (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Margin (%)": st.column_config.NumberColumn(format="%.1f%%"),
                "Est. Laba Kotor (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Porsi Laba (%)": st.column_config.NumberColumn(format="%.1f%%"),
                "Laba Kotor Historis (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Selisih vs Historis (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
            },
        )
        st.download_button(
            "Unduh Tabel Estimasi Laba Kotor (CSV)",
            data=_df_to_csv_bytes(profit_display),
            file_name="transmart_c2_estimasi_laba.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )


def _render_tab_branches(df_filtered: pd.DataFrame) -> None:
    with st.container(border=True):
        include_short = st.checkbox(
            "Sertakan sampel < 10 pkn",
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

    if not df_branches.empty:
        with st.container(border=True):
            branch_names = df_branches["consignment_branch_name"].tolist()
            d1, d2 = st.columns([2, 1])
            selected_branch = d1.selectbox(
                "Cabang",
                options=branch_names,
                index=0,
                key="a3_drill_branch",
            )
            top_n = d2.selectbox(
                "Top Produk",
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

    with st.expander("Lihat Tabel Performa Cabang & Unduh CSV", expanded=False):
        df_branches_fmt = df_branches.copy()
        for date_col in ("first_date", "last_date"):
            if date_col in df_branches_fmt.columns and not df_branches_fmt.empty:
                df_branches_fmt[date_col] = pd.to_datetime(
                    df_branches_fmt[date_col], errors="coerce"
                ).dt.strftime("%Y-%m-%d").fillna("-")

        branches_view = _prepare_table_view(
            df_branches_fmt,
            {
                "branch_rank": "Peringkat",
                "consignment_branch_name": "Nama Cabang",
                "city": "Kota",
                "active_weeks": "Pekan Aktif",
                "total_qty": "Total Unit",
                "total_revenue": "Omzet Bersih (Rp)",
                "avg_qty_per_active_week": "Rata-rata Unit per Pekan",
                "avg_revenue_per_active_week": "Rata-rata Omzet per Pekan (Rp)",
                "unique_products": "Jumlah Produk Terjual",
                "sample_status": "Status Sampel",
                "first_date": "Tanggal Awal",
                "last_date": "Tanggal Akhir",
                "span_days": "Rentang Hari",
                "branch_id": "Kode Cabang",
            },
        )
        st.dataframe(
            branches_view,
            width="stretch",
            hide_index=True,
            column_config={
                "Omzet Bersih (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Rata-rata Unit per Pekan": st.column_config.NumberColumn(format="%.1f"),
                "Rata-rata Omzet per Pekan (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
            },
        )
        st.download_button(
            "Unduh Ringkasan Performa Cabang (CSV)",
            data=_df_to_csv_bytes(branches_view),
            file_name="transmart_a3_cabang.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )


def render_transmart_page(state: SidebarState) -> None:
    """Render the Transmart consignment analytics page with clean FigCraft UX."""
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
    n_trx = int(df_filtered["sale_id"].nunique()) if not df_filtered.empty else 0
    render_page_header(
        title="Konsinyasi Transmart",
        subtitle="Ringkasan penjualan, produk utama, tren kuota, dan performa cabang Transmart.",
        active_period=f"{start_str} – {end_str}",
        meta_summary=f"{format_int(n_trx)} transaksi · {state.dataset.source_label} · Est. laba kotor (HPP tetap)",
    )

    if df_filtered.empty:
        st.info(
            "Tidak ada transaksi pada kombinasi filter saat ini. Klik **Reset Filter** di sidebar."
        )
        return

    pareto_thr = float(st.session_state.get("a1_threshold_pct", 80))
    trend_thr = float(st.session_state.get("a2_threshold_pct", 25))
    trend_weeks = int(st.session_state.get("a2_num_weeks", 4))
    include_short = bool(st.session_state.get("a3_include_short", True))
    top_n_branch = int(st.session_state.get("a3_top_n", 5))

    _render_kpi_row(df_filtered, state.dataset.df_catalog_products)

    tab_pulse, tab1, tab2, tab3, tab4 = st.tabs(
        [
            "Ringkasan Tren",
            "Pareto Produk",
            "Tren Kuota",
            "Estimasi Laba",
            "Performa Cabang",
        ]
    )
    with tab_pulse:
        _render_tab_pulse(df_filtered)
    with tab1:
        _render_tab_pareto(df_filtered)
    with tab2:
        _render_tab_weekly_trend(df_filtered)
    with tab3:
        _render_tab_profit(df_filtered, state.dataset.df_catalog_products)
    with tab4:
        _render_tab_branches(df_filtered)

    pareto_pulse = compute_pareto(df_filtered, threshold_pct=pareto_thr)
    trend_pulse = compute_weekly_trend(df_filtered, num_weeks=trend_weeks, threshold_pct=trend_thr)
    profit_pulse = compute_gross_profit(df_filtered, state.dataset.df_catalog_products)
    branch_pulse = compute_branch_performance(
        df_filtered, min_active_weeks=10, top_n=top_n_branch, include_short_sample=include_short
    )
    insights = generate_quick_action_insights(
        pareto_res=pareto_pulse,
        trend_res=trend_pulse,
        profit_res=profit_pulse,
        branch_res=branch_pulse,
        pareto_threshold_pct=pareto_thr,
        trend_threshold_pct=trend_thr,
    )
    render_insight_cards(insights, columns=2)

    with st.expander("Catatan Metodologi & Keterbatasan Data", icon=":material/info:", expanded=False):
        for idx, note in enumerate(DATA_LIMITATIONS_NOTES, start=1):
            st.markdown(f"{idx}. {note}")
