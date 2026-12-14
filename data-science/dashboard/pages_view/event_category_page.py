from __future__ import annotations

import pandas as pd
import streamlit as st

from components.event_category_charts import (
    build_category_qty_vs_omzet_chart,
    build_category_value_cumulative_chart,
    build_channel_category_mix_chart,
    build_event_daily_timeline_chart,
    build_event_efficiency_scatter_chart,
    build_event_product_heatmap_chart,
    build_event_ranking_chart,
    build_event_top_products_drilldown_chart,
    build_overall_event_top_products_chart,
)
from components.sidebar import SidebarEventState
from components.theme import format_idr, format_int, format_pct
from components.ui_shell import (
    render_insight_cards,
    render_page_header,
    render_section_header,
)
from services.event_category_insights import (
    EVENT_CATEGORY_LIMITATIONS_NOTES,
    generate_event_category_insights,
)
from services.event_category_metrics import (
    apply_event_category_filters,
    compute_category_contribution,
    compute_event_category_pulse,
    compute_event_daily_timeline,
    compute_event_performance,
    compute_event_top_products,
)


def _df_to_csv_bytes(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode("utf-8-sig")


def _render_kpi_row(kpis: dict) -> None:

    c1, c2, c3, c4, c5 = st.columns(5)
    c1.metric(
        "Total Unit",
        f"{format_int(kpis['total_qty'])} unit",
        delta=f"Mitra {format_pct(kpis['mitra_qty_share_pct'])} · Event {format_pct(kpis['event_qty_share_pct'])}",
        delta_color="off",
        help="Total unit terjual dari seluruh kanal aktif pada rentang tanggal terpilih.",
    )
    c2.metric(
        "Total Omzet Aktual",
        format_idr(kpis["total_omzet"]),
        delta=f"Mitra {format_pct(kpis['mitra_omzet_share_pct'])} · Event {format_pct(kpis['event_omzet_share_pct'])}",
        delta_color="off",
        help="Total nilai penjualan aktual lintas kanal pada filter aktif.",
    )
    if kpis["event_count"] > 0:
        best_caption = (
            f"{format_idr(kpis['best_event_omzet_day'])}/hr ({kpis['best_event_trx_days']} hr)"
        )
        if kpis["most_reliable_event_name"] not in ("-", kpis["best_event_name"]):
            best_caption += f" · Stabil: {kpis['most_reliable_event_name']}"
        c3.metric(
            "Event Terbaik / Hari",
            kpis["best_event_name"],
            delta=best_caption,
            delta_color="off",
            help="Event dengan rata-rata omzet tertinggi per hari transaksi aktual.",
        )
        c4.metric(
            "Total Penjualan Event",
            format_idr(kpis["event_total_omzet"]),
            delta=f"{format_int(kpis['event_total_qty'])} unit · {kpis['event_count']} event",
            delta_color="off",
            help="Akumulasi omzet dan unit terjual khusus dari seluruh kegiatan bazar/event aktif.",
        )
    else:
        c3.metric(
            "Event Terbaik / Hari",
            "-",
            delta="Tidak ada transaksi",
            delta_color="off",
            help="Event dengan rata-rata omzet tertinggi per hari transaksi aktual.",
        )
        c4.metric(
            "Total Penjualan Event",
            "Rp 0",
            delta="0 unit · 0 event",
            delta_color="off",
            help="Akumulasi omzet dan unit terjual khusus dari seluruh kegiatan bazar/event aktif.",
        )

    c5.metric(
        "Kategori Teratas",
        kpis["top_category_name"],
        delta=f"{format_pct(kpis['top_category_qty_pct'])} qty · {format_pct(kpis['top_category_omzet_pct'])} omzet",
        delta_color="off",
        help="Kategori produk dengan kontribusi omzet terbesar pada filter aktif.",
    )


def _render_tab_event_performance(df_filtered: pd.DataFrame, state: SidebarEventState) -> None:
    has_raw_event = not df_filtered[df_filtered["channel_kind"] == "EVENT"].empty
    if not has_raw_event:
        st.info(
            "Tidak ada transaksi channel Event pada filter aktif. Sertakan channel **Event** di sidebar "
            "atau pilih preset **Periode Event (31 Agu – 30 Okt)**."
        )
        return

    with st.container(border=True):
        ctrl1, ctrl2, ctrl3 = st.columns([1.4, 1.4, 1.0])
        metric_label = ctrl1.radio(
            "Metrik",
            options=["Omzet / Hari (Rp)", "Unit / Hari", "Total Omzet (Rp)"],
            horizontal=True,
            key="ev_t1_metric",
        )
        basis_label = ctrl2.radio(
            "Basis Hari",
            options=["Hari Transaksi Aktual", "Hari Terjadwal"],
            horizontal=True,
            key="ev_t1_day_basis",
        )
        hide_tiny = ctrl3.checkbox(
            "Sembunyikan < 10 trx",
            value=False,
            key="ev_t1_hide_tiny",
        )

        metric_code = (
            "qty_day"
            if metric_label == "Unit / Hari"
            else ("omzet" if metric_label == "Total Omzet (Rp)" else "omzet_day")
        )
        day_basis = "scheduled" if basis_label == "Hari Terjadwal" else "transaction"

        ev_perf = compute_event_performance(
            df_filtered,
            state.dataset.df_event_periods,
            day_basis=day_basis,
            hide_tiny_sample=hide_tiny,
        )
        df_events = ev_perf["df_events"]
        if df_events.empty:
            st.info(
                "Semua event pada filter aktif memiliki < 10 transaksi. Nonaktifkan opsi "
                "'Sembunyikan < 10 trx' untuk menampilkannya."
            )
            return

        if day_basis == "scheduled":
            st.caption("Mode **Hari Terjadwal** membagi omzet terhadap total hari jadwal (`sched_days`).")

        st.plotly_chart(
            build_event_ranking_chart(df_events, metric=metric_code, day_basis=day_basis),
            width="stretch",
            theme=None,
        )

    with st.container(border=True):
        df_daily = compute_event_daily_timeline(
            df_filtered, allowed_events=df_events["event_name"].tolist()
        )
        col_l, col_r = st.columns(2)
        with col_l:
            st.plotly_chart(
                build_event_daily_timeline_chart(df_daily),
                width="stretch",
                theme=None,
            )
        with col_r:
            st.plotly_chart(
                build_event_efficiency_scatter_chart(df_events, day_basis=day_basis),
                width="stretch",
                theme=None,
            )

    with st.expander("Lihat Tabel Performa Event & Unduh CSV", expanded=False):
        display_ev = df_events.rename(
            columns={
                "event_name": "Event",
                "location": "Lokasi",
                "n_periods": "Periode",
                "n_trx": "Transaksi",
                "qty": "Total Unit",
                "omzet": "Total Omzet (Rp)",
                "sched_days": "Hari Terjadwal",
                "trx_days": "Hari Transaksi",
                "omzet_day": "Omzet per Hari (Rp)",
                "qty_day": "Unit per Hari",
                "avg_trx_value": "Rata-rata per Transaksi (Rp)",
                "reliability": "Keandalan Sampel",
            }
        )
        cols_show = [
            "Event",
            "Lokasi",
            "Periode",
            "Transaksi",
            "Total Unit",
            "Total Omzet (Rp)",
            "Hari Terjadwal",
            "Hari Transaksi",
            "Omzet per Hari (Rp)",
            "Unit per Hari",
            "Rata-rata per Transaksi (Rp)",
            "Keandalan Sampel",
        ]
        st.dataframe(
            display_ev[cols_show],
            width="stretch",
            hide_index=True,
            column_config={
                "Total Omzet (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Omzet per Hari (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Unit per Hari": st.column_config.NumberColumn(format="%.1f"),
                "Rata-rata per Transaksi (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
            },
        )
        st.download_button(
            label="Unduh Tabel Performa Event (CSV)",
            data=_df_to_csv_bytes(display_ev[cols_show]),
            file_name="performa_event_bazar_analisis_03.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )

    with st.expander("Rincian Periode Event (Hari Terjadwal vs Hari Transaksi)", expanded=False):
        df_per = ev_perf["df_periods_active"].copy()
        if not df_per.empty:
            df_per["starts_at"] = df_per["starts_at"].dt.strftime("%Y-%m-%d")
            df_per["ends_at"] = df_per["ends_at"].dt.strftime("%Y-%m-%d")
            per_view = df_per.rename(
                columns={
                    "event_name": "Event",
                    "starts_at": "Mulai",
                    "ends_at": "Selesai",
                    "location": "Lokasi",
                    "sched_days": "Hari Terjadwal",
                    "trx_days": "Hari Transaksi",
                    "n_trx": "Transaksi",
                    "qty": "Unit",
                    "omzet": "Omzet (Rp)",
                    "omzet_day": "Omzet per Hari Transaksi (Rp)",
                }
            )
            st.dataframe(
                per_view[
                    [
                        "Event",
                        "Mulai",
                        "Selesai",
                        "Lokasi",
                        "Hari Terjadwal",
                        "Hari Transaksi",
                        "Transaksi",
                        "Unit",
                        "Omzet (Rp)",
                        "Omzet per Hari Transaksi (Rp)",
                    ]
                ],
                width="stretch",
                hide_index=True,
                column_config={
                    "Omzet (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Omzet per Hari Transaksi (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                },
            )


def _render_tab_event_products(
    df_filtered: pd.DataFrame,
    event_default: dict,
) -> None:
    if not event_default["has_event_data"]:
        st.info(
            "Tidak ada data transaksi Event pada filter aktif. Sertakan channel **Event** di sidebar "
            "untuk melihat Top-3 produk per event."
        )
        return

    event_order = event_default["df_events"]["event_name"].tolist()
    tiny_events = set(event_default["tiny_sample_events"])

    with st.container(border=True):
        c1, c2, c3 = st.columns([1.6, 1.0, 1.3])
        selected_event = c1.selectbox(
            "Pilih Event",
            options=event_order,
            index=0,
            key="ev_t2_selected_event",
        )
        top_n = c2.selectbox(
            "Top Produk",
            options=[3, 5, 10],
            index=0,
            key="ev_t2_top_n",
        )
        include_tiny_hm = c3.checkbox(
            "Sertakan < 10 trx di Heatmap",
            value=True,
            key="ev_t2_include_tiny_heatmap",
        )

        top_res = compute_event_top_products(
            df_filtered,
            event_order=event_order,
            top_n=top_n,
            include_tiny_in_heatmap=include_tiny_hm,
            tiny_events=tiny_events,
        )

        selected_event_products = top_res["df_all_ranked"][
            top_res["df_all_ranked"]["event_name"] == selected_event
        ]
        col_l, col_r = st.columns(2)
        with col_l:
            st.plotly_chart(
                build_event_top_products_drilldown_chart(
                    selected_event_products, event_name=selected_event, top_n=top_n
                ),
                width="stretch",
                theme=None,
            )
        with col_r:
            st.plotly_chart(
                build_overall_event_top_products_chart(top_res["df_overall_top_products"], top_n=10),
                width="stretch",
                theme=None,
            )

    with st.container(border=True):
        hm_qty = top_res["df_heatmap_qty"]
        if len(hm_qty.index) >= 2:
            st.plotly_chart(
                build_event_product_heatmap_chart(hm_qty, top_res["df_heatmap_omzet"]),
                width="stretch",
                theme=None,
            )
        else:
            st.info(
                "Pilih minimal 2 event di sidebar untuk membandingkan pola produk pada heatmap."
            )

    with st.expander(f"Lihat Daftar Top-{top_n} Produk per Event & Unduh CSV", expanded=False):
        top_view = top_res["df_top_n"].rename(
            columns={
                "event_name": "Event",
                "rank": "Peringkat",
                "product_id": "Kode Produk",
                "product_name": "Nama Produk",
                "category_name": "Kategori",
                "qty": "Kuantitas (Unit)",
                "omzet": "Omzet Aktual (Rp)",
                "event_qty_share_pct": "Porsi Unit di Event (%)",
            }
        )
        st.dataframe(
            top_view,
            width="stretch",
            hide_index=True,
            column_config={
                "Omzet Aktual (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Porsi Unit di Event (%)": st.column_config.NumberColumn(format="%.1f%%"),
            },
        )
        st.download_button(
            label=f"Unduh Tabel Top-{top_n} Produk Event (CSV)",
            data=_df_to_csv_bytes(top_view),
            file_name=f"top_{top_n}_produk_event_analisis_03.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )


def _render_tab_category_channel(df_filtered: pd.DataFrame, state: SidebarEventState) -> None:
    with st.container(border=True):
        c1, c2, c3 = st.columns([1.4, 1.4, 1.0])
        sort_label = c1.radio(
            "Urutkan",
            options=["Kontribusi Omzet (%)", "Kontribusi Kuantitas (%)", "Rata-Rata Omzet/Unit (Rp)"],
            horizontal=True,
            key="ev_t3_sort_by",
        )
        ch_metric_label = c2.radio(
            "Perbandingan Kanal",
            options=["Komposisi Omzet (%)", "Komposisi Kuantitas (%)", "Nilai Absolut (Rp)"],
            horizontal=True,
            key="ev_t3_channel_metric",
        )
        include_zero = c3.checkbox(
            "Tampilkan kategori 0",
            value=True,
            key="ev_t3_include_zero",
        )

        sort_code = (
            "qty"
            if sort_label == "Kontribusi Kuantitas (%)"
            else ("avg_unit_price" if sort_label == "Rata-Rata Omzet/Unit (Rp)" else "omzet")
        )
        cat_res = compute_category_contribution(
            df_filtered,
            state.dataset.df_categories,
            include_zero_categories=include_zero,
            sort_by=sort_code,
        )
        df_cat = cat_res["df_categories_stat"]

        st.plotly_chart(
            build_category_qty_vs_omzet_chart(df_cat),
            width="stretch",
            theme=None,
        )

    with st.container(border=True):
        active_channels = cat_res["active_channels"]
        if len(active_channels) >= 2:
            if ch_metric_label == "Komposisi Kuantitas (%)":
                ch_matrix = cat_res["df_channel_qty_pct"]
                ch_mode = "qty_pct"
            elif ch_metric_label == "Nilai Absolut (Rp)":
                ch_matrix = cat_res["df_channel_omzet_abs"]
                ch_mode = "omzet_abs"
            else:
                ch_matrix = cat_res["df_channel_omzet_pct"]
                ch_mode = "omzet_pct"

            st.plotly_chart(
                build_channel_category_mix_chart(ch_matrix, metric_mode=ch_mode),
                width="stretch",
                theme=None,
            )
        else:
            st.info(
                "Pilih minimal 2 channel di sidebar (Mitra Bisnis & Event) untuk membandingkan komposisi "
                "kategori antarchannel."
            )

        st.plotly_chart(
            build_category_value_cumulative_chart(df_cat),
            width="stretch",
            theme=None,
        )

    with st.expander("Lihat Tabel Kontribusi Kategori & Unduh CSV", expanded=False):
        table_df = df_cat.copy()
        ch_omz_pct = cat_res["df_channel_omzet_pct"]
        for ch_name in ("Mitra Bisnis", "Event"):
            if ch_name in ch_omz_pct.columns:
                table_df[f"{ch_name} (% Omzet)"] = (
                    table_df["category_name"].map(ch_omz_pct[ch_name]).fillna(0.0).round(1)
                )

        display_cat = table_df.rename(
            columns={
                "category_name": "Kategori",
                "qty": "Kuantitas (Unit)",
                "qty_pct": "Porsi Unit (%)",
                "omzet": "Omzet Aktual (Rp)",
                "omzet_pct": "Porsi Omzet (%)",
                "omzet_cum_pct": "Kumulatif Omzet (%)",
                "avg_unit_price": "Rata-rata Omzet per Unit (Rp)",
                "active_sku": "Jumlah Produk Aktif",
            }
        )
        cols_show = [
            "Kategori",
            "Kuantitas (Unit)",
            "Porsi Unit (%)",
            "Omzet Aktual (Rp)",
            "Porsi Omzet (%)",
            "Kumulatif Omzet (%)",
            "Rata-rata Omzet per Unit (Rp)",
            "Jumlah Produk Aktif",
        ] + [c for c in ("Mitra Bisnis (% Omzet)", "Event (% Omzet)") if c in display_cat.columns]

        st.dataframe(
            display_cat[cols_show],
            width="stretch",
            hide_index=True,
            column_config={
                "Porsi Unit (%)": st.column_config.NumberColumn(format="%.1f%%"),
                "Omzet Aktual (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Porsi Omzet (%)": st.column_config.NumberColumn(format="%.1f%%"),
                "Kumulatif Omzet (%)": st.column_config.NumberColumn(format="%.1f%%"),
                "Rata-rata Omzet per Unit (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Mitra Bisnis (% Omzet)": st.column_config.NumberColumn(format="%.1f%%"),
                "Event (% Omzet)": st.column_config.NumberColumn(format="%.1f%%"),
            },
        )
        st.download_button(
            label="Unduh Tabel Kontribusi Kategori (CSV)",
            data=_df_to_csv_bytes(display_cat[cols_show]),
            file_name="kontribusi_kategori_produk_analisis_03.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )


def render_event_category_page(state: SidebarEventState) -> None:
    """Render the Event & Category page with clean FigCraft UX."""
    if state.upload_error:
        st.error(
            f"Validasi CSV Event unggahan gagal — kembali menggunakan dataset lokal default. "
            f"Detail: {state.upload_error}"
        )

    df_filtered = apply_event_category_filters(
        state.dataset.df_all_sales,
        date_range=state.date_range,
        selected_channels=state.selected_channels,
        selected_events=state.selected_events,
        selected_categories=state.selected_categories,
    )

    start_str = state.date_range[0].strftime("%d %b %Y")
    end_str = state.date_range[1].strftime("%d %b %Y")
    active_ch_count = (
        int(df_filtered["sales_channel_name"].nunique()) if not df_filtered.empty else 0
    )
    n_trx = int(df_filtered["sale_id"].nunique()) if not df_filtered.empty else 0
    render_page_header(
        title="Event & Kategori Produk",
        subtitle="Performa event bazar, produk terlaris event, dan porsi kategori lintas kanal.",
        active_period=f"{start_str} – {end_str}",
        meta_summary=f"{format_int(n_trx)} transaksi · {active_ch_count} kanal · {state.dataset.source_label}",
    )

    if df_filtered.empty:
        st.info(
            "Tidak ada transaksi pada kombinasi filter saat ini. Klik **Reset Filter** di sidebar."
        )
        return

    kpis = compute_event_category_pulse(
        df_filtered,
        state.dataset.df_event_periods,
        state.dataset.df_categories,
        state.dataset.df_catalog_products,
    )
    _render_kpi_row(kpis)

    event_default = compute_event_performance(
        df_filtered, state.dataset.df_event_periods, day_basis="transaction"
    )
    ev_order = event_default["df_events"]["event_name"].tolist()
    top_prod_default = compute_event_top_products(df_filtered, event_order=ev_order, top_n=3)
    cat_default = compute_category_contribution(
        df_filtered, state.dataset.df_categories, include_zero_categories=True
    )

    tab1, tab2, tab3 = st.tabs(
        [
            "Performa Event",
            "Produk Event",
            "Kategori & Kanal",
        ]
    )
    with tab1:
        _render_tab_event_performance(df_filtered, state)
    with tab2:
        _render_tab_event_products(df_filtered, event_default)
    with tab3:
        _render_tab_category_channel(df_filtered, state)

    insight_cards = generate_event_category_insights(event_default, top_prod_default, cat_default)
    render_insight_cards(insight_cards, columns=3)

    with st.expander("Catatan Metodologi & Keterbatasan Data", icon=":material/info:", expanded=False):
        for idx, note in enumerate(EVENT_CATEGORY_LIMITATIONS_NOTES, start=1):
            st.markdown(f"{idx}. {note}")
