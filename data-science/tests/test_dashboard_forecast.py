from __future__ import annotations

import importlib.util
import json
import sys
import types
from pathlib import Path
from unittest.mock import patch

import pandas as pd
import plotly.graph_objects as go
import pytest
from streamlit.testing.v1 import AppTest

DASHBOARD_DIR = Path(__file__).resolve().parents[1] / "dashboard"
REPO_ROOT = DASHBOARD_DIR.parents[1]
AI_SERVICE_DIR = REPO_ROOT / "ai-service"
if str(DASHBOARD_DIR) not in sys.path:
    sys.path.insert(0, str(DASHBOARD_DIR))

from components.forecast_charts import (  # noqa: E402
    build_experiment_benchmark_chart,
    build_forecast_w4_bar_chart,
    build_per_product_error_chart,
    build_per_sku_accuracy_chart,
    build_sku_backtest_timeline_chart,
    build_whatif_comparison_chart,
)
from components.sidebar import (  # noqa: E402
    PAGE_FORECASTING,
    _FORECAST_RESETTABLE_WIDGET_KEYS,
)
from components.theme import (  # noqa: E402
    DARK_BG,
    DARK_INK,
    FORECAST_MODE_COLORS,
    FORECAST_SPLIT_COLORS,
    apply_standard_layout,
)
from services.data_loader import DataValidationError  # noqa: E402
from services.forecast_insights import (  # noqa: E402
    FORECAST_LIMITATIONS_NOTES,
    generate_forecast_insights,
)
from services.forecast_loader import (  # noqa: E402
    call_forecast_api,
    load_local_forecast_artifacts,
)
from services.forecast_metrics import (  # noqa: E402
    INFERENCE_MODE_API,
    INFERENCE_MODE_LOCAL,
    SKU_SCOPE_ALL,
    apply_forecast_filters,
    build_next_week_feature_records,
    compute_forecast_backtest,
    compute_forecast_pulse,
    predict_with_local_bundle,
    run_forecast_inference,
)


def test_load_local_forecast_artifacts_prioritizes_model_dev():
    artifacts = load_local_forecast_artifacts(REPO_ROOT)
    assert artifacts.bundle_source_label == "model-dev/model_artifacts"
    assert len(artifacts.bundle["eligible_products"]) == 12
    assert len(artifacts.bundle["non_eligible_fallback"]) == 41
    assert artifacts.df_panel.shape == (564, 25)
    assert len(artifacts.df_experiment_ranking) == 17
    assert len(artifacts.df_per_product_error) == 12
    assert artifacts.df_panel["week_end"].max() == pd.Timestamp("2026-12-01")


def _load_ai_service_predictor_class():
    """Load SalesForecastPredictor directly from ai-service without requiring pydantic."""
    predictor_path = AI_SERVICE_DIR / "app" / "forecasting" / "predictor.py"
    saved = {k: sys.modules.get(k) for k in ("app", "app.core", "app.core.config", "app.core.exceptions")}
    try:
        app_pkg = types.ModuleType("app")
        core_pkg = types.ModuleType("app.core")
        cfg_mod = types.ModuleType("app.core.config")
        cfg_mod.BASE_DIR = AI_SERVICE_DIR
        exc_mod = types.ModuleType("app.core.exceptions")
        exc_mod.InvalidInputError = ValueError

        sys.modules["app"] = app_pkg
        sys.modules["app.core"] = core_pkg
        sys.modules["app.core.config"] = cfg_mod
        sys.modules["app.core.exceptions"] = exc_mod

        spec = importlib.util.spec_from_file_location("ai_service_predictor", predictor_path)
        mod = importlib.util.module_from_spec(spec)
        assert spec and spec.loader
        spec.loader.exec_module(mod)
        return mod.SalesForecastPredictor
    finally:
        for k, prev in saved.items():
            if prev is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = prev


