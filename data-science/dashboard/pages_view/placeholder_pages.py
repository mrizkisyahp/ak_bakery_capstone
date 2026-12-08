from __future__ import annotations

import streamlit as st


def render_event_category_placeholder() -> None:
    """Render honest readiness view for Analysis 03 (Event & Category) without dummy data."""
    st.title(":material/event: Event & Kategori Produk (Analisis 03)")
    st.caption("Slot halaman modular — siap diintegrasikan setelah fase dashboard Analisis 02 selesai.")
    st.info(
        "Halaman ini sengaja tidak menampilkan metrik atau grafik tiruan (*dummy*) agar seluruh angka "
        "di dashboard tetap dapat dipertanggungjawabkan terhadap data sumber."
    )

    col1, col2 = st.columns(2)
    with col1:
        st.subheader(":material/assignment: Status Sumber Analisis")
        st.markdown(
            "- **Notebook sumber:** `data-science/notebooks/03_event_sales_analysis.ipynb`\n"
            "- **Pertanyaan B1:** Performa rata-rata omzet per hari transaksi 8 event bazar & Top 3 produk per event (`31 Agu – 29 Okt 2026`).\n"
            "- **Pertanyaan C1:** Kontribusi kuantitas & omzet seluruh 11 kategori produk lintas kanal (Transmart vs Event)."
        )
    with col2:
        st.subheader(":material/build: Langkah Integrasi Berikutnya")
        st.markdown(
            "1. Tambahkan fungsi agregasi Event & Kategori pada `services/`.\n"
            "2. Bangun komponen grafik Plotly di `components/`.\n"
            "3. Hubungkan ke halaman ini tanpa mengubah logika halaman Konsinyasi Transmart."
        )


def render_forecasting_placeholder() -> None:
    """Render honest readiness view for Weekly Forecasting without dummy predictions."""
    st.title(":material/trending_up: Forecasting Mingguan Konsinyasi Transmart")
    st.caption("Slot halaman modular — menunggu integrasi endpoint layanan prediksi FastAPI.")
    st.info(
        "Tidak ada prediksi *dummy* yang ditampilkan pada halaman ini. Hasil peramalan akan tampil "
        "langsung setelah kontrak API inference selesai dihubungkan."
    )

    col1, col2 = st.columns(2)
    with col1:
        st.subheader(":material/model_training: Status Artefak Model")
        st.markdown(
            "- **Model terpilih:** `Adaptive50+Ridge(a=50.0)` `log1p` v1.1.0 (fitur `FS-02`: `product_id`, `lag_2`, `lag_3`, `rolling_mean_4`).\n"
            "- **Cakupan produk:** `12` SKU *eligible* + `40` SKU *fallback* pada kalender mingguan `W-TUE`.\n"
            "- **Evaluasi uji:** MAE `3,25`, WAPE `39,97%`, RMSE `4,18`, interval konformal `p10–p90`."
        )
    with col2:
        st.subheader(":material/cable: Ketergantungan Integrasi")
        st.markdown(
            "1. Finalisasi endpoint FastAPI prediksi di `ai-service/`.\n"
            "2. Kesepakatan status ketersediaan prediksi (riwayat kurang / input belum lengkap).\n"
            "3. Pengambilan hasil prediksi & interval `p10–p90` ke tampilan dashboard."
        )
