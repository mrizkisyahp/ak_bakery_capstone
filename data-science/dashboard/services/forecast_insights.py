from __future__ import annotations

from typing import Any

import pandas as pd

from components.theme import format_pct
from services.forecast_loader import ForecastArtifacts

FORECAST_LIMITATIONS_NOTES: tuple[str, ...] = (
    "Prediksi menyatakan estimasi penjualan tercatat di Transmart (pekan W4 dengan lead time 6 hari), "
    "bukan rekomendasi kuota produksi langsung — tetap pertimbangkan stok tersisa dan jadwal kirim.",
    "Aturan anti-leakage (W-TUE): pada origin T, fitur hanya memakai pekan selesai hingga T - 2 hari "
    "(lag_1 dinonaktifkan karena jeda pelaporan 1 hari + lead time 6 hari).",
    "Observasi yang hilang pada minggu tertentu tidak otomatis berarti penjualan nol (bisa berupa pekan "
    "tanpa transaksi tercatat atau cabang belum melapor).",
    "Produk di luar 12 SKU eligible (histori < 20 pekan atau cakupan efektif < 75%) menggunakan "
    "fallback median historis (historical_median_fallback) dengan interval konformal p10-p90.",
)


def _format_num(val: float, decimals: int = 1) -> str:
    return f"{val:,.{decimals}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def generate_forecast_insights(
    pulse: dict[str, Any],
    df_pred_filtered: pd.DataFrame,
    artifacts: ForecastArtifacts,
) -> list[dict[str, str]]:
    """Generate 3 concise insight cards grounded in forecast output and model evaluation."""
    cards: list[dict[str, str]] = []

    # Card 1: Top forecasted SKU & total demand
    if df_pred_filtered.empty or pulse["top_sku_id"] == "-":
        cards.append(
            {
                "title": "Estimasi Permintaan Tertinggi",
                "badge": "0 SKU",
                "detail": "Tidak ada SKU yang cocok dengan filter aktif di sidebar.",
            }
        )
    else:
        cards.append(
            {
                "title": "Estimasi Permintaan Tertinggi",
                "badge": f"{pulse['top_sku_id']} • {_format_num(pulse['top_sku_pred'])} unit",
                "detail": (
                    f"**{pulse['top_sku_id']} — {pulse['top_sku_name']}** diprediksi tertinggi sebesar "
                    f"**{_format_num(pulse['top_sku_pred'])} unit**. Total cakupan aktif: "
                    f"**{_format_num(pulse['total_pred_qty'])} unit** "
                    f"(p10–p90: {_format_num(pulse['total_p10_qty'])}–{_format_num(pulse['total_p90_qty'])})."
                ),
            }
        )

    # Card 2: Conformal Interval Calibration
    cards.append(
        {
            "title": "Kalibrasi Interval p10–p90",
            "badge": f"Test Cov {format_pct(pulse['test_cov_pct'])}",
            "detail": (
                f"Split conformal **p10–p90** mencapai coverage **{format_pct(pulse['test_cov_pct'])}** "
                f"pada set Uji (Val: {format_pct(pulse['val_cov_pct'])}, target nominal 80,0%). "
                "Gunakan `p90` sebagai batas atas stok aman (*safety buffer*)."
            ),
        }
    )

    # Card 3: Benchmark Comparison (Serving ML vs BL-03 MA-4 & Keras GRU)
    df_rank = artifacts.df_experiment_ranking
    if not df_rank.empty and "Model" in df_rank.columns:
        bl3 = df_rank[df_rank["Model"].astype(str).str.contains("BL-03", na=False)]
        bl3_val = float(bl3.iloc[0]["Val_MAE"]) if not bl3.empty else None
        bl3_test = float(bl3.iloc[0]["Test_MAE"]) if not bl3.empty else None
        bl3_note = (
            f" Dibanding baseline `BL-03 MA-4` (Val MAE {_format_num(bl3_val, 2)}, "
            f"Test MAE {_format_num(bl3_test, 2)}), "
            if bl3_val is not None and bl3_test is not None
            else " "
        )
        cards.append(
            {
                "title": "Kinerja Model Serving",
                "badge": f"Test MAE {_format_num(pulse['test_mae'], 2)}",
                "detail": (
                    f"**{pulse['model_name']}** (`{pulse['model_version']}`) mencapai "
                    f"Test MAE **{_format_num(pulse['test_mae'], 2)}** (WAPE {format_pct(pulse['test_wape'])})."
                    f"{bl3_note}model Ridge ringan dipakai untuk *serving* tanpa dependensi TensorFlow."
                ),
            }
        )
    else:
        cards.append(
            {
                "title": "Kinerja Model Serving",
                "badge": f"Test MAE {_format_num(pulse['test_mae'], 2)}",
                "detail": (
                    f"**{pulse['model_name']}** (`{pulse['model_version']}`) memiliki "
                    f"Test MAE **{_format_num(pulse['test_mae'], 2)}** dan "
                    f"WAPE **{format_pct(pulse['test_wape'])}**."
                ),
            }
        )

    return cards
