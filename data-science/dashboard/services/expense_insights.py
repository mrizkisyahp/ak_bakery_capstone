from __future__ import annotations

from typing import Any

from components.theme import format_idr, format_int, format_pct

EXPENSE_LIMITATIONS_NOTES: tuple[str, ...] = (
    "Data Januari 2026 hanya memuat 4 baris gaji bulanan (10 Jan 2026, Rp 11.800.000) dan belum "
    "mencakup belanja operasional harian; perbandingan antarbulan difokuskan pada Februari vs Maret 2026.",
    "Halaman ini sengaja tidak menghitung Laba Bersih dari selisih sales.csv - expenses.csv karena "
    "data penjualan Q1 di sales.csv baru mencakup kanal Transmart, bukan total seluruh kanal usaha.",
    "Klasifikasi akuntansi dipisahkan antara OPERATING_EXPENSE, COGS_PURCHASE, "
    "OWNER_DRAW_OR_PETTY_CASH (Kas Kecil), dan UNCLASSIFIED (Lain-lain) agar tidak terjadi double counting.",
    "Satu pasang transaksi identik resmi Cash Book (01 Feb 2026 | sukma jaya plastik | QRIS | Rp 75.000) "
    "dipertahankan sesuai laporan sumber sehingga total arus kas keluar cocok 100% (Rp 78.705.947).",
)


def generate_expense_insights(
    pulse: dict[str, Any],
    pareto: dict[str, Any],
    time_patterns: dict[str, Any],
    payment_profile: dict[str, Any],
) -> list[dict[str, str]]:
    """Generate 3 concise actionable insight cards strictly grounded in D1-D3 metrics."""
    cards: list[dict[str, str]] = []

    # Card 1: D1 Pareto & Cost Structure
    if pareto["cutoff_count"] > 0:
        cards.append(
            {
                "title": "Fokus Pareto Pengeluaran",
                "badge": f"Top {pareto['cutoff_count']} = {format_pct(pareto['cutoff_cum_pct'])}",
                "detail": (
                    f"Cukup **{pareto['cutoff_count']} kategori teratas** hingga "
                    f"**{pareto['cutoff_category']}** sudah menyerap **{format_pct(pareto['cutoff_cum_pct'])}** "
                    f"arus kas keluar. Biaya operasional (`OPERATING_EXPENSE`) menyumbang "
                    f"**{format_idr(pulse['opex_amount'])}** ({format_pct(pulse['opex_share_pct'])})."
                ),
            }
        )
    else:
        cards.append(
            {
                "title": "Fokus Pareto Pengeluaran",
                "badge": "0 Data",
                "detail": "Tidak ada transaksi pengeluaran pada filter aktif.",
            }
        )

    # Card 2: D2 Cash Outflow Timing & MoM Shift
    if time_patterns["top_cycle_amount"] > 0:
        mom_note = ""
        if time_patterns["has_mom_comparison"] and time_patterns["delta_pct"] is not None:
            mom_note = (
                f" Dibanding **{time_patterns['month_a']}**, total **{time_patterns['month_b']}** "
                f"berubah **{format_pct(time_patterns['delta_pct'], signed=True)}** "
                f"({format_idr(time_patterns['delta_rp'])})."
            )
        cards.append(
            {
                "title": "Puncak Arus Kas & Buffer",
                "badge": format_pct(time_patterns["top_cycle_share_pct"]),
                "detail": (
                    f"Porsi arus kas keluar tertinggi jatuh pada **{time_patterns['top_cycle_bucket']}** "
                    f"sebesar **{format_idr(time_patterns['top_cycle_amount'])}** "
                    f"({format_pct(time_patterns['top_cycle_share_pct'])}).{mom_note}"
                ),
            }
        )
    else:
        cards.append(
            {
                "title": "Puncak Arus Kas & Buffer",
                "badge": "0 Data",
                "detail": "Tidak ada jadwal arus kas keluar pada filter aktif.",
            }
        )

    # Card 3: D3 Payment Mix & Governance
    df_pay = payment_profile["df_payments"]
    if not df_pay.empty:
        top_val_row = df_pay.sort_values("total_amount", ascending=False).iloc[0]
        top_freq_row = df_pay.sort_values("trx_count", ascending=False).iloc[0]
        special_note = ""
        if pulse["unclassified_amount"] > 0:
            special_note = (
                f" Terdapat **{format_idr(pulse['unclassified_amount'])}** pos `Lain-lain` "
                "yang masih `UNCLASSIFIED`."
            )
        cards.append(
            {
                "title": "Nilai vs Frekuensi Pembayaran",
                "badge": f"{top_val_row['payment_method']} {format_pct(top_val_row['amount_share_pct'])}",
                "detail": (
                    f"**{top_val_row['payment_method']}** mendominasi nilai (**{format_idr(top_val_row['total_amount'])}**), "
                    f"sedangkan **{top_freq_row['payment_method']}** tertinggi secara frekuensi "
                    f"(**{format_int(top_freq_row['trx_count'])} trx** / {format_pct(top_freq_row['trx_share_pct'])} "
                    f"namun median {format_idr(top_freq_row['median_amount'])}).{special_note}"
                ),
            }
        )
    else:
        cards.append(
            {
                "title": "Nilai vs Frekuensi Pembayaran",
                "badge": "0 Data",
                "detail": "Tidak ada transaksi pembayaran pada filter aktif.",
            }
        )

    return cards
