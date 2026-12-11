from __future__ import annotations

from typing import Any

EVENT_CATEGORY_LIMITATIONS_NOTES: tuple[str, ...] = (
    "Kesimpulan performa event bersifat indikatif (bukan definitif): setiap event hanya memiliki 1–3 hari "
    "bertransaksi (17 hari total dari 19 hari terjadwal) dan 7 dari 8 event baru diikuti 1 kali (hanya SMESCO "
    "tampil 3 periode). KEMENHUT unggul di angka (Rp 1.384.000/hari) namun sampelnya 1 hari, sedangkan ICE BSD "
    "hanya memiliki 3 transaksi (5 unit) sehingga tidak layak dijadikan acuan keputusan.",
    "Aturan pembagi hari transaksi: rata-rata penjualan event dibagi jumlah hari yang benar-benar memiliki "
    "transaksi (trx_days), bukan hari terjadwal (sched_days). Pada BMS, jadwal tercatat 4 hari (26–29 Okt 2026) "
    "namun hanya 2 hari bertransaksi (26 & 29 Okt), sehingga BMS menempati posisi #6 (Rp 447.700/hari), di atas "
    "SMESCO (Rp 394.908/hari, gabungan 3 periode).",
    "Selisih tipis produk urutan #2–#3 event: pada beberapa event (BRILIAN, DETOS, KEMENHUT, ICE BSD), selisih "
    "kuantitas antara produk peringkat #2 dan #3 hanya beberapa unit (0–5 pcs, diputus dengan omzet terbesar), "
    "sehingga perencanaan stok sebaiknya mengikuti pola kategori dominan (salt bread untuk event kantor/instansi, "
    "sourdough untuk BRILIAN/SMESCO).",
    "Basis omzet aktual & fokus analisis: seluruh omzet memakai harga jual aktual (sale_items.subtotal), bukan "
    "harga katalog products.price (karena harga bersih Transmart lebih rendah dari katalog). Halaman Analisis 03 "
    "ini berfokus murni pada kuantitas dan omzet — belum memperhitungkan HPP, sewa booth event, transportasi, "
    "tenaga kerja, maupun retur; evaluasi estimasi laba kotor konsinyasi Transmart tersedia di halaman "
    "Konsinyasi Transmart (Tab 3 — C2).",
    "Kebutuhan pencatatan operasional lanjutan: dataset belum mencatat jadwal event yang batal/nol transaksi "
    "serta stok awal dan stok sisa per event, sehingga tingkat sell-through belum dapat diukur pada periode ini.",
)


def _fmt_int(value: float | int) -> str:
    return f"{int(round(value)):,}".replace(",", ".")


def _fmt_idr(value: float | int) -> str:
    rounded = int(round(value))
    sign = "-" if rounded < 0 else ""
    return f"{sign}Rp {abs(rounded):,}".replace(",", ".")


def _fmt_pct(value: float, decimals: int = 1) -> str:
    return f"{value:.{decimals}f}%".replace(".", ",")


