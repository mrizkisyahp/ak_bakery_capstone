from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import pytest
from streamlit.testing.v1 import AppTest

DASHBOARD_DIR = Path(__file__).resolve().parents[1] / "dashboard"
if str(DASHBOARD_DIR) not in sys.path:
    sys.path.insert(0, str(DASHBOARD_DIR))

from services.data_loader import (  # noqa: E402
    CANONICAL_COLUMNS,
    DataValidationError,
    build_upload_template_csv,
    load_local_transmart_data,
    parse_uploaded_transmart_csv,
)
from services.insights import (  # noqa: E402
    DATA_LIMITATIONS_NOTES,
    generate_quick_action_insights,
)
from services.transmart_metrics import (  # noqa: E402
    SEASONAL_CATEGORIES,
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
from components.theme import (  # noqa: E402
    PALETTE,
    QUADRANT_COLORS,
    TREND_STATUS_COLORS,
    apply_standard_layout,
    format_idr,
    format_int,
    format_pct,
)
from components.transmart_charts import (  # noqa: E402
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
from components.sidebar import (  # noqa: E402
    PAGE_EVENT_CATEGORY,
    PAGE_FORECASTING,
    PAGE_TRANSMART,
    resolve_uploaded_dataset,
)


def test_load_local_transmart_data_reconciles_with_notebook_02():
    dataset = load_local_transmart_data()
    df = dataset.df_transmart
    assert list(df.columns) == list(CANONICAL_COLUMNS)
    assert dataset.is_uploaded is False
    assert dataset.row_count == 2076
    assert dataset.unique_sales_count == 252
    assert len(df) == 2076
    assert int(df["quantity"].sum()) == 6461
    assert int(df["subtotal"].sum()) == 94979796
    assert int(df["hpp_total"].sum()) == 40983300
    assert df["transaction_date"].min() == pd.Timestamp("2026-01-13")
    assert df["transaction_date"].max() == pd.Timestamp("2026-12-01")
    assert int(df.isna().sum().sum()) == 0
    assert df["product_id"].nunique() == 53
    assert len(dataset.df_catalog_products) == 66


def test_parse_uploaded_clean_transmart_csv_matches_canonical_totals():
    raw_path = Path("data-science/datasets/raw/clean_transmart_transaction.csv")
    local = load_local_transmart_data()
    uploaded = parse_uploaded_transmart_csv(
        raw_path.read_bytes(), "clean_transmart_transaction.csv", local.df_catalog_products
    )
    assert uploaded.is_uploaded is True
    assert uploaded.row_count == 2076
    assert uploaded.unique_sales_count == 252
    assert int(uploaded.df_transmart["quantity"].sum()) == 6461
    assert int(uploaded.df_transmart["subtotal"].sum()) == 94979796
    assert uploaded.df_transmart["consignment_branch_name"].nunique() == 9
    assert "Bintaro Jakarta" in set(uploaded.df_transmart["consignment_branch_name"])


def test_parse_uploaded_joined_csv_and_bom_whitespace():
    csv_text = (
        "\ufefftransaction_date,product_id,product_name,category_name,"
        "consignment_branch_name,quantity,unit_price,unit_hpp\n"
        "2026-06-01, P016 , Double Choco Sweet Bread , sweet bread , "
        "Transmart Cibubur , 5 , 10000 , 4000 \n"
    ).encode("utf-8")
    ds = parse_uploaded_transmart_csv(csv_text, "custom.csv")
    assert ds.row_count == 1
    assert ds.df_transmart.iloc[0]["city"] == "Tidak diketahui"
    assert int(ds.df_transmart.iloc[0]["subtotal"]) == 50000
    assert int(ds.df_transmart.iloc[0]["hpp_total"]) == 20000


def test_build_upload_template_csv_roundtrip():
    template_bytes = build_upload_template_csv()
    ds = parse_uploaded_transmart_csv(template_bytes, "template.csv")
    assert ds.row_count >= 1
    assert list(ds.df_transmart.columns) == list(CANONICAL_COLUMNS)


def test_parse_uploaded_csv_rejects_invalid_inputs():
    with pytest.raises(DataValidationError, match="kosong"):
        parse_uploaded_transmart_csv(b"", "empty.csv")
    with pytest.raises(DataValidationError, match=".csv"):
        parse_uploaded_transmart_csv(b"a,b\n1,2\n", "bad.xlsx")
    with pytest.raises(DataValidationError, match="Kolom wajib"):
        parse_uploaded_transmart_csv(b"product_id,quantity\nP001,2\n", "missing.csv")
    bad_date = (
        b"transaction_date,product_id,product_name,category_name,"
        b"consignment_branch_name,quantity,unit_price,unit_hpp\n"
        b"bukan-tanggal,P001,Roti,sweet bread,Transmart Cibubur,2,10000,4000\n"
    )
    with pytest.raises(DataValidationError, match="transaction_date"):
        parse_uploaded_transmart_csv(bad_date, "bad_date.csv")
    for col_val, expected_col in [
        ("0,10000,4000", "quantity"),
        ("2,-100,4000", "unit_price"),
        ("2,10000,0", "unit_hpp"),
    ]:
        bad_num = (
            "transaction_date,product_id,product_name,category_name,"
            "consignment_branch_name,quantity,unit_price,unit_hpp\n"
            f"2026-06-01,P001,Roti,sweet bread,Transmart Cibubur,{col_val}\n"
        ).encode("utf-8")
        with pytest.raises(DataValidationError, match=expected_col):
            parse_uploaded_transmart_csv(bad_num, f"bad_{expected_col}.csv")


def test_metrics_pareto_a1_reconciles_with_notebook_02():
    ds = load_local_transmart_data()
    res = compute_pareto(ds.df_transmart, threshold_pct=80.0)
    df_p = res["df_pareto"]
    assert res["total_qty"] == 6461
    assert res["top10_qty"] == 4945
    assert res["top10_share_pct"] == pytest.approx(76.54, abs=0.01)
    assert res["threshold_rank"] == 12
    assert res["threshold_row"]["product_id"] == "P001"
    assert res["threshold_row"]["cumulative_pct"] == pytest.approx(81.04, abs=0.01)
    assert df_p["cumulative_pct"].iloc[-1] == pytest.approx(100.0, abs=1e-6)
    drill = compute_product_drilldown(ds.df_transmart, "P016")
    assert int(drill["weekly"]["qty"].sum()) == 666
    assert int(drill["by_branch"]["qty"].sum()) == 666


def test_metrics_weekly_trend_a2_reconciles_with_notebook_02():
    ds = load_local_transmart_data()
    res = compute_weekly_trend(ds.df_transmart, num_weeks=4, threshold_pct=25.0)
    assert res["is_window_valid"] is True
    assert res["prev_total_qty"] == 343
    assert res["last_total_qty"] == 403
    assert res["overall_pct_change"] == pytest.approx(17.49, abs=0.05)
    assert len(res["df_active"]) == 20
    assert len(res["df_new_products"]) == 1
    assert res["df_new_products"].iloc[0]["product_id"] == "P065"
    assert res["inactive_count"] == 33
    status_counts = res["df_compared"]["trend_status"].value_counts().to_dict()
    assert status_counts["Naik Signifikan"] == 8
    assert status_counts["Turun Signifikan"] == 2
    assert status_counts["Stabil"] == 9
    assert not np.isinf(res["df_compared"]["pct_change"]).any()


def test_metrics_gross_profit_c2_reconciles_with_notebook_02():
    ds = load_local_transmart_data()
    res = compute_gross_profit(ds.df_transmart, ds.df_catalog_products)
    assert res["total_est_profit"] == 53968746
    assert res["total_hist_profit"] == 53996496
    assert res["diff_vs_historical"] == -27750
    assert set(res["df_price_reconciliation"]["product_id"]) == {"P018", "P062"}
    assert res["median_qty"] == pytest.approx(17.0, abs=1e-6)
    assert res["median_unit_margin"] == pytest.approx(24869.0, abs=1e-6)
    quad_counts = res["df_quadrant_summary"].set_index("quadrant")["product_count"].to_dict()
    assert sum(quad_counts.values()) == 53
    assert list(quad_counts.values()) == [5, 23, 22, 3]
    k4_ids = set(
        res["df_profit"][res["df_profit"]["quadrant"].str.startswith("Kuadran 4")]["product_id"]
    )
    assert k4_ids == {"P025", "P030", "P029"}
    assert len(res["df_unsold_catalog"]) == 13


def test_metrics_branch_performance_a3_reconciles_with_notebook_02():
    ds = load_local_transmart_data()
    res = compute_branch_performance(
        ds.df_transmart, min_active_weeks=10, top_n=5, include_short_sample=True
    )
    df_b = res["df_branches"]
    assert len(df_b) == 9
    assert int(df_b["total_qty"].sum()) == 6461
    assert int(df_b["total_revenue"].sum()) == 94979796
    top_row = df_b.iloc[0]
    assert top_row["consignment_branch_name"] == "Transmart Cibubur"
    assert int(top_row["active_weeks"]) == 45
    assert top_row["avg_qty_per_active_week"] == pytest.approx(46.98, abs=0.01)
    assert top_row["avg_revenue_per_active_week"] == pytest.approx(609233.93, abs=0.1)
    assert set(res["short_sample_branches"]) == {"Transmart Bekasi Juanda", "Cilandak"}
    kokas_top5 = res["df_branch_top_products"][
        res["df_branch_top_products"]["consignment_branch_name"] == "Kota Kasablanka"
    ]
    assert len(kokas_top5) == 5
    assert (kokas_top5["category_name"] == "white bread").all()
    assert res["df_heatmap_matrix"].shape == (9, 10)
    drill = compute_branch_drilldown(ds.df_transmart, "Transmart Cibubur", top_n=5)
    assert len(drill["top_products"]) == 5
    assert int(drill["weekly"]["qty"].sum()) == 2114


def test_metrics_pulse_and_filters_edge_cases():
    ds = load_local_transmart_data()
    kpis = compute_pulse_kpis(ds.df_transmart, ds.df_catalog_products)
    assert kpis["total_qty"] == 6461
    assert kpis["total_revenue"] == 94979796
    assert kpis["est_gross_profit"] == 53968746
    assert kpis["top_branch_name"] == "Transmart Cibubur"
    assert len(compute_pulse_timeline(ds.df_transmart, "M")) == 12

    df_daily = apply_global_filters(ds.df_transmart, category_mode="daily")
    assert not df_daily["category_name"].isin(SEASONAL_CATEGORIES).any()

    df_empty = apply_global_filters(
        ds.df_transmart, date_range=(date(2025, 1, 1), date(2025, 1, 5))
    )
    assert df_empty.empty
    assert compute_pulse_kpis(df_empty, ds.df_catalog_products)["total_qty"] == 0
    assert compute_pareto(df_empty)["df_pareto"].empty
    assert compute_weekly_trend(df_empty)["is_window_valid"] is False
    assert compute_gross_profit(df_empty, ds.df_catalog_products)["df_profit"].empty
    assert compute_branch_performance(df_empty)["df_branches"].empty

    df_short = apply_global_filters(
        ds.df_transmart, date_range=(date(2026, 11, 10), date(2026, 11, 30))
    )
    short_trend = compute_weekly_trend(df_short, num_weeks=4)
    assert short_trend["is_window_valid"] is False
    assert short_trend["required_span_days"] == 56

    df_jan_apr = apply_global_filters(
        ds.df_transmart, date_range=(date(2026, 1, 13), date(2026, 4, 30))
    )
    profit_jan_apr = compute_gross_profit(df_jan_apr, ds.df_catalog_products)
    p062_row = profit_jan_apr["df_profit"][profit_jan_apr["df_profit"]["product_id"] == "P062"]
    assert int(p062_row.iloc[0]["latest_unit_price"]) == 20000


def test_theme_formatters_and_palette():
    assert format_idr(53968746) == "Rp 53.968.746"
    assert format_idr(-27750) == "-Rp 27.750"
    assert format_pct(17.49, signed=True) == "+17,5%"
    assert format_pct(None) == "-"
    assert format_int(6461) == "6.461"
    assert PALETTE["primary_blue"] == "#1D4ED8"
    assert PALETTE["positive"] == "#16A34A"
    assert PALETTE["warning"] == "#DC2626"
    assert len(QUADRANT_COLORS) == 4
    assert len(TREND_STATUS_COLORS) == 4


def test_dynamic_insights_reflect_default_and_empty_states():
    assert len(DATA_LIMITATIONS_NOTES) == 5
    ds = load_local_transmart_data()
    pareto = compute_pareto(ds.df_transmart)
    trend = compute_weekly_trend(ds.df_transmart)
    profit = compute_gross_profit(ds.df_transmart, ds.df_catalog_products)
    branch = compute_branch_performance(ds.df_transmart)

    items = generate_quick_action_insights(pareto, trend, profit, branch)
    assert len(items) == 4
    combined_text = " ".join(f"{item['title']} {item['detail']}" for item in items)
    assert "12 produk" in combined_text
    assert "+25%" in combined_text
    assert "8 produk" in combined_text
    assert "P025" in combined_text and "P030" in combined_text and "P029" in combined_text
    assert "Transmart Cibubur" in combined_text
    assert "Kota Kasablanka" in combined_text

    df_empty = ds.df_transmart.iloc[0:0]
    empty_items = generate_quick_action_insights(
        compute_pareto(df_empty),
        compute_weekly_trend(df_empty),
        compute_gross_profit(df_empty, ds.df_catalog_products),
        compute_branch_performance(df_empty),
    )
    assert len(empty_items) == 4
    assert all(item["detail"] for item in empty_items)


def test_all_plotly_charts_build_on_default_data():
    ds = load_local_transmart_data()
    df = ds.df_transmart
    timeline = compute_pulse_timeline(df, granularity="W-TUE")
    pareto = compute_pareto(df)
    p_drill = compute_product_drilldown(df, "P016")
    trend = compute_weekly_trend(df)
    profit = compute_gross_profit(df, ds.df_catalog_products)
    branch = compute_branch_performance(df)
    b_drill = compute_branch_drilldown(df, "Transmart Cibubur")

    pulse_fig = build_pulse_timeline_chart(timeline, metric="qty", granularity="W-TUE")
    assert isinstance(pulse_fig, go.Figure)
    assert len(pulse_fig.data) == 1

    scatter_fig, fell_back = build_quadrant_scatter_chart(
        profit["df_profit"], profit["median_qty"], profit["median_unit_margin"], use_log_scale=True
    )
    assert isinstance(scatter_fig, go.Figure)
    assert fell_back is False
    assert scatter_fig.layout.xaxis.type == "log"
    assert scatter_fig.layout.yaxis.type == "log"

    other_figs = [
        build_pareto_chart(pareto["df_pareto"], top_n=15, threshold_pct=80.0, threshold_row=pareto["threshold_row"]),
        build_category_share_chart(pareto["df_categories"]),
        build_product_weekly_chart(p_drill["weekly"], "P016 - Double Choco Sweet Bread"),
        build_product_branch_chart(p_drill["by_branch"], "P016 - Double Choco Sweet Bread"),
        build_diverging_trend_chart(trend["df_compared"], threshold_pct=25.0),
        build_dumbbell_volume_chart(trend["df_compared"], num_weeks=4),
        build_top_bottom_profit_chart(profit["df_profit"]),
        build_quadrant_summary_chart(profit["df_quadrant_summary"]),
        build_branch_performance_chart(branch["df_branches"], min_active_weeks=10),
        build_branch_product_heatmap(branch["df_heatmap_matrix"], branch["df_heatmap_qty_matrix"]),
        build_branch_top_products_chart(b_drill["top_products"], "Transmart Cibubur"),
        build_branch_weekly_chart(b_drill["weekly"], "Transmart Cibubur"),
    ]
    for fig in other_figs:
        assert isinstance(fig, go.Figure)
        assert len(fig.data) >= 1


def test_quadrant_scatter_falls_back_to_linear_when_non_positive_values():
    df_neg = pd.DataFrame(
        [
            {
                "product_id": "P999",
                "product_name": "Promo Rugi",
                "category_name": "sweet bread",
                "total_qty": 10,
                "latest_unit_price": 4000,
                "unit_hpp": 4500,
                "est_unit_gross_profit": -500,
                "margin_pct": -12.5,
                "est_total_gross_profit": -5000,
                "quadrant": "Kuadran 4: Perlu Evaluasi (Volume Rendah, Margin Lebih Rendah)",
            }
        ]
    )
    fig, fell_back = build_quadrant_scatter_chart(
        df_neg, median_qty=10.0, median_unit_margin=-500.0, use_log_scale=True
    )
    assert isinstance(fig, go.Figure)
    assert fell_back is True
    assert fig.layout.xaxis.type == "linear"
    assert fig.layout.yaxis.type == "linear"


def test_all_plotly_charts_handle_empty_dataframes_safely():
    ds = load_local_transmart_data()
    df_empty = ds.df_transmart.iloc[0:0]
    timeline = compute_pulse_timeline(df_empty)
    pareto = compute_pareto(df_empty)
    p_drill = compute_product_drilldown(df_empty, "P016")
    trend = compute_weekly_trend(df_empty)
    profit = compute_gross_profit(df_empty, ds.df_catalog_products)
    branch = compute_branch_performance(df_empty)
    b_drill = compute_branch_drilldown(df_empty, "Transmart Cibubur")

    scatter_fig, fell_back = build_quadrant_scatter_chart(
        profit["df_profit"], 0.0, 0.0, use_log_scale=True
    )
    assert isinstance(scatter_fig, go.Figure)
    assert fell_back is False
    assert len(scatter_fig.layout.annotations) >= 1

    empty_figs = [
        build_pulse_timeline_chart(timeline),
        build_pareto_chart(pareto["df_pareto"]),
        build_category_share_chart(pareto["df_categories"]),
        build_product_weekly_chart(p_drill["weekly"], "P016"),
        build_product_branch_chart(p_drill["by_branch"], "P016"),
        build_diverging_trend_chart(trend["df_compared"]),
        build_dumbbell_volume_chart(trend["df_compared"]),
        build_top_bottom_profit_chart(profit["df_profit"]),
        build_quadrant_summary_chart(profit["df_quadrant_summary"]),
        build_branch_performance_chart(branch["df_branches"]),
        build_branch_product_heatmap(branch["df_heatmap_matrix"], branch["df_heatmap_qty_matrix"]),
        build_branch_top_products_chart(b_drill["top_products"], "Transmart Cibubur"),
        build_branch_weekly_chart(b_drill["weekly"], "Transmart Cibubur"),
    ]
    for fig in empty_figs:
        assert isinstance(fig, go.Figure)
        assert len(fig.layout.annotations) >= 1


def test_resolve_uploaded_dataset_falls_back_cleanly_on_invalid_csv():
    class _FakeUpload:
        def __init__(self, name: str, data: bytes) -> None:
            self.name = name
            self._data = data

        def getvalue(self) -> bytes:
            return self._data

    default_ds = load_local_transmart_data()
    resolved, err = resolve_uploaded_dataset(
        _FakeUpload("rusak.csv", b"bad,cols\n1,2\n"), default_ds
    )
    assert resolved is default_ds
    assert err is not None and "Kolom wajib" in err


def test_app_navigation_and_placeholder_pages_have_no_dummy_data():
    at = AppTest.from_file(str(DASHBOARD_DIR / "app.py"), default_timeout=20).run()
    assert not at.exception
    assert any(r.key == "nav_page" for r in at.sidebar.radio)

    at.sidebar.radio(key="nav_page").set_value(PAGE_EVENT_CATEGORY).run()
    assert not at.exception
    titles_text = " ".join(h.value for h in at.title) + " " + " ".join(m.value for m in at.markdown)
    assert "Event & Kategori" in titles_text
    assert "18.450.000" not in titles_text
    assert "6.820.000" not in titles_text
    assert not any(ms.key == "filter_branches" for ms in at.sidebar.multiselect)

    at.sidebar.radio(key="nav_page").set_value(PAGE_FORECASTING).run()
    assert not at.exception
    fc_text = " ".join(h.value for h in at.title) + " " + " ".join(m.value for m in at.markdown)
    assert "Forecasting Mingguan" in fc_text
    assert "Adaptive50+Ridge" in fc_text
    assert "18.450.000" not in fc_text


def test_transmart_page_default_render_and_interactions():
    at = AppTest.from_file(str(DASHBOARD_DIR / "app.py"), default_timeout=25).run()
    assert not at.exception
    assert not at.error

    metric_blob = " ".join(f"{m.label} {m.value} {m.delta}" for m in at.metric)
    text_blob = " ".join(m.value for m in at.markdown) + " " + " ".join(s.value for s in at.subheader)
    assert "6.461" in metric_blob
    assert "Rp 94.979.796" in metric_blob
    assert "Rp 53.968.746" in metric_blob
    assert "Estimasi Laba Kotor" in metric_blob
    assert "Transmart Cibubur" in metric_blob
    assert "Sorotan Aksi Cepat" in text_blob

    at.sidebar.radio(key="filter_category_mode").set_value("Produk Harian Saja").run()
    assert not at.exception
    daily_metric_blob = " ".join(f"{m.label} {m.value}" for m in at.metric)
    assert "6.461" not in daily_metric_blob

    at.sidebar.multiselect(key="filter_branches").set_value(["Kota Kasablanka"]).run()
    assert not at.exception
    info_blob = " ".join(i.value for i in at.info)
    assert "minimal 2 cabang" in info_blob

    at.sidebar.date_input(key="filter_date_range").set_value(
        (date(2026, 11, 10), date(2026, 11, 30))
    ).run()
    assert not at.exception
    assert len(at.warning) >= 1

    at.sidebar.button(key="reset_filters_btn").click().run()
    assert not at.exception
    reset_metric_blob = " ".join(f"{m.label} {m.value}" for m in at.metric)
    assert "6.461" in reset_metric_blob


def test_parse_uploaded_csv_handles_blank_branch_code_duplicate_aliases_and_inf_dates():
    # Critical #1: blank/NaN branch_code must raise DataValidationError, not turn into "nan"
    blank_branch = (
        b"transaction_date,product_id,product_name,category,qty,price,hpp,branch_code\n"
        b"2026-06-01,P016,Double Choco Sweet Bread,sweet bread,5,10000,4000,\n"
    )
    with pytest.raises(DataValidationError, match="branch_code|consignment_branch_name"):
        parse_uploaded_transmart_csv(blank_branch, "blank_branch.csv")

    # Critical #2: canonical + alias columns present simultaneously (e.g. unit_price + price)
    both_cols = (
        b"transaction_date,product_id,product_name,category_name,consignment_branch_name,"
        b"quantity,unit_price,price,unit_hpp,hpp\n"
        b"2026-06-01 14:30:00,P016,Double Choco Sweet Bread,sweet bread,Transmart Cibubur,"
        b"4,10000,14000,4000,4000\n"
    )
    ds = parse_uploaded_transmart_csv(both_cols, "both_cols.csv")
    assert ds.row_count == 1
    assert int(ds.df_transmart.iloc[0]["unit_price"]) == 10000
    assert ds.df_transmart.iloc[0]["transaction_date"] == pd.Timestamp("2026-06-01")

    # Important #3: +inf and sub-0.5 fractional quantity must be rejected
    inf_csv = (
        b"transaction_date,product_id,product_name,category_name,consignment_branch_name,"
        b"quantity,unit_price,unit_hpp\n"
        b"2026-06-01,P016,Roti,sweet bread,Transmart Cibubur,inf,10000,4000\n"
    )
    with pytest.raises(DataValidationError, match="quantity"):
        parse_uploaded_transmart_csv(inf_csv, "inf_qty.csv")

    small_qty_csv = (
        b"transaction_date,product_id,product_name,category_name,consignment_branch_name,"
        b"quantity,unit_price,unit_hpp\n"
        b"2026-06-01,P016,Roti,sweet bread,Transmart Cibubur,0.4,10000,4000\n"
    )
    with pytest.raises(DataValidationError, match="quantity"):
        parse_uploaded_transmart_csv(small_qty_csv, "small_qty.csv")


def test_branch_performance_handles_inconsistent_city_for_same_branch():
    # Important #2: inconsistent city / branch_id for same branch name must not crash .pivot()
    df_dup_city = pd.DataFrame(
        [
            {
                "sale_id": "S1",
                "transaction_date": pd.Timestamp("2026-06-01"),
                "product_id": "P016",
                "product_name": "Double Choco Sweet Bread",
                "category_name": "sweet bread",
                "branch_id": 1,
                "consignment_branch_name": "Transmart Cibubur",
                "city": "Depok",
                "quantity": 10,
                "unit_price": 10000,
                "unit_hpp": 4000,
                "subtotal": 100000,
                "hpp_total": 40000,
            },
            {
                "sale_id": "S2",
                "transaction_date": pd.Timestamp("2026-06-08"),
                "product_id": "P024",
                "product_name": "Double Cheese Sweet Bread",
                "category_name": "sweet bread",
                "branch_id": 99,
                "consignment_branch_name": "Transmart Cibubur",
                "city": "Tidak diketahui",
                "quantity": 6,
                "unit_price": 10000,
                "unit_hpp": 4000,
                "subtotal": 60000,
                "hpp_total": 24000,
            },
            {
                "sale_id": "S3",
                "transaction_date": pd.Timestamp("2026-06-08"),
                "product_id": "P006",
                "product_name": "Milk Cheese White Bread",
                "category_name": "white bread",
                "branch_id": 5,
                "consignment_branch_name": "Kota Kasablanka",
                "city": "Jakarta Selatan",
                "quantity": 8,
                "unit_price": 25000,
                "unit_hpp": 9900,
                "subtotal": 200000,
                "hpp_total": 79200,
            },
        ]
    )
    res = compute_branch_performance(df_dup_city)
    assert len(res["df_branches"]) == 2
    assert not res["df_heatmap_matrix"].empty


def test_sidebar_resets_date_range_when_dataset_source_changes():
    # Important #1: switching back from a 1-day range/source to full local dataset must not keep stale date bounds
    from components.sidebar import sync_dataset_filter_state

    state_dict: dict = {"filter_date_range": (date(2026, 12, 1), date(2026, 12, 1))}
    sync_dataset_filter_state(
        state_dict,
        dataset_signature=("CSV Unggahan: template.csv", 2, date(2026, 12, 1), date(2026, 12, 1)),
        min_date=date(2026, 12, 1),
        max_date=date(2026, 12, 1),
    )
    sync_dataset_filter_state(
        state_dict,
        dataset_signature=("Dataset Lokal (datasets/processed/relational/)", 2076, date(2026, 1, 13), date(2026, 12, 1)),
        min_date=date(2026, 1, 13),
        max_date=date(2026, 12, 1),
    )
    assert "filter_date_range" not in state_dict


def test_dashboard_has_zero_emoticons_and_forces_light_mode():
    import ast
    import re

    emoji_pattern = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]")
    for py_file in sorted(DASHBOARD_DIR.rglob("*.py")):
        content = py_file.read_text(encoding="utf-8")
        assert not emoji_pattern.search(content), f"Ditemukan emotikon pada {py_file}"

    repo_root = DASHBOARD_DIR.parents[1]
    for cfg_path in (
        repo_root / ".streamlit" / "config.toml",
        DASHBOARD_DIR.parent / ".streamlit" / "config.toml",
    ):
        assert cfg_path.exists(), f"Config Streamlit tidak ditemukan: {cfg_path}"
        cfg_text = cfg_path.read_text(encoding="utf-8")
        assert 'base = "light"' in cfg_text
        assert 'backgroundColor = "#FAF9F5"' in cfg_text
        assert 'primaryColor = "#9A1D22"' in cfg_text

    fig = apply_standard_layout(go.Figure(), "Judul Uji")
    assert fig.layout.paper_bgcolor == "#FFFFFF"
    assert fig.layout.plot_bgcolor == "#FFFFFF"
    assert fig.layout.font.size >= 13
    assert fig.layout.title.font.size >= 16

    transmart_page_src = (DASHBOARD_DIR / "pages_view" / "transmart_page.py").read_text(
        encoding="utf-8"
    )
    tree = ast.parse(transmart_page_src)
    plotly_calls = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == "plotly_chart"
    ]
    assert len(plotly_calls) >= 10
    for call in plotly_calls:
        has_theme_none = any(
            kw.arg == "theme"
            and isinstance(kw.value, ast.Constant)
            and kw.value.value is None
            for kw in call.keywords
        )
        assert has_theme_none, f"st.plotly_chart baris {call.lineno} wajib memakai theme=None"