def test_predict_with_local_bundle_matches_ai_service_predictor_formula():
    SalesForecastPredictor = _load_ai_service_predictor_class()

    artifacts = load_local_forecast_artifacts(REPO_ROOT)
    predictor = SalesForecastPredictor(bundle=artifacts.bundle)

    sample_records = [
        {"product_id": "P017", "lag_2": 13.0, "lag_3": 10.0, "rolling_mean_4": 11.0},
        {"product_id": "P010", "lag_2": None, "lag_3": 1.0, "rolling_mean_4": 1.3333},
        {"product_id": "P001", "lag_2": None, "lag_3": None, "rolling_mean_4": None},
        {"product_id": "P999", "lag_2": 5.0, "lag_3": 4.0, "rolling_mean_4": 4.5},
    ]
    expected = predictor.predict(sample_records)
    actual = predict_with_local_bundle(artifacts.bundle, sample_records)

    assert len(actual) == len(expected) == 4
    assert actual[0]["prediction_mode"] == "ml_adaptive_ridge_fs02"
    assert actual[2]["prediction_mode"] == "historical_median_fallback"
    assert actual[3]["prediction_mode"] == "not_supported_unknown_sku"
    for act, exp in zip(actual, expected):
        assert act == exp


def test_next_week_w4_features_and_inference_totals():
    artifacts = load_local_forecast_artifacts(REPO_ROOT)
    payload_ml = build_next_week_feature_records(
        artifacts.df_panel, artifacts.bundle, artifacts.df_products, include_fallback=False
    )
    assert payload_ml["last_week_end"] == pd.Timestamp("2026-12-01")
    assert payload_ml["forecast_origin"] == pd.Timestamp("2026-12-03")
    assert payload_ml["target_week_start"] == pd.Timestamp("2026-12-09")
    assert payload_ml["target_week_end"] == pd.Timestamp("2026-12-15")
    assert len(payload_ml["records"]) == 12

    res_ml = run_forecast_inference(artifacts, payload_ml, inference_mode=INFERENCE_MODE_LOCAL)
    df_ml = res_ml["df_predictions"]
    assert len(df_ml) == 12
    assert df_ml["predicted_weekly_qty_w4"].sum() == pytest.approx(84.74, abs=0.05)
    assert df_ml["lower_bound_p10"].sum() == pytest.approx(35.62, abs=0.05)
    assert df_ml["upper_bound_p90"].sum() == pytest.approx(129.61, abs=0.05)

    pulse = compute_forecast_pulse(df_ml, artifacts)
    assert pulse["top_sku_id"] == "P017"
    assert pulse["top_sku_pred"] == pytest.approx(12.84, abs=0.05)
    assert pulse["ml_count"] == 12
    assert pulse["fallback_count"] == 0

    # All 53 SKUs (12 ML + 41 Fallback)
    payload_all = build_next_week_feature_records(
        artifacts.df_panel, artifacts.bundle, artifacts.df_products, include_fallback=True
    )
    res_all = run_forecast_inference(artifacts, payload_all, inference_mode=INFERENCE_MODE_LOCAL)
    assert len(res_all["df_predictions"]) == 53
    pulse_all = compute_forecast_pulse(res_all["df_predictions"], artifacts)
    assert pulse_all["ml_count"] == 12
    assert pulse_all["fallback_count"] == 41

    # Backtest & Insights
    df_bt = compute_forecast_backtest(artifacts.df_panel, artifacts.bundle, artifacts.df_products)
    assert len(df_bt) == 564
    assert df_bt["pred_qty"].notna().sum() > 400
    cards = generate_forecast_insights(pulse, df_ml, artifacts)
    assert len(cards) == 3
    assert len(FORECAST_LIMITATIONS_NOTES) == 4


def test_call_forecast_api_success_and_fallback():
    artifacts = load_local_forecast_artifacts(REPO_ROOT)
    payload = build_next_week_feature_records(
        artifacts.df_panel, artifacts.bundle, artifacts.df_products, include_fallback=False
    )
    local_preds = predict_with_local_bundle(artifacts.bundle, payload["records"])

    class _FakeResp:
        def __init__(self, body_dict: dict):
            self._raw = json.dumps(body_dict).encode("utf-8")

        def read(self) -> bytes:
            return self._raw

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    mock_body = {
        "success": True,
        "model_version": "1.1.0",
        "model_name": "Adaptive50+Ridge(a=50.0) log1p",
        "predictions": local_preds,
    }
    with patch("urllib.request.urlopen", return_value=_FakeResp(mock_body)):
        api_res = call_forecast_api("http://localhost:8000", "secret-key", payload["records"])
        assert api_res["success"] is True
        assert len(api_res["predictions"]) == 12

    # When API fails, run_forecast_inference falls back cleanly to local bundle
    res_fb = run_forecast_inference(
        artifacts,
        payload,
        inference_mode=INFERENCE_MODE_API,
        api_base_url="",
        api_key="",
    )
    assert res_fb["used_mode"] == "local_fallback"
    assert res_fb["api_error"] is not None
    assert len(res_fb["df_predictions"]) == 12

    with pytest.raises(DataValidationError):
        call_forecast_api("", "", payload["records"])