def generate_event_category_insights(
    event_res: dict[str, Any],
    top_prod_res: dict[str, Any],
    category_res: dict[str, Any],
    day_basis: str = "transaction",
) -> list[dict[str, str]]:
    """Generate 3 dynamic operational insight cards from filtered Event & Category metrics."""
    insights: list[dict[str, str]] = []
    basis_label = "hari terjadwal" if day_basis == "scheduled" else "hari transaksi"

    # 1. Prioritas Pemilihan Event (P4)
    best_ev = event_res.get("best_event_row")
    reliable_ev = event_res.get("most_reliable_event_row")
    tiny_events = event_res.get("tiny_sample_events", [])
    if best_ev is not None:
        best_name = str(best_ev["event_name"])
        best_omzet_day = _fmt_idr(best_ev["omzet_day"])
        best_days = int(best_ev["active_days_divisor"])
        detail = (
            f"**{best_name}** memimpin dengan rata-rata **{best_omzet_day}/{basis_label}** "
            f"({best_days} hari, {_fmt_int(best_ev['qty'])} unit)."
        )
        if reliable_ev is not None and str(reliable_ev["event_name"]) != best_name:
            detail += (
                f" Untuk acuan yang lebih stabil (>= 2 hari), prioritaskan **{reliable_ev['event_name']}** "
                f"({_fmt_idr(reliable_ev['omzet_day'])}/{basis_label}, {_fmt_int(reliable_ev['qty'])} unit)."
            )
        if tiny_events:
            detail += f" Hindari menjadikan **{', '.join(tiny_events)}** (< 10 transaksi) sebagai patokan."
        insights.append(
            {
                "title": "Prioritas Event (P4)",
                "badge": f"{event_res.get('total_events', 0)} event aktif",
                "detail": detail,
            }
        )
    else:
        insights.append(
            {
                "title": "Prioritas Event (P4)",
                "badge": "Tidak ada data event",
                "detail": (
                    "Tidak ada transaksi channel Event pada filter aktif. Sertakan channel Event atau pilih "
                    "preset Periode Event (31 Agu – 30 Okt) untuk menilai peringkat bazar."
                ),
            }
        )

    # 2. Paket Stok Andalan Bazar (P4)
    df_overall = top_prod_res.get("df_overall_top_products")
    if df_overall is not None and not df_overall.empty:
        top1 = df_overall.iloc[0]
        top_names = [str(row["product_name"]) for _, row in df_overall.head(3).iterrows()]
        detail = (
            f"**{top1['product_name']}** menjadi produk bazar terlaris ({_fmt_int(top1['qty'])} unit "
            f"di {int(top1['n_events'])} event, {_fmt_idr(top1['omzet'])}). "
            f"Tiga andalan lintas event: **{', '.join(top_names)}** — prioritaskan *salt bread* untuk "
            "event kantor/instansi dan tingkatkan porsi *sourdough* pada event pameran/komunitas."
        )
        insights.append(
            {
                "title": "Stok Andalan Bazar (P4)",
                "badge": f"Top 1: {_fmt_int(top1['qty'])} unit",
                "detail": detail,
            }
        )
    else:
        insights.append(
            {
                "title": "Stok Andalan Bazar (P4)",
                "badge": "Data kosong",
                "detail": "Belum ada data produk Event yang dapat diringkas pada kombinasi filter saat ini.",
            }
        )

    # 3. Strategi Kategori & Channel (P5)
    df_cat = category_res.get("df_categories_stat")
    ch_omzet_pct = category_res.get("df_channel_omzet_pct")
    active_channels = category_res.get("active_channels", [])
    if df_cat is not None and not df_cat.empty and category_res.get("total_omzet", 0) > 0:
        non_zero = df_cat[df_cat["qty"] > 0]
        by_qty = non_zero.sort_values("qty", ascending=False)
        by_omzet = non_zero.sort_values("omzet", ascending=False)
        top_qty_cat = by_qty.iloc[0]
        top3_share = float(category_res.get("top3_omzet_share_pct", 0.0))

        detail = (
            f"**{top_qty_cat['category_name']}** menyumbang **{_fmt_pct(top_qty_cat['qty_pct'])}** kuantitas "
            f"namun **{_fmt_pct(top_qty_cat['omzet_pct'])}** omzet; Top 3 kategori menguasai "
            f"**{_fmt_pct(top3_share)}** total omzet"
        )
        if "hampers" in set(non_zero["category_name"]):
            h_row = non_zero[non_zero["category_name"] == "hampers"].iloc[0]
            detail += (
                f" (*hampers* hanya {_fmt_pct(h_row['qty_pct'])} qty tetapi {_fmt_pct(h_row['omzet_pct'])} omzet)"
            )
        detail += "."
        if (
            ch_omzet_pct is not None
            and not ch_omzet_pct.empty
            and "Mitra Bisnis" in ch_omzet_pct.columns
            and "Event" in ch_omzet_pct.columns
        ):
            mb_top_cat = str(ch_omzet_pct["Mitra Bisnis"].idxmax())
            mb_top_val = float(ch_omzet_pct.loc[mb_top_cat, "Mitra Bisnis"])
            ev_top_cat = str(ch_omzet_pct["Event"].idxmax())
            ev_top_val = float(ch_omzet_pct.loc[ev_top_cat, "Event"])
            detail += (
                f" Struktur channel kontras: **Mitra Bisnis** dipimpin *{mb_top_cat}* ({_fmt_pct(mb_top_val)}), "
                f"sedangkan **Event** dipimpin *{ev_top_cat}* ({_fmt_pct(ev_top_val)})."
            )
        elif len(active_channels) == 1:
            top_omz_cat = by_omzet.iloc[0]
            detail += (
                f" Pada channel **{active_channels[0]}**, kategori omzet terbesar adalah "
                f"*{top_omz_cat['category_name']}* ({_fmt_pct(top_omz_cat['omzet_pct'])})."
            )
        insights.append(
            {
                "title": "Kategori & Channel (P5)",
                "badge": f"Top 3 = {_fmt_pct(top3_share)} omzet",
                "detail": detail,
            }
        )
    else:
        insights.append(
            {
                "title": "Kategori & Channel (P5)",
                "badge": "Data kosong",
                "detail": "Tidak ada data kategori pada kombinasi filter saat ini.",
            }
        )

    return insights
