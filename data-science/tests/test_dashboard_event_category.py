from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import pandas as pd
import plotly.graph_objects as go
import pytest
from streamlit.testing.v1 import AppTest

DASHBOARD_DIR = Path(__file__).resolve().parents[1] / "dashboard"
if str(DASHBOARD_DIR) not in sys.path:
    sys.path.insert(0, str(DASHBOARD_DIR))

from components.event_category_charts import (  # noqa: E402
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
from components.sidebar import (  # noqa: E402
    PAGE_EVENT_CATEGORY,
    PERIOD_PRESET_EVENT,
    _EVENT_RESETTABLE_WIDGET_KEYS,
    _RESETTABLE_WIDGET_KEYS,
    resolve_uploaded_event_dataset,
)
from components.theme import (  # noqa: E402
    CATEGORY_COLORS,
    CHANNEL_COLORS,
    DARK_BG,
    DARK_INK,
    EVENT_RELIABILITY_COLORS,
    apply_standard_layout,
    get_theme_css,
)
from services.data_loader import DataValidationError  # noqa: E402
from services.event_category_insights import (  # noqa: E402
    EVENT_CATEGORY_LIMITATIONS_NOTES,
    generate_event_category_insights,
)
from services.event_category_loader import (  # noqa: E402
    ALL_SALES_COLUMNS,
    build_event_upload_template_csv,
    load_local_all_channels_data,
    normalize_event_name,
    parse_uploaded_event_csv,
)
from services.event_category_metrics import (  # noqa: E402
    RELIABILITY_SINGLE_DAY,
    RELIABILITY_STABLE,
    RELIABILITY_TINY,
    apply_event_category_filters,
    compute_category_contribution,
    compute_event_category_pulse,
    compute_event_daily_timeline,
    compute_event_performance,
    compute_event_top_products,
)


def test_load_local_all_channels_data_reconciles_with_notebook_03():
    ds = load_local_all_channels_data()
    df = ds.df_all_sales
    assert list(df.columns) == list(ALL_SALES_COLUMNS)
    assert ds.is_uploaded is False
    assert ds.row_count == 2463
    assert ds.unique_sales_count == 639
    assert int(df["quantity"].sum()) == 6995
    assert int(df["subtotal"].sum()) == 105189621
    assert int(df["hpp_total"].sum()) == 44535300
    assert df["transaction_date"].min() == pd.Timestamp("2026-01-13")
    assert df["transaction_date"].max() == pd.Timestamp("2026-12-01")
    assert len(ds.df_categories) == 11
    assert len(ds.df_event_periods) == 10
    ev = df[df["channel_kind"] == "EVENT"]
    assert len(ev) == 387
    assert int(ev["sale_id"].nunique()) == 387
    assert int(ev["quantity"].sum()) == 534
    assert int(ev["subtotal"].sum()) == 10209825
    assert ev["event_name"].nunique() == 8


def test_parse_uploaded_raw_event_csv_normalizes_and_resolves_categories():
    assert normalize_event_name("  ICE_BSD  ") == "ICE BSD"
    local = load_local_all_channels_data()
    raw_path = Path(__file__).resolve().parents[1] / "datasets" / "raw" / "clean_event_transaction.csv"
    uploaded = parse_uploaded_event_csv(
        raw_path.read_bytes(), "clean_event_transaction.csv", fallback_dataset=local
    )
    assert uploaded.is_uploaded is True
    ev = uploaded.df_all_sales[uploaded.df_all_sales["channel_kind"] == "EVENT"]
    # 393 raw rows minus 6 zero-price complimentary rows = 387 paid rows, 534 qty
    assert len(ev) == 387
    assert int(ev["quantity"].sum()) == 534
    assert int(ev["subtotal"].sum()) == 10521625
    assert "ICE BSD" in set(ev["event_name"])
    assert "ICE_BSD" not in set(ev["event_name"])
    assert (ev["category_name"].str.strip() != "").all()
    mb = uploaded.df_all_sales[uploaded.df_all_sales["channel_kind"] == "CONSIGNMENT"]
    assert len(mb) == 2076


def test_build_event_upload_template_csv_roundtrip():
    local = load_local_all_channels_data()
    ds = parse_uploaded_event_csv(
        build_event_upload_template_csv(), "template_event.csv", fallback_dataset=local
    )
    assert ds.is_uploaded is True
    ev = ds.df_all_sales[ds.df_all_sales["channel_kind"] == "EVENT"]
    assert len(ev) == 3
    assert list(ds.df_all_sales.columns) == list(ALL_SALES_COLUMNS)


def test_parse_uploaded_event_csv_rejects_invalid_inputs():
    local = load_local_all_channels_data()
    with pytest.raises(DataValidationError, match="kosong"):
        parse_uploaded_event_csv(b"", "empty.csv", local)
    with pytest.raises(DataValidationError, match=r"\.csv"):
        parse_uploaded_event_csv(b"a,b\n1,2\n", "bad.xlsx", local)
    with pytest.raises(DataValidationError, match="Kolom wajib"):
        parse_uploaded_event_csv(b"event,qty\nSMESCO,2\n", "missing.csv", local)
    bad_date = (
        b"transaction_date,event_name,product_id,product_name,category_name,quantity,unit_price,unit_hpp\n"
        b"bukan-tanggal,SMESCO,P014,Original Salt Bread,salt bread,2,16000,4000\n"
    )
    with pytest.raises(DataValidationError, match="transaction_date"):
        parse_uploaded_event_csv(bad_date, "bad_date.csv", local)
    bad_prod = (
        b"transaction_date,event,product_id,product_clean,qty,price,hpp\n"
        b"2026-10-15,KEMENHUT,P999,Unknown Bread,2,16000,4000\n"
    )
    with pytest.raises(DataValidationError, match="category_name|P999"):
        parse_uploaded_event_csv(bad_prod, "unknown_prod.csv", local)
    bad_qty = (
        b"transaction_date,event_name,product_id,product_name,category_name,quantity,unit_price,unit_hpp\n"
        b"2026-10-15,KEMENHUT,P014,Original Salt Bread,salt bread,0,16000,4000\n"
    )
    with pytest.raises(DataValidationError, match="quantity"):
        parse_uploaded_event_csv(bad_qty, "bad_qty.csv", local)
    neg_price = (
        b"transaction_date,event_name,product_id,product_name,category_name,quantity,unit_price,unit_hpp\n"
        b"2026-10-15,KEMENHUT,P014,Original Salt Bread,salt bread,2,-500,4000\n"
    )
    with pytest.raises(DataValidationError, match="unit_price"):
        parse_uploaded_event_csv(neg_price, "neg_price.csv", local)


def test_metrics_event_performance_p4_reconciles_with_notebook_03():
    ds = load_local_all_channels_data()
    res = compute_event_performance(ds.df_all_sales, ds.df_event_periods, day_basis="transaction")
    df_ev = res["df_events"]

    assert res["has_event_data"] is True
    assert res["total_trx"] == 387
    assert res["total_qty"] == 534
    assert int(res["total_omzet"]) == 10209825
    assert res["total_trx_days"] == 17
    assert res["total_sched_days"] == 19
    assert df_ev["event_name"].tolist() == [
        "KEMENHUT",
        "MENARA MERDEKA",
        "DETOS",
        "BRILIAN",
        "WALKOT",
        "BMS",
        "SMESCO",
        "ICE BSD",
    ]

    by_name = df_ev.set_index("event_name")
    assert by_name.loc["KEMENHUT", "omzet_day"] == pytest.approx(1384000.0)
    assert by_name.loc["KEMENHUT", "qty_day"] == pytest.approx(66.0)
    assert by_name.loc["KEMENHUT", "reliability"] == RELIABILITY_SINGLE_DAY

    assert int(by_name.loc["MENARA MERDEKA", "omzet"]) == 1961600
    assert int(by_name.loc["MENARA MERDEKA", "qty"]) == 103
    assert by_name.loc["MENARA MERDEKA", "omzet_day"] == pytest.approx(980800.0)
    assert by_name.loc["MENARA MERDEKA", "qty_day"] == pytest.approx(51.5)
    assert by_name.loc["MENARA MERDEKA", "reliability"] == RELIABILITY_STABLE

    assert int(by_name.loc["BMS", "sched_days"]) == 4
    assert int(by_name.loc["BMS", "trx_days"]) == 2
    assert by_name.loc["BMS", "omzet_day"] == pytest.approx(447700.0)

    assert int(by_name.loc["SMESCO", "n_periods"]) == 3
    assert int(by_name.loc["SMESCO", "trx_days"]) == 3
    assert by_name.loc["SMESCO", "omzet_day"] == pytest.approx(394908.33, abs=0.1)

    assert int(by_name.loc["ICE BSD", "n_trx"]) == 3
    assert by_name.loc["ICE BSD", "omzet_day"] == pytest.approx(159800.0)
    assert by_name.loc["ICE BSD", "reliability"] == RELIABILITY_TINY

    # Scheduled day basis moves BMS below SMESCO
    res_sched = compute_event_performance(ds.df_all_sales, ds.df_event_periods, day_basis="scheduled")
    df_sched = res_sched["df_events"]
    bms_sched = df_sched[df_sched["event_name"] == "BMS"].iloc[0]
    assert bms_sched["omzet_day"] == pytest.approx(223850.0)
    assert df_sched["event_name"].tolist().index("BMS") > df_sched["event_name"].tolist().index("SMESCO")

    # Hide tiny sample removes ICE BSD
    res_no_tiny = compute_event_performance(
        ds.df_all_sales, ds.df_event_periods, hide_tiny_sample=True
    )
    assert len(res_no_tiny["df_events"]) == 7
    assert "ICE BSD" not in set(res_no_tiny["df_events"]["event_name"])


def test_metrics_event_top_products_and_heatmap_reconcile_with_notebook_03():
    ds = load_local_all_channels_data()
    ev_perf = compute_event_performance(ds.df_all_sales, ds.df_event_periods)
    ev_order = ev_perf["df_events"]["event_name"].tolist()
    top_res = compute_event_top_products(ds.df_all_sales, event_order=ev_order, top_n=3)
    df_top3 = top_res["df_top_n"]

    kem = df_top3[df_top3["event_name"] == "KEMENHUT"]
    assert kem.iloc[0]["product_name"] == "Original Salt Bread"
    assert int(kem.iloc[0]["qty"]) == 23
    assert int(kem.iloc[0]["omzet"]) == 366000

    mm = df_top3[df_top3["event_name"] == "MENARA MERDEKA"]
    assert list(zip(mm["product_name"], mm["qty"])) == [
        ("Original Salt Bread", 40),
        ("Garlic Cheese Salt Bread", 14),
        ("Cranberry Cheese Sourdough", 9),
    ]

    # Tie-break checks (qty tie broken by omzet descending)
    br = df_top3[df_top3["event_name"] == "BRILIAN"]
    assert br.iloc[1]["product_name"] == "Cranberry Choco Sourdough"
    assert int(br.iloc[1]["omzet"]) == 146400
    assert br.iloc[2]["product_name"] == "Smoke Beef Personal Sweet Bread"
    assert int(br.iloc[2]["omzet"]) == 112500

    dt = df_top3[df_top3["event_name"] == "DETOS"]
    assert dt.iloc[1]["product_name"] == "Garlic Cheese Salt Bread"
    assert int(dt.iloc[1]["omzet"]) == 75000
    assert dt.iloc[2]["product_name"] == "Smoke Beef Personal Sweet Bread"
    assert int(dt.iloc[2]["omzet"]) == 52500

    assert top_res["df_heatmap_qty"].shape == (8, 11)
    assert top_res["df_overall_top_products"].iloc[0]["product_name"] == "Original Salt Bread"
    assert int(top_res["df_overall_top_products"].iloc[0]["qty"]) == 113
    assert int(top_res["df_overall_top_products"].iloc[0]["n_events"]) == 6


def test_metrics_category_contribution_p5_reconciles_with_notebook_03():
    ds = load_local_all_channels_data()
    cat_res = compute_category_contribution(
        ds.df_all_sales, ds.df_categories, include_zero_categories=True
    )
    df_cat = cat_res["df_categories_stat"].set_index("category_name")

    assert len(df_cat) == 11
    assert cat_res["total_qty"] == 6995
    assert int(cat_res["total_omzet"]) == 105189621
    assert "est_gross_profit" not in df_cat.columns

    assert int(df_cat.loc["sweet bread", "qty"]) == 5115
    assert df_cat.loc["sweet bread", "qty_pct"] == pytest.approx(73.12, abs=0.02)
    assert int(df_cat.loc["sweet bread", "omzet"]) == 50227575
    assert df_cat.loc["sweet bread", "omzet_pct"] == pytest.approx(47.75, abs=0.02)

    assert df_cat.loc["white bread", "qty_pct"] == pytest.approx(12.21, abs=0.02)
    assert df_cat.loc["white bread", "omzet_pct"] == pytest.approx(20.30, abs=0.02)

    assert df_cat.loc["hampers", "qty_pct"] == pytest.approx(0.97, abs=0.02)
    assert df_cat.loc["hampers", "omzet_pct"] == pytest.approx(7.69, abs=0.02)
    assert df_cat.loc["hampers", "omzet_cum_pct"] == pytest.approx(75.74, abs=0.02)
    assert cat_res["df_categories_stat"]["omzet_cum_pct"].iloc[-1] == pytest.approx(100.0, abs=1e-6)

    ch_pct = cat_res["df_channel_omzet_pct"]
    assert ch_pct.loc["sweet bread", "Mitra Bisnis"] == pytest.approx(50.8, abs=0.1)
    assert ch_pct.loc["salt bread", "Mitra Bisnis"] == pytest.approx(0.0)
    assert ch_pct.loc["white bread", "Event"] == pytest.approx(31.7, abs=0.1)
    assert ch_pct.loc["salt bread", "Event"] == pytest.approx(27.0, abs=0.1)
    assert ch_pct.loc["sourdough", "Event"] == pytest.approx(20.1, abs=0.1)
    assert ch_pct.loc["hampers", "Event"] == pytest.approx(0.0)


def test_metrics_event_category_filters_and_edge_cases():
    ds = load_local_all_channels_data()

    # Empty filter
    df_empty = apply_event_category_filters(ds.df_all_sales, selected_channels=["Tidak Ada"])
    assert df_empty.empty
    pulse_empty = compute_event_category_pulse(
        df_empty, ds.df_event_periods, ds.df_categories, ds.df_catalog_products
    )
    assert pulse_empty["total_qty"] == 0
    assert compute_event_performance(df_empty, ds.df_event_periods)["has_event_data"] is False
    assert compute_category_contribution(df_empty, ds.df_categories)["df_categories_stat"].empty

    # Mitra Bisnis only: no events, all 11 categories kept with salt bread = 0
    df_mb = apply_event_category_filters(ds.df_all_sales, selected_channels=["Mitra Bisnis"])
    assert compute_event_performance(df_mb, ds.df_event_periods)["has_event_data"] is False
    cat_mb = compute_category_contribution(df_mb, ds.df_categories, include_zero_categories=True)
    assert cat_mb["total_qty"] == 6461
    assert int(cat_mb["total_omzet"]) == 94979796
    assert len(cat_mb["df_categories_stat"]) == 11
    salt_row = cat_mb["df_categories_stat"][cat_mb["df_categories_stat"]["category_name"] == "salt bread"]
    assert int(salt_row.iloc[0]["qty"]) == 0

    # October-only date range clips SMESCO to 1 active period
    df_oct = apply_event_category_filters(
        ds.df_all_sales, date_range=(date(2026, 10, 1), date(2026, 10, 30))
    )
    ev_oct = compute_event_performance(df_oct, ds.df_event_periods)["df_events"]
    smesco_oct = ev_oct[ev_oct["event_name"] == "SMESCO"].iloc[0]
    assert int(smesco_oct["trx_days"]) == 1
    assert int(smesco_oct["sched_days"]) == 1
    assert int(smesco_oct["omzet"]) == 282200

    # Pre-event date window (Jan-Jun 2026)
    df_h1 = apply_event_category_filters(
        ds.df_all_sales, date_range=(date(2026, 1, 13), date(2026, 6, 30))
    )
    assert compute_event_performance(df_h1, ds.df_event_periods)["has_event_data"] is False


def test_event_category_theme_colors_and_insights():
    assert len(EVENT_RELIABILITY_COLORS) == 3
    assert CHANNEL_COLORS["Event"] == "#D97706"
    assert len(CATEGORY_COLORS) >= 11
    assert len(EVENT_CATEGORY_LIMITATIONS_NOTES) == 5

    ds = load_local_all_channels_data()
    ev_perf = compute_event_performance(ds.df_all_sales, ds.df_event_periods)
    top_res = compute_event_top_products(
        ds.df_all_sales, event_order=ev_perf["df_events"]["event_name"].tolist()
    )
    cat_res = compute_category_contribution(ds.df_all_sales, ds.df_categories)
    cards = generate_event_category_insights(ev_perf, top_res, cat_res)
    assert len(cards) == 3
    combined = " ".join(f"{c['title']} {c['detail']}" for c in cards)
    assert "KEMENHUT" in combined
    assert "MENARA MERDEKA" in combined
    assert "ICE BSD" in combined
    assert "Original Salt Bread" in combined
    assert "sweet bread" in combined
    assert "75,7%" in combined

    df_empty = ds.df_all_sales.iloc[0:0]
    empty_cards = generate_event_category_insights(
        compute_event_performance(df_empty, ds.df_event_periods),
        compute_event_top_products(df_empty),
        compute_category_contribution(df_empty, ds.df_categories),
    )
    assert len(empty_cards) == 3
    assert all(c["detail"] for c in empty_cards)


def test_all_event_category_plotly_charts_build_on_default_data():
    ds = load_local_all_channels_data()
    ev_perf = compute_event_performance(ds.df_all_sales, ds.df_event_periods)
    df_daily = compute_event_daily_timeline(ds.df_all_sales)
    top_res = compute_event_top_products(
        ds.df_all_sales, event_order=ev_perf["df_events"]["event_name"].tolist()
    )
    cat_res = compute_category_contribution(ds.df_all_sales, ds.df_categories)
    mm_products = top_res["df_all_ranked"][top_res["df_all_ranked"]["event_name"] == "MENARA MERDEKA"]

    qty_omzet_fig = build_category_qty_vs_omzet_chart(cat_res["df_categories_stat"])
    assert isinstance(qty_omzet_fig, go.Figure)
    assert len(qty_omzet_fig.data) == 2

    figs = [
        build_event_ranking_chart(ev_perf["df_events"]),
        build_event_daily_timeline_chart(df_daily),
        build_event_efficiency_scatter_chart(ev_perf["df_events"]),
        build_event_top_products_drilldown_chart(mm_products, "MENARA MERDEKA", top_n=3),
        build_event_product_heatmap_chart(top_res["df_heatmap_qty"], top_res["df_heatmap_omzet"]),
        build_overall_event_top_products_chart(top_res["df_overall_top_products"]),
        build_channel_category_mix_chart(cat_res["df_channel_omzet_pct"]),
        build_category_value_cumulative_chart(cat_res["df_categories_stat"]),
    ]
    for fig in figs:
        assert isinstance(fig, go.Figure)
        assert len(fig.data) >= 1


def test_all_event_category_plotly_charts_handle_empty_dataframes_safely():
    ds = load_local_all_channels_data()
    df_empty = ds.df_all_sales.iloc[0:0]
    ev_perf = compute_event_performance(df_empty, ds.df_event_periods)
    df_daily = compute_event_daily_timeline(df_empty)
    top_res = compute_event_top_products(df_empty)
    cat_res = compute_category_contribution(df_empty, ds.df_categories)

    figs = [
        build_event_ranking_chart(ev_perf["df_events"]),
        build_event_daily_timeline_chart(df_daily),
        build_event_efficiency_scatter_chart(ev_perf["df_events"]),
        build_event_top_products_drilldown_chart(top_res["df_all_ranked"], "KEMENHUT"),
        build_event_product_heatmap_chart(top_res["df_heatmap_qty"], top_res["df_heatmap_omzet"]),
        build_overall_event_top_products_chart(top_res["df_overall_top_products"]),
        build_category_qty_vs_omzet_chart(cat_res["df_categories_stat"]),
        build_channel_category_mix_chart(cat_res["df_channel_omzet_pct"]),
        build_category_value_cumulative_chart(cat_res["df_categories_stat"]),
    ]
    for fig in figs:
        assert isinstance(fig, go.Figure)
        assert len(fig.layout.annotations) >= 1


def test_resolve_uploaded_event_dataset_falls_back_cleanly_on_invalid_csv():
    class _FakeUpload:
        def __init__(self, name: str, data: bytes) -> None:
            self.name = name
            self._data = data

        def getvalue(self) -> bytes:
            return self._data

    local = load_local_all_channels_data()
    resolved, err = resolve_uploaded_event_dataset(
        _FakeUpload("rusak_event.csv", b"bad,cols\n1,2\n"), local
    )
    assert resolved is local
    assert err is not None and "Kolom wajib" in err


def test_event_sidebar_reset_keys_do_not_collide_with_transmart_keys():
    assert all(key.startswith("ev_") for key in _EVENT_RESETTABLE_WIDGET_KEYS)
    assert set(_EVENT_RESETTABLE_WIDGET_KEYS).isdisjoint(set(_RESETTABLE_WIDGET_KEYS))


def test_event_category_page_default_render_and_interactions():
    at = AppTest.from_file(str(DASHBOARD_DIR / "app.py"), default_timeout=25).run()
    assert not at.exception

    at.sidebar.radio(key="nav_page").set_value(PAGE_EVENT_CATEGORY).run()
    assert not at.exception
    assert not at.error

    rendered_text = " ".join(
        [t.value for t in at.title]
        + [s.value for s in at.subheader]
        + [m.value for m in at.markdown]
        + [f"{m.label} {m.value} {m.delta}" for m in at.metric]
    )
    assert "Event & Kategori" in rendered_text
    assert "6.995" in rendered_text
    assert "Rp 105.189.621" in rendered_text
    assert "KEMENHUT" in rendered_text
    assert "MENARA MERDEKA" in rendered_text
    assert "Rp 10.209.825" in rendered_text
    assert "sweet bread" in rendered_text
    assert "Sorotan Aksi Cepat" in rendered_text
    # Ensure Tab 3 does not render gross profit metrics
    assert "Estimasi Laba Kotor" not in rendered_text

    # 1-click Event period preset narrows full-year totals while preserving full Event total
    at.sidebar.radio(key="ev_date_preset").set_value(PERIOD_PRESET_EVENT).run()
    assert not at.exception
    preset_metrics = " ".join(f"{m.label} {m.value}" for m in at.metric)
    assert "Rp 10.209.825" in preset_metrics
    assert "6.995" not in preset_metrics

    # Single-channel filter shows clean informational notices on Event tabs & channel mix
    at.sidebar.multiselect(key="ev_filter_channels").set_value(["Mitra Bisnis"]).run()
    assert not at.exception
    info_text = " ".join(i.value for i in at.info)
    assert "channel Event" in info_text
    assert "minimal 2 channel" in info_text

    # Reset button restores default 2026 reconciliation
    at.sidebar.button(key="ev_reset_filters_btn").click().run()
    assert not at.exception
    restored_metrics = " ".join(f"{m.label} {m.value}" for m in at.metric)
    assert "6.995" in restored_metrics
    assert "Rp 105.189.621" in restored_metrics


def test_dark_mode_theme_toggle_and_plotly_dark_layout():
    # Pure Plotly dark mode check
    fig_dark = apply_standard_layout(
        go.Figure(
            go.Scatter(
                x=[1],
                y=[100],
                mode="markers+text",
                text=["KEMENHUT"],
                textfont=dict(color="#0F172A"),
            )
        ),
        title="Judul Dark",
        dark_mode=True,
    )
    assert fig_dark.layout.paper_bgcolor == DARK_BG
    assert fig_dark.layout.plot_bgcolor == DARK_BG
    assert fig_dark.layout.font.color == DARK_INK
    assert fig_dark.data[0].textfont.color == DARK_INK

    css_dark = get_theme_css(dark_mode=True)
    css_light = get_theme_css(dark_mode=False)
    assert "#0F172A" in css_dark and "#F8FAFC" in css_dark
    assert '[data-testid="stTab"]' in css_dark
    assert '[data-testid="stTabsScrollRight"]' in css_dark
    assert ".react-aria-SelectionIndicator" in css_dark
    assert '[data-testid="stToolbarActionButtonIcon"]' in css_dark
    assert "rgba(51, 65, 85, 0.85)" in css_dark
    assert '[data-testid="stSelectboxVirtualDropdown"]' in css_dark
    assert "#FFFFFF" in css_light

    # Live AppTest toggle ON across both Transmart and Event & Category pages
    at = AppTest.from_file(str(DASHBOARD_DIR / "app.py"), default_timeout=25).run()
    assert not at.exception
    at.sidebar.toggle(key="ui_dark_mode").set_value(True).run()
    assert not at.exception
    assert any("#0F172A" in m.value for m in at.markdown)

    at.sidebar.radio(key="nav_page").set_value(PAGE_EVENT_CATEGORY).run()
    assert not at.exception
    assert any("#0F172A" in m.value for m in at.markdown)

    # Toggle back to Light Mode cleanly
    at.sidebar.toggle(key="ui_dark_mode").set_value(False).run()
    assert not at.exception
    assert any("background-color: #FFFFFF" in m.value for m in at.markdown)