def test_quadrant_scatter_centers_median_at_exact_midpoint_and_avoids_log_bug():
    import math

    ds = load_local_transmart_data()
    profit = compute_gross_profit(ds.df_transmart, ds.df_catalog_products)
    df_p = profit["df_profit"]
    med_q = profit["median_qty"]
    med_m = profit["median_unit_margin"]

    fig_log, fell_back = build_quadrant_scatter_chart(
        df_p, med_q, med_m, use_log_scale=True
    )
    assert fell_back is False
    assert fig_log.layout.xaxis.type == "log"
    assert fig_log.layout.yaxis.type == "log"
    xr = list(fig_log.layout.xaxis.range)
    yr = list(fig_log.layout.yaxis.range)
    assert len(xr) == 2 and len(yr) == 2
    assert xr[1] < 5.0 and yr[1] < 7.0
    assert 0.5 * (xr[0] + xr[1]) == pytest.approx(math.log10(med_q), abs=1e-6)
    assert 0.5 * (yr[0] + yr[1]) == pytest.approx(math.log10(med_m), abs=1e-6)

    ann_texts = " ".join(a.text for a in fig_log.layout.annotations)
    for k in ("KUADRAN 1", "KUADRAN 2", "KUADRAN 3", "KUADRAN 4"):
        assert k in ann_texts
    for a in fig_log.layout.annotations:
        if "KUADRAN " in (a.text or ""):
            assert a.xref == "paper" and a.yref == "paper"

    fig_lin, fell_back_lin = build_quadrant_scatter_chart(
        df_p, med_q, med_m, use_log_scale=False
    )
    assert fell_back_lin is False
    assert fig_lin.layout.xaxis.type == "linear"
    assert fig_lin.layout.yaxis.type == "linear"
    lxr = list(fig_lin.layout.xaxis.range)
    lyr = list(fig_lin.layout.yaxis.range)
    assert 0.5 * (lxr[0] + lxr[1]) == pytest.approx(med_q, abs=1e-6)
    assert 0.5 * (lyr[0] + lyr[1]) == pytest.approx(med_m, abs=1e-6)
