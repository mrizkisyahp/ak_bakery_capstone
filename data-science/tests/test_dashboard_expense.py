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

from components.expense_charts import (  # noqa: E402
    build_category_payment_heatmap_chart,
    build_expense_cycle_bucket_chart,
    build_expense_daily_timeline_chart,
    build_expense_mom_comparison_chart,
    build_expense_pareto_chart,
    build_expense_treatment_chart,
    build_payment_ticket_distribution_chart,
    build_payment_value_vs_freq_chart,
)
from components.sidebar import (  # noqa: E402
    PAGE_EXPENSE,
    _EXPENSE_RESETTABLE_WIDGET_KEYS,
    resolve_uploaded_expense_dataset,
)
from components.theme import (  # noqa: E402
    DARK_BG,
    DARK_INK,
    EXPENSE_TREATMENT_COLORS,
    PAYMENT_METHOD_COLORS,
    apply_standard_layout,
)
from services.data_loader import DataValidationError  # noqa: E402
from services.expense_insights import (  # noqa: E402
    EXPENSE_LIMITATIONS_NOTES,
    generate_expense_insights,
)
from services.expense_loader import (  # noqa: E402
    EXPENSE_CANONICAL_COLUMNS,
    build_expense_upload_template_csv,
    load_local_expense_data,
    parse_uploaded_expense_csv,
)
from services.expense_metrics import (  # noqa: E402
    EXPENSE_FEB_MAR_WINDOW,
    EXPENSE_PERIOD_FEB_MAR,
    apply_expense_filters,
    compute_expense_pareto,
    compute_expense_payment_profile,
    compute_expense_pulse,
    compute_expense_time_patterns,
)


def test_load_local_expense_data_reconciles_with_notebook_05():
    ds = load_local_expense_data()
    df = ds.df_expenses
    assert list(df.columns) == list(EXPENSE_CANONICAL_COLUMNS)
    assert ds.is_uploaded is False
    assert ds.row_count == 152
    assert ds.total_amount == 78705947
    assert len(ds.df_categories) == 12
    assert df["transaction_date"].min() == pd.Timestamp("2026-01-10")
    assert df["transaction_date"].max() == pd.Timestamp("2026-03-29")
    assert set(df["treatment_label"].unique()) == {
        "OPERATING_EXPENSE",
        "COGS_PURCHASE",
        "OWNER_DRAW_OR_PETTY_CASH",
        "UNCLASSIFIED",
    }
    assert set(df["payment_method"].unique()) == {"TRANSFER", "TUNAI", "QRIS"}


def test_clean_expense_upload_template_roundtrip():
    local = load_local_expense_data()
    uploaded = parse_uploaded_expense_csv(
        build_expense_upload_template_csv(),
        filename="template_pengeluaran.csv",
        fallback_categories=local.df_categories,
    )
    assert uploaded.is_uploaded is True
    assert uploaded.row_count == 3
    assert uploaded.total_amount == 4550000
    assert list(uploaded.df_expenses.columns) == list(EXPENSE_CANONICAL_COLUMNS)


def test_parse_uploaded_expense_csv_rejects_invalid_inputs():
    with pytest.raises(DataValidationError):
        parse_uploaded_expense_csv(b"", "empty.csv")

    bad_cols = b"transaction_date,amount\n2026-02-01,10000\n"
    with pytest.raises(DataValidationError):
        parse_uploaded_expense_csv(bad_cols, "bad_cols.csv")

    bad_payment = (
        b"transaction_date,category_name,report_treatment,amount,payment_method,description\n"
        b"2026-02-01,Bahan Baku,COGS_PURCHASE,50000,SHOPEE_PAY,tepung\n"
    )
    with pytest.raises(DataValidationError):
        parse_uploaded_expense_csv(bad_payment, "bad_payment.csv")

    bad_amount = (
        b"transaction_date,category_name,report_treatment,amount,payment_method,description\n"
        b"2026-02-01,Bahan Baku,COGS_PURCHASE,0,QRIS,tepung\n"
    )
    with pytest.raises(DataValidationError):
        parse_uploaded_expense_csv(bad_amount, "bad_amount.csv")

    # Invalid file falls back cleanly in resolve_uploaded_expense_dataset
    local = load_local_expense_data()

    class _FakeUpload:
        name = "bad.csv"

        def getvalue(self) -> bytes:
            return bad_cols

    resolved, err = resolve_uploaded_expense_dataset(_FakeUpload(), local)
    assert resolved is local
    assert err is not None and "Kolom wajib" in err