def test_forecast_charts_render_light_dark_and_empty():
    artifacts = load_local_forecast_artifacts(REPO_ROOT)
    payload = build_next_week_feature_records(
        artifacts.df_panel, artifacts.bundle, artifacts.df_products, include_fallback=False
    )
    res = run_forecast_inference(artifacts, payload)
    df_pred = res["df_predictions"]
    df_bt = compute_forecast_backtest(artifacts.df_panel, artifacts.bundle, artifacts.df_products)
    sku_bt = df_bt[df_bt["product_id"] == "P017"]

    base_row = df_pred.iloc[0].to_dict()
    scen_row = predict_with_local_bundle(
        artifacts.bundle,
        [{"product_id": base_row["product_id"], "lag_2": 20.0, "lag_3": 15.0, "rolling_mean_4": 16.0}],
    )[0]

    figs = [
        build_forecast_w4_bar_chart(df_pred, "09 Des 2026 – 15 Des 2026"),
        build_whatif_comparison_chart(base_row, scen_row, "P017 — Sosis Sweet Bread"),
        build_sku_backtest_timeline_chart(sku_bt, "P017 — Sosis Sweet Bread"),
        build_per_sku_accuracy_chart(artifacts.df_per_product_error, artifacts.df_products),
        build_experiment_benchmark_chart(artifacts.df_experiment_ranking),
        build_per_product_error_chart(artifacts.df_per_product_error, artifacts.df_products),
    ]
    for fig in figs:
        assert isinstance(fig, go.Figure)
        assert len(fig.data) > 0
        dark_fig = apply_standard_layout(fig, title=fig.layout.title.text or "Test", dark_mode=True)
        assert dark_fig.layout.paper_bgcolor == DARK_BG
        assert dark_fig.layout.font.color == DARK_INK

    # Empty state handling
    df_empty = apply_forecast_filters(df_pred, selected_skus=["UNKNOWN"])
    assert df_empty.empty
    for empty_fig in [
        build_forecast_w4_bar_chart(df_empty),
        build_whatif_comparison_chart({}, {}, "None"),
        build_sku_backtest_timeline_chart(df_bt.iloc[0:0], "None"),
        build_per_sku_accuracy_chart(pd.DataFrame(), artifacts.df_products),
        build_experiment_benchmark_chart(pd.DataFrame()),
        build_per_product_error_chart(pd.DataFrame(), artifacts.df_products),
    ]:
        assert isinstance(empty_fig, go.Figure)
        assert len(empty_fig.layout.annotations) >= 1

    assert set(FORECAST_MODE_COLORS.keys()) == {
        "ml_adaptive_ridge_fs02",
        "historical_median_fallback",
        "not_supported_unknown_sku",
    }
    assert set(FORECAST_SPLIT_COLORS.keys()) == {"Train", "Validation", "Test"}
    assert "fc_sku_scope" in _FORECAST_RESETTABLE_WIDGET_KEYS


def test_forecast_page_apptest_render_and_interactions():
    app_path = DASHBOARD_DIR / "app.py"
    at = AppTest.from_file(str(app_path), default_timeout=30)
    at.run()
    assert not at.exception

    # Navigate to Forecasting Mingguan
    at.sidebar.radio(key="nav_page").set_value(PAGE_FORECASTING).run()
    assert not at.exception
    assert len(at.metric) >= 5
    assert at.metric[0].value == "Adaptive50+Ridge"
    assert at.metric[2].value == "12 SKU"

    # Switch SKU scope to All (12 ML + 41 Fallback = 53 SKU)
    at.sidebar.radio(key="fc_sku_scope").set_value(SKU_SCOPE_ALL).run()
    assert not at.exception
    assert at.metric[2].value == "53 SKU"

    # Interact with What-If lag_2 input for top SKU (P017)
    lag2_widgets = [n for n in at.number_input if n.key and n.key.startswith("fc_sim_lag2_")]
    assert len(lag2_widgets) == 1
    lag2_widgets[0].set_value(25.0).run()
    assert not at.exception

    # Toggle Dark Mode
    at.sidebar.toggle(key="ui_dark_mode").set_value(True).run()
    assert not at.exception
    assert at.metric[0].value == "Adaptive50+Ridge"
