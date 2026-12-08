from __future__ import annotations

from typing import Any

from services.transmart_metrics import QUADRANT_LABELS

DATA_LIMITATIONS_NOTES: tuple[str, ...] = (
    (
        "Seluruh angka laba merupakan **estimasi laba kotor** (`harga bersih Transmart - HPP`), "
        "bukan laba bersih aktual, karena HPP diasumsikan tetap serta belum memperhitungkan "
        "biaya operasional (tenaga kerja, listrik, kemasan tambahan, distribusi cabang) maupun retur di lapangan."
    ),
    (
        "Harga bersih Transmart (`unit_price`) berada di kisaran `~71–72%` dari harga katalog "
        "(`products.price`)."
    ),
    (
        "Terdapat selisih kecil `-Rp 27.750` antara estimasi berbasis harga terbaru (`Rp 53.968.746`) "
        "dan laba kotor historis (`Rp 53.996.496`) pada data penuh 2026 akibat 2 SKU dengan 2 tingkat "
        "harga (`P018` selisih `-Rp 57.750` & `P062` selisih `+Rp 30.000`)."
    ),
    (
        "Sebanyak `13` produk katalog tidak memiliki transaksi Transmart pada periode aktif "
        "`13 Jan – 1 Des 2026` sehingga belum memiliki harga bersih dan margin Transmart aktual."
    ),
    (
        "Pada Analisis Cabang (A3), `Transmart Bekasi Juanda` (`3` pekan aktif / `15` hari) dan "
        "`Cilandak` (`5` pekan aktif) berstatus sampel pendek (`< 10` pekan aktif), serta beberapa cabang "
        "(`Tangerang City`, `Cempaka Putih`, `Mall Graha Cijantung`) tidak mencatat transaksi baru di akhir tahun "
        "sehingga keputusan alokasi stok perlu dikonfirmasi dengan kondisi pengiriman aktual."
    ),
)


def _format_idr_inline(value: float | int) -> str:
    rounded = int(round(value))
    sign = "-" if rounded < 0 else ""
    return f"{sign}Rp {abs(rounded):,}".replace(",", ".")


def _format_decimal_inline(value: float, decimals: int = 1) -> str:
    return f"{value:.{decimals}f}".replace(".", ",")


