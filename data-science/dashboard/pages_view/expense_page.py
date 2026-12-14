from __future__ import annotations

import pandas as pd
import streamlit as st

from components.expense_charts import (
    build_category_payment_heatmap_chart,
    build_expense_cycle_bucket_chart,
    build_expense_daily_timeline_chart,
    build_expense_mom_comparison_chart,
    build_expense_pareto_chart,
    build_expense_treatment_chart,
    build_payment_ticket_distribution_chart,
    build_payment_value_vs_freq_chart,
)
from components.sidebar import SidebarExpenseState
from components.theme import format_idr, format_int, format_pct
from components.ui_shell import (
    render_insight_cards,
    render_page_header,
    render_section_header,
)
from services.expense_insights import (
    EXPENSE_LIMITATIONS_NOTES,
    generate_expense_insights,
)
from services.expense_metrics import (
    apply_expense_filters,
    compute_expense_pareto,
    compute_expense_payment_profile,
    compute_expense_pulse,
    compute_expense_time_patterns,
)


def _df_to_csv_bytes(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode("utf-8-sig")


def _render_kpi_row(pulse: dict) -> None:
    c1, c2, c3, c4, c5 = st.columns(5)
    c1.metric(
        "Total Arus Kas Keluar",
        format_idr(pulse["total_amount"]),
        delta=f"{format_int(pulse['trx_count'])} trx · {pulse['active_days']} hr aktif",
        delta_color="off",
        help="Seluruh pengeluaran uang aktual pada rentang tanggal terpilih.",
    )
    c2.metric(
        "Biaya Operasional (OpEx)",
        format_idr(pulse["opex_amount"]),
        delta=f"{format_pct(pulse['opex_share_pct'])} dari total",
        delta_color="off",
        help="Pengeluaran rutin operasional (gaji, listrik, sewa, transportasi, pemasaran).",
    )
    c3.metric(
        "Bahan & Kemasan (COGS)",
        format_idr(pulse["cogs_amount"]),
        delta=f"{format_pct(pulse['cogs_share_pct'])} dari total",
        delta_color="off",
        help="Belanja bahan baku dan kemasan produksi (sudah tercermin dalam HPP produk terjual).",
    )
    c4.metric(
        "Kas Kecil & Lain-lain",
        format_idr(pulse["special_amount"]),
        delta=f"Kas {format_idr(pulse['petty_cash_amount'])}",
        delta_color="off",
        help="Pengeluaran kas kecil / penarikan pemilik dan transaksi yang belum diklasifikasikan.",
    )
    c5.metric(
        "Kategori Terbesar",
        pulse["top_category_name"],
        delta=f"{format_idr(pulse['top_category_amount'])} ({format_pct(pulse['top_category_share_pct'])})",
        delta_color="off",
        help="Kategori biaya dengan porsi nominal pengeluaran terbesar pada filter aktif.",
    )


def _render_tab_pareto(df_filtered: pd.DataFrame) -> None:
    with st.container(border=True):
        threshold_pct = float(
            st.slider(
                "Batas Pareto (%)",
                min_value=60,
                max_value=95,
                value=80,
                step=5,
                key="exp_pareto_threshold",
            )
        )
        pareto = compute_expense_pareto(df_filtered, threshold_pct=threshold_pct)

        col_l, col_r = st.columns([1.55, 1.0])
        with col_l:
            st.plotly_chart(
                build_expense_pareto_chart(pareto, threshold_pct=threshold_pct),
                width="stretch",
                theme=None,
            )
        with col_r:
            st.plotly_chart(
                build_expense_treatment_chart(pareto["df_treatments"]),
                width="stretch",
                theme=None,
            )

    with st.expander("Lihat Tabel Pareto Kategori & Unduh CSV", expanded=False):
        df_par = pareto["df_pareto"].copy()
        display_par = df_par.rename(
            columns={
                "rank": "Peringkat",
                "category_name": "Kategori",
                "treatment_label": "Klasifikasi Akuntansi",
                "trx_count": "Transaksi",
                "total_amount": "Total (Rp)",
                "avg_amount": "Rata-rata per Transaksi (Rp)",
                "share_pct": "Porsi Biaya (%)",
                "cum_pct": "Kumulatif (%)",
                "is_pareto_cutoff": f"Masuk Top {threshold_pct:.0f}%",
            }
        )
        cols_show = [
            "Peringkat",
            "Kategori",
            "Klasifikasi Akuntansi",
            "Transaksi",
            "Total (Rp)",
            "Rata-rata per Transaksi (Rp)",
            "Porsi Biaya (%)",
            "Kumulatif (%)",
            f"Masuk Top {threshold_pct:.0f}%",
        ]
        st.dataframe(
            display_par[cols_show],
            width="stretch",
            hide_index=True,
            column_config={
                "Total (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Rata-rata per Transaksi (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Porsi Biaya (%)": st.column_config.NumberColumn(format="%.2f%%"),
                "Kumulatif (%)": st.column_config.NumberColumn(format="%.2f%%"),
            },
        )
        st.download_button(
            label="Unduh Tabel Pareto Kategori (CSV)",
            data=_df_to_csv_bytes(display_par[cols_show]),
            file_name="pareto_pengeluaran_analisis_04.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )


def _render_tab_time_patterns(time_patterns: dict, includes_partial_jan: bool) -> None:
    with st.container(border=True):
        st.plotly_chart(
            build_expense_daily_timeline_chart(
                time_patterns["df_daily"], includes_partial_jan=includes_partial_jan
            ),
            width="stretch",
            theme=None,
        )

    with st.container(border=True):
        col_l, col_r = st.columns([1.0, 1.25])
        with col_l:
            st.plotly_chart(
                build_expense_cycle_bucket_chart(time_patterns["df_cycle"]),
                width="stretch",
                theme=None,
            )
        with col_r:
            st.plotly_chart(
                build_expense_mom_comparison_chart(
                    time_patterns["df_mom_category"],
                    time_patterns["month_a"],
                    time_patterns["month_b"],
                ),
                width="stretch",
                theme=None,
            )

    with st.expander("Lihat Ringkasan Bulanan & Top 10 Tanggal", expanded=False):
        tab_a, tab_b = st.columns(2)
        with tab_a:
            render_section_header("Ringkasan Bulanan")
            df_m = time_patterns["df_monthly"].rename(
                columns={
                    "year_month": "Bulan",
                    "trx_count": "Transaksi",
                    "active_days": "Hari Aktif",
                    "total_amount": "Total (Rp)",
                    "mean_amount": "Rata-rata (Rp)",
                    "median_amount": "Median (Rp)",
                    "max_amount": "Maksimal (Rp)",
                    "share_pct": "Porsi (%)",
                }
            )
            st.dataframe(
                df_m,
                width="stretch",
                hide_index=True,
                column_config={
                    "Total (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Rata-rata (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Median (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Maksimal (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Porsi (%)": st.column_config.NumberColumn(format="%.2f%%"),
                },
            )
        with tab_b:
            render_section_header("Top 10 Tanggal Pengeluaran Terbesar")
            df_top_d = time_patterns["df_top_days"].copy()
            df_top_d["transaction_date"] = df_top_d["transaction_date"].dt.strftime("%Y-%m-%d")
            df_top_d = df_top_d.rename(
                columns={
                    "transaction_date": "Tanggal",
                    "trx_count": "Transaksi",
                    "total_amount": "Total (Rp)",
                }
            )
            st.dataframe(
                df_top_d,
                width="stretch",
                hide_index=True,
                column_config={
                    "Total (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                },
            )

    if time_patterns["has_mom_comparison"]:
        m_a = time_patterns["month_a"]
        m_b = time_patterns["month_b"]
        with st.expander(f"Lihat Perubahan {m_a} vs {m_b} per Kategori (CSV)", expanded=False):
            df_mom = time_patterns["df_mom_category"].rename(
                columns={
                    "category_name": "Kategori",
                    "treatment_label": "Klasifikasi",
                    "amount_a": f"{m_a} (Rp)",
                    "amount_b": f"{m_b} (Rp)",
                    "delta_rp": "Selisih (Rp)",
                    "delta_pct": "Perubahan (%)",
                }
            )
            cols_mom = [
                "Kategori",
                "Klasifikasi",
                f"{m_a} (Rp)",
                f"{m_b} (Rp)",
                "Selisih (Rp)",
                "Perubahan (%)",
            ]
            st.dataframe(
                df_mom[cols_mom],
                width="stretch",
                hide_index=True,
                column_config={
                    f"{m_a} (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    f"{m_b} (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Selisih (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                    "Perubahan (%)": st.column_config.NumberColumn(format="%.2f%%"),
                },
            )
            st.download_button(
                label=f"Unduh Perbandingan {m_a} vs {m_b} (CSV)",
                data=_df_to_csv_bytes(df_mom[cols_mom]),
                file_name=f"perbandingan_pengeluaran_{m_a}_vs_{m_b}.csv",
                mime="text/csv",
                icon=":material/download:",
                width="stretch",
            )


def _render_tab_payment_profile(
    df_filtered: pd.DataFrame,
    payment_profile: dict,
) -> None:
    with st.container(border=True):
        col_l, col_r = st.columns(2)
        with col_l:
            st.plotly_chart(
                build_payment_value_vs_freq_chart(payment_profile["df_payments"]),
                width="stretch",
                theme=None,
            )
        with col_r:
            st.plotly_chart(
                build_payment_ticket_distribution_chart(df_filtered),
                width="stretch",
                theme=None,
            )

    with st.container(border=True):
        st.plotly_chart(
            build_category_payment_heatmap_chart(
                payment_profile["df_cat_payment_pct"],
                payment_profile["df_cat_payment_rp"],
            ),
            width="stretch",
            theme=None,
        )

    with st.expander("Lihat Statistik Pembayaran & Pos Khusus (CSV)", expanded=False):
        render_section_header("Statistik Metode Pembayaran")
        df_pay = payment_profile["df_payments"].rename(
            columns={
                "payment_method": "Metode",
                "trx_count": "Transaksi",
                "trx_share_pct": "Porsi Transaksi (%)",
                "total_amount": "Total Nilai (Rp)",
                "amount_share_pct": "Porsi Nilai (%)",
                "mean_amount": "Rata-rata (Rp)",
                "median_amount": "Median (Rp)",
                "q25_amount": "Kuartil Bawah 25% (Rp)",
                "q75_amount": "Kuartil Atas 75% (Rp)",
                "max_amount": "Maksimal (Rp)",
            }
        )
        st.dataframe(
            df_pay,
            width="stretch",
            hide_index=True,
            column_config={
                "Porsi Transaksi (%)": st.column_config.NumberColumn(format="%.2f%%"),
                "Total Nilai (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Porsi Nilai (%)": st.column_config.NumberColumn(format="%.2f%%"),
                "Rata-rata (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Median (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Kuartil Bawah 25% (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Kuartil Atas 75% (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                "Maksimal (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
            },
        )

        render_section_header("Transparansi Pos Khusus (Kas Kecil & Lain-lain)")
        df_spec = payment_profile["df_special_items"].copy()
        if df_spec.empty:
            st.info("Tidak ada transaksi `Kas Kecil` atau `Lain-lain` pada filter aktif.")
        else:
            df_spec["transaction_date"] = df_spec["transaction_date"].dt.strftime("%Y-%m-%d")
            df_spec_view = df_spec.rename(
                columns={
                    "transaction_date": "Tanggal",
                    "category_name": "Kategori",
                    "treatment_label": "Klasifikasi",
                    "payment_method": "Metode",
                    "amount": "Nominal (Rp)",
                    "description": "Keterangan",
                }
            )
            st.dataframe(
                df_spec_view,
                width="stretch",
                hide_index=True,
                column_config={
                    "Nominal (Rp)": st.column_config.NumberColumn(format="Rp %,.0f"),
                },
            )
            st.download_button(
                label="Unduh Daftar Pos Khusus (CSV)",
                data=_df_to_csv_bytes(df_spec_view),
                file_name="pos_khusus_pengeluaran_analisis_04.csv",
                mime="text/csv",
                icon=":material/download:",
                width="stretch",
            )


def render_expense_page(state: SidebarExpenseState) -> None:
    """Render the Expense & Cash Outflow page with clean FigCraft UX."""
    start_str = state.date_range[0].strftime("%d %b %Y")
    end_str = state.date_range[1].strftime("%d %b %Y")
    render_page_header(
        title="Pengeluaran & Arus Kas",
        subtitle="Struktur biaya operasional, belanja bahan, pola waktu, dan metode pembayaran.",
        active_period=f"{start_str} – {end_str}",
        meta_summary=(
            f"{format_int(state.dataset.row_count)} transaksi · "
            f"{format_idr(state.dataset.total_amount)} · {state.dataset.source_label}"
        ),
    )

    if state.upload_error:
        st.error(
            f"File unggahan tidak valid dan dialihkan kembali ke dataset lokal: {state.upload_error}"
        )

    df_filtered = apply_expense_filters(
        state.dataset.df_expenses,
        date_range=state.date_range,
        selected_treatments=state.selected_treatments,
        selected_categories=state.selected_categories,
        selected_payment_methods=state.selected_payment_methods,
    )
    if df_filtered.empty:
        st.warning(
            "Tidak ada transaksi pada kombinasi filter sidebar saat ini. Klik **Reset Filter** di sidebar."
        )
        return

    pulse = compute_expense_pulse(df_filtered)
    if pulse["includes_partial_jan"]:
        st.caption(
            "Catatan cakupan: Januari 2026 hanya memuat 4 transaksi gaji bulanan; "
            "pilih preset **Operasional Penuh (Feb – Mar 2026)** di sidebar untuk perbandingan bulan penuh."
        )

    _render_kpi_row(pulse)

    pareto_default = compute_expense_pareto(df_filtered, threshold_pct=80.0)
    time_patterns = compute_expense_time_patterns(df_filtered)
    payment_profile = compute_expense_payment_profile(df_filtered)

    tab_d1, tab_d2, tab_d3 = st.tabs(
        [
            "Struktur Biaya",
            "Pola Waktu",
            "Pembayaran & Pos Khusus",
        ]
    )
    with tab_d1:
        _render_tab_pareto(df_filtered)
    with tab_d2:
        _render_tab_time_patterns(time_patterns, includes_partial_jan=pulse["includes_partial_jan"])
    with tab_d3:
        _render_tab_payment_profile(df_filtered, payment_profile)

    insight_cards = generate_expense_insights(pulse, pareto_default, time_patterns, payment_profile)
    render_insight_cards(insight_cards, columns=3)

    with st.expander("Catatan Metodologi & Keterbatasan Data", icon=":material/info:", expanded=False):
        for note in EXPENSE_LIMITATIONS_NOTES:
            st.markdown(f"- {note}")