def test_expense_metrics_reconcile_d1_d2_d3():
    ds = load_local_expense_data()
    df = ds.df_expenses

    pulse = compute_expense_pulse(df)
    assert pulse["total_amount"] == 78705947
    assert pulse["opex_amount"] == 41678000
    assert pulse["cogs_amount"] == 34860447
    assert pulse["petty_cash_amount"] == 1302500
    assert pulse["unclassified_amount"] == 865000
    assert pulse["top_category_name"] == "Gaji & Upah"
    assert pulse["includes_partial_jan"] is True

    # D1 Pareto
    pareto = compute_expense_pareto(df, threshold_pct=80.0)
    assert pareto["cutoff_count"] == 3
    assert pareto["cutoff_category"] == "Perlengkapan Packaging"
    assert pareto["cutoff_cum_pct"] == pytest.approx(86.98, abs=0.05)

    # D2 Time patterns & Feb vs Mar
    tp = compute_expense_time_patterns(df)
    assert tp["has_mom_comparison"] is True
    assert tp["month_a"] == "2026-02"
    assert tp["month_b"] == "2026-03"
    assert tp["total_a"] == 38697762
    assert tp["total_b"] == 28208185
    assert tp["delta_rp"] == -10489577
    assert tp["top_cycle_bucket"] == "2. Siklus Gajian (Tgl 10-11)"
    assert tp["top_cycle_amount"] == 36739427
    assert tp["top_cycle_share_pct"] == pytest.approx(46.68, abs=0.05)

    # D3 Payment profile
    pp = compute_expense_payment_profile(df)
    pay_map = pp["df_payments"].set_index("payment_method")
    assert pay_map.loc["TRANSFER", "amount_share_pct"] == pytest.approx(52.48, abs=0.05)
    assert pay_map.loc["TRANSFER", "trx_share_pct"] == pytest.approx(35.53, abs=0.05)
    assert pay_map.loc["QRIS", "amount_share_pct"] == pytest.approx(13.84, abs=0.05)
    assert pay_map.loc["QRIS", "trx_share_pct"] == pytest.approx(39.47, abs=0.05)
    assert len(pp["df_special_items"]) == 12

    # Insights & limitations
    cards = generate_expense_insights(pulse, pareto, tp, pp)
    assert len(cards) == 3
    assert len(EXPENSE_LIMITATIONS_NOTES) == 4


def test_expense_charts_render_light_dark_and_empty():
    ds = load_local_expense_data()
    df = ds.df_expenses
    pulse = compute_expense_pulse(df)
    pareto = compute_expense_pareto(df, threshold_pct=80.0)
    tp = compute_expense_time_patterns(df)
    pp = compute_expense_payment_profile(df)

    figs = [
        build_expense_pareto_chart(pareto, threshold_pct=80.0),
        build_expense_treatment_chart(pareto["df_treatments"]),
        build_expense_daily_timeline_chart(tp["df_daily"], includes_partial_jan=True),
        build_expense_cycle_bucket_chart(tp["df_cycle"]),
        build_expense_mom_comparison_chart(tp["df_mom_category"], tp["month_a"], tp["month_b"]),
        build_payment_value_vs_freq_chart(pp["df_payments"]),
        build_payment_ticket_distribution_chart(df),
        build_category_payment_heatmap_chart(pp["df_cat_payment_pct"], pp["df_cat_payment_rp"]),
    ]
    for fig in figs:
        assert isinstance(fig, go.Figure)
        assert len(fig.data) > 0
        dark_fig = apply_standard_layout(fig, title=fig.layout.title.text or "Test", dark_mode=True)
        assert dark_fig.layout.paper_bgcolor == DARK_BG
        assert dark_fig.layout.font.color == DARK_INK

    # Empty data edge case
    df_empty = apply_expense_filters(df, date_range=(date(2025, 1, 1), date(2025, 1, 2)))
    assert df_empty.empty
    pareto_e = compute_expense_pareto(df_empty)
    tp_e = compute_expense_time_patterns(df_empty)
    pp_e = compute_expense_payment_profile(df_empty)
    for empty_fig in [
        build_expense_pareto_chart(pareto_e),
        build_expense_treatment_chart(pareto_e["df_treatments"]),
        build_expense_daily_timeline_chart(tp_e["df_daily"]),
        build_expense_cycle_bucket_chart(tp_e["df_cycle"]),
        build_expense_mom_comparison_chart(tp_e["df_mom_category"], None, None),
        build_payment_value_vs_freq_chart(pp_e["df_payments"]),
        build_payment_ticket_distribution_chart(df_empty),
        build_category_payment_heatmap_chart(pp_e["df_cat_payment_pct"], pp_e["df_cat_payment_rp"]),
    ]:
        assert isinstance(empty_fig, go.Figure)
        assert len(empty_fig.layout.annotations) >= 1

    assert set(EXPENSE_TREATMENT_COLORS.keys()) == {
        "OPERATING_EXPENSE",
        "COGS_PURCHASE",
        "OWNER_DRAW_OR_PETTY_CASH",
        "UNCLASSIFIED",
    }
    assert set(PAYMENT_METHOD_COLORS.keys()) == {"TRANSFER", "TUNAI", "QRIS"}
    assert "exp_date_preset" in _EXPENSE_RESETTABLE_WIDGET_KEYS


def test_expense_page_apptest_render_and_interactions():
    app_path = DASHBOARD_DIR / "app.py"
    at = AppTest.from_file(str(app_path), default_timeout=30)
    at.run()
    assert not at.exception

    # Switch to Pengeluaran & Arus Kas
    at.sidebar.radio(key="nav_page").set_value(PAGE_EXPENSE).run()
    assert not at.exception
    assert len(at.metric) == 5
    assert at.metric[0].value == "Rp 78.705.947"

    # Switch preset to Feb-Mar full operational window
    at.sidebar.radio(key="exp_date_preset").set_value(EXPENSE_PERIOD_FEB_MAR).run()
    assert not at.exception
    assert at.metric[0].value == "Rp 66.905.947"
    assert EXPENSE_FEB_MAR_WINDOW == (date(2026, 2, 1), date(2026, 3, 31))

    # Toggle dark mode on Expense page
    at.sidebar.toggle(key="ui_dark_mode").set_value(True).run()
    assert not at.exception
    assert at.metric[0].value == "Rp 66.905.947"