def generate_quick_action_insights(
    pareto_res: dict[str, Any],
    trend_res: dict[str, Any],
    profit_res: dict[str, Any],
    branch_res: dict[str, Any],
    pareto_threshold_pct: float = 80.0,
    trend_threshold_pct: float = 25.0,
) -> list[dict[str, str]]:
    """Build 4 dynamic operational summaries (A1, A2, C2, A3) strictly from filtered metrics."""
    # A1: Pareto summary
    df_pareto = pareto_res.get("df_pareto")
    if df_pareto is None or df_pareto.empty:
        a1_item = {
            "title": "Prioritas Stok (A1)",
            "badge": "Data Kosong",
            "detail": "Tidak ada transaksi pada filter aktif untuk menghitung prioritas Pareto.",
        }
    else:
        thr_rank = pareto_res.get("threshold_rank")
        top10_share = pareto_res.get("top10_share_pct", 0.0)
        df_cat = pareto_res.get("df_categories")
        top_cat = str(df_cat.iloc[0]["category_name"]) if df_cat is not None and not df_cat.empty else "-"
        top_cat_share = float(df_cat.iloc[0]["qty_share_pct"]) if df_cat is not None and not df_cat.empty else 0.0
        rank_text = f"{thr_rank} produk" if thr_rank is not None else f"{len(df_pareto)} produk"
        a1_item = {
            "title": "Prioritas Stok (A1)",
            "badge": f"Batas {int(round(pareto_threshold_pct))}%: {rank_text}",
            "detail": (
                f"Sebanyak {rank_text} menembus kumulatif {int(round(pareto_threshold_pct))}%, "
                f"dengan Top 10 menyumbang {_format_decimal_inline(top10_share)}% volume "
                f"(didominasi kategori `{top_cat}` {_format_decimal_inline(top_cat_share)}%)."
            ),
        }

    # A2: 4-week momentum summary
    if not trend_res.get("is_window_valid", False):
        avail = trend_res.get("available_span_days", 0)
        req = trend_res.get("required_span_days", 56)
        a2_item = {
            "title": "Aksi Pekan Ini (A2)",
            "badge": "Rentang Pendek",
            "detail": (
                f"Rentang tanggal aktif ({avail} hari) lebih pendek dari syarat minimum {req} hari; "
                "perlebar tanggal atau pilih jendela 2 pekan di Tab 2."
            ),
        }
    else:
        df_comp = trend_res.get("df_compared")
        df_new = trend_res.get("df_new_products")
        up_count = int((df_comp["trend_status"] == "Naik Signifikan").sum()) if df_comp is not None and not df_comp.empty else 0
        down_count = int((df_comp["trend_status"] == "Turun Signifikan").sum()) if df_comp is not None and not df_comp.empty else 0
        new_count = int(len(df_new)) if df_new is not None else 0
        thr_int = int(round(trend_threshold_pct))
        a2_item = {
            "title": "Aksi Pekan Ini (A2)",
            "badge": f"+{up_count} Naik / -{down_count} Turun",
            "detail": (
                f"Dengan ambang ±{thr_int}%, terdapat {up_count} produk naik > +{thr_int}% untuk prioritas tambah produksi, "
                f"{down_count} produk turun < -{thr_int}% untuk evaluasi kuota, dan {new_count} produk baru muncul."
            ),
        }

    # C2: Gross profit & quadrant summary
    df_profit = profit_res.get("df_profit")
    if df_profit is None or df_profit.empty:
        c2_item = {
            "title": "Evaluasi Profit (C2)",
            "badge": "Data Kosong",
            "detail": "Tidak ada transaksi pada filter aktif untuk memetakan kuadran estimasi laba kotor.",
        }
    else:
        df_qs = profit_res.get("df_quadrant_summary")
        k1_count = int(df_qs.loc[df_qs["quadrant"] == QUADRANT_LABELS[0], "product_count"].sum())
        k2_profit = float(df_qs.loc[df_qs["quadrant"] == QUADRANT_LABELS[1], "total_est_profit"].sum())
        k4_rows = df_profit[df_profit["quadrant"] == QUADRANT_LABELS[3]]
        k4_ids = ", ".join(k4_rows["product_id"].tolist()) if not k4_rows.empty else "tidak ada"
        c2_item = {
            "title": "Evaluasi Profit (C2)",
            "badge": f"K1: {k1_count} SKU | K4: {len(k4_rows)} SKU",
            "detail": (
                f"{k1_count} SKU masuk Kuadran 1 Unggulan dan Kuadran 2 Penggerak Volume menyumbang "
                f"estimasi laba kotor {_format_idr_inline(k2_profit)}; SKU evaluasi (K4): {k4_ids}."
            ),
        }

    # A3: Branch strategy summary
    df_branches = branch_res.get("df_branches")
    df_bp = branch_res.get("df_branch_top_products")
    if df_branches is None or df_branches.empty:
        a3_item = {
            "title": "Strategi Cabang (A3)",
            "badge": "Data Kosong",
            "detail": "Tidak ada cabang aktif pada filter yang dipilih.",
        }
    else:
        top_b = df_branches.iloc[0]
        top_name = str(top_b["consignment_branch_name"])
        top_avg = float(top_b["avg_qty_per_active_week"])
        mix_note = ""
        if df_bp is not None and not df_bp.empty:
            kokas = df_bp[df_bp["consignment_branch_name"] == "Kota Kasablanka"]
            if not kokas.empty and (kokas["category_name"] == "white bread").all():
                mix_note = " Kota Kasablanka unik karena Top 5-nya 100% `white bread`."
        a3_item = {
            "title": "Strategi Cabang (A3)",
            "badge": f"#1 {top_name}",
            "detail": (
                f"{top_name} memimpin produktivitas dengan rata-rata "
                f"{_format_decimal_inline(top_avg)} unit/pekan aktif.{mix_note}"
            ),
        }

    return [a1_item, a2_item, c2_item, a3_item]
