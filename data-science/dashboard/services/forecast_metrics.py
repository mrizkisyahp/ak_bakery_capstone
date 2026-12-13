from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from services.data_loader import DataValidationError
from services.forecast_loader import ForecastArtifacts, call_forecast_api

SKU_SCOPE_ELIGIBLE = "12 SKU Eligible (ML)"
SKU_SCOPE_ALL = "Semua SKU Transmart (ML + Fallback)"

INFERENCE_MODE_LOCAL = "Bundle Lokal (.joblib)"
INFERENCE_MODE_API = "Live API FastAPI (ai-service)"

PREDICTION_MODE_LABELS: dict[str, str] = {
    "ml_adaptive_ridge_fs02": "ML Adaptive50+Ridge (FS-02)",
    "historical_median_fallback": "Fallback Median Historis",
    "not_supported_unknown_sku": "SKU Belum Didukung",
}


def predict_with_local_bundle(
    bundle: dict[str, Any],
    records: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Run local forecast inference matching ai-service SalesForecastPredictor.predict."""
    if not records:
        raise ValueError("Records tidak boleh kosong.")

    eligible_products = set(bundle["eligible_products"])
    fallback_map = bundle.get("non_eligible_fallback", {})
    num_cols: list[str] = list(bundle["num_cols"])
    q10 = float(bundle["log_resid_q10"])
    q90 = float(bundle["log_resid_q90"])

    responses: list[dict[str, Any] | None] = []
    eligible_indices: list[int] = []
    eligible_rows: list[dict[str, Any]] = []

    for idx, record in enumerate(records):
        product_id = str(record.get("product_id", "")).strip()
        if product_id in eligible_products:
            row: dict[str, Any] = {"product_id": product_id}
            for col in num_cols:
                row[col] = record.get(col, np.nan)
            eligible_indices.append(idx)
            eligible_rows.append(row)
            responses.append(None)
        elif product_id in fallback_map:
            fb_info = fallback_map[product_id]
            median_qty = float(fb_info["historical_weekly_median"])
            observed_weeks = int(fb_info["observed_weeks"])
            z_median = float(np.log1p(max(0.0, median_qty)))
            lower = float(np.expm1(max(0.0, z_median + q10)))
            upper = float(np.expm1(max(0.0, z_median + q90)))
            responses.append(
                {
                    "product_id": product_id,
                    "eligible": False,
                    "prediction_mode": "historical_median_fallback",
                    "predicted_weekly_qty_w4": round(median_qty, 2),
                    "lower_bound_p10": round(min(lower, median_qty), 2),
                    "upper_bound_p90": round(max(upper, median_qty), 2),
                    "note": (
                        f"SKU di luar cakupan ML ({observed_weeks} pekan histori); "
                        "memakai median historis."
                    ),
                }
            )
        else:
            responses.append(
                {
                    "product_id": product_id,
                    "eligible": False,
                    "prediction_mode": "not_supported_unknown_sku",
                    "predicted_weekly_qty_w4": None,
                    "lower_bound_p10": None,
                    "upper_bound_p90": None,
                    "note": "Produk belum memiliki histori Transmart yang memadai.",
                }
            )

    if eligible_rows:
        df_in = pd.DataFrame(eligible_rows)
        for col in num_cols:
            vals = pd.to_numeric(df_in[col], errors="coerce").to_numpy(dtype="float")
            df_in[col] = np.where(np.isfinite(vals), np.maximum(vals, 0.0), np.nan)

        features_df = df_in[["product_id"] + num_cols].copy()
        for col in num_cols:
            features_df[col] = (
                features_df[col]
                .fillna(features_df["product_id"].map(bundle["group_med"][col]))
                .fillna(bundle["global_med"][col])
            )

        prod_base = (
            df_in["product_id"]
            .map(bundle["prod_base"])
            .fillna(bundle["global_base"])
            .to_numpy(dtype=float)
        )
        local_col = bundle.get("local_col")
        local_weight = float(bundle.get("local_weight", 0.0))

        if local_col:
            local_raw = df_in[local_col].to_numpy(dtype="float")
        else:
            local_raw = np.full(len(df_in), np.nan)

        local_log = np.where(
            np.isnan(local_raw),
            prod_base,
            np.log1p(np.maximum(np.nan_to_num(local_raw, nan=0.0), 0.0)),
        )
        anchor = local_weight * local_log + (1.0 - local_weight) * prod_base

        resid_low, resid_high = bundle["resid_clip_bounds"]
        raw_residual = bundle["sklearn_pipeline"].predict(features_df)
        clipped_residual = np.clip(raw_residual, resid_low, resid_high)
        z_hat = np.clip(anchor + clipped_residual, 0.0, np.log1p(10000.0))

        preds = np.expm1(z_hat)
        lowers = np.expm1(np.maximum(z_hat + q10, 0.0))
        uppers = np.expm1(np.maximum(z_hat + q90, 0.0))

        for pos, pid, pred, lower, upper in zip(
            eligible_indices, df_in["product_id"], preds, lowers, uppers
        ):
            responses[pos] = {
                "product_id": pid,
                "eligible": True,
                "prediction_mode": "ml_adaptive_ridge_fs02",
                "predicted_weekly_qty_w4": round(float(pred), 2),
                "lower_bound_p10": round(float(min(lower, pred)), 2),
                "upper_bound_p90": round(float(max(upper, pred)), 2),
                "note": (
                    "Estimasi penjualan tercatat pekan W4 (lead time 6 hari), "
                    "bukan rekomendasi produksi langsung."
                ),
            }

    return [item for item in responses if item is not None]


def build_next_week_feature_records(
    df_panel: pd.DataFrame,
    bundle: dict[str, Any],
    df_products: pd.DataFrame,
    include_fallback: bool = False,
) -> dict[str, Any]:
    """Construct anti-leakage W4 feature records from the last 4 observed W-TUE weeks."""
    last_week_end = pd.to_datetime(df_panel["week_end"]).max().normalize()
    forecast_origin = last_week_end + pd.Timedelta(days=2)
    target_week_start = last_week_end + pd.Timedelta(days=8)
    target_week_end = last_week_end + pd.Timedelta(days=14)

    w_lag2 = last_week_end
    w_lag3 = last_week_end - pd.Timedelta(days=7)
    w_lag4 = last_week_end - pd.Timedelta(days=14)
    w_lag5 = last_week_end - pd.Timedelta(days=21)

    feature_rows: list[dict[str, Any]] = []
    api_records: list[dict[str, Any]] = []

    for pid in sorted(bundle["eligible_products"]):
        sub = df_panel[df_panel["product_id"] == pid].set_index("week_end")["weekly_qty"]
        l2 = sub.get(w_lag2, np.nan)
        l3 = sub.get(w_lag3, np.nan)
        l4 = sub.get(w_lag4, np.nan)
        l5 = sub.get(w_lag5, np.nan)

        l2_val = float(l2) if pd.notna(l2) else None
        l3_val = float(l3) if pd.notna(l3) else None
        vals_4 = [float(v) for v in (l2, l3, l4, l5) if pd.notna(v)]
        rm4_val = round(float(np.mean(vals_4)), 4) if len(vals_4) >= 2 else None

        rec = {
            "product_id": pid,
            "lag_2": l2_val,
            "lag_3": l3_val,
            "rolling_mean_4": rm4_val,
        }
        api_records.append(rec)
        feature_rows.append(
            {
                **rec,
                "observed_weeks_last4": len(vals_4),
            }
        )

    if include_fallback:
        for pid in sorted(bundle.get("non_eligible_fallback", {}).keys()):
            fb_info = bundle["non_eligible_fallback"][pid]
            rec = {
                "product_id": pid,
                "lag_2": None,
                "lag_3": None,
                "rolling_mean_4": None,
            }
            api_records.append(rec)
            feature_rows.append(
                {
                    **rec,
                    "observed_weeks_last4": int(fb_info.get("observed_weeks", 0)),
                }
            )

    df_features = pd.DataFrame(feature_rows)
    if not df_products.empty and not df_features.empty:
        df_features = df_features.merge(
            df_products[["product_id", "product_name", "category_name"]],
            on="product_id",
            how="left",
        )
        df_features["product_name"] = df_features["product_name"].fillna(df_features["product_id"])
        df_features["category_name"] = df_features["category_name"].fillna("Tanpa Kategori")

    return {
        "records": api_records,
        "df_features": df_features,
        "last_week_end": last_week_end,
        "forecast_origin": forecast_origin,
        "target_week_start": target_week_start,
        "target_week_end": target_week_end,
    }


def run_forecast_inference(
    artifacts: ForecastArtifacts,
    feature_payload: dict[str, Any],
    inference_mode: str = INFERENCE_MODE_LOCAL,
    api_base_url: str = "",
    api_key: str = "",
) -> dict[str, Any]:
    """Execute forecast predictions using local bundle or optional Live FastAPI with safe fallback."""
    records = feature_payload["records"]
    df_features = feature_payload["df_features"]

    used_mode = "local"
    api_error: str | None = None
    model_version = str(artifacts.bundle["model_version"])
    model_name = str(artifacts.bundle["model_name"])

    if inference_mode == INFERENCE_MODE_API:
        try:
            all_preds: list[dict[str, Any]] = []
            # Endpoint schema caps records at 100 items per call
            for start in range(0, len(records), 100):
                chunk = records[start : start + 100]
                api_resp = call_forecast_api(
                    base_url=api_base_url,
                    api_key=api_key,
                    records=chunk,
                )
                all_preds.extend(api_resp["predictions"])
                model_version = str(api_resp.get("model_version", model_version))
                model_name = str(api_resp.get("model_name", model_name))
            raw_preds = all_preds
            used_mode = "api"
        except DataValidationError as exc:
            api_error = str(exc)
            raw_preds = predict_with_local_bundle(artifacts.bundle, records)
            used_mode = "local_fallback"
    else:
        raw_preds = predict_with_local_bundle(artifacts.bundle, records)

    df_pred = pd.DataFrame(raw_preds)
    df_merged = (
        df_features.merge(df_pred, on="product_id", how="left")
        .assign(
            mode_label=lambda d: d["prediction_mode"].map(PREDICTION_MODE_LABELS).fillna(
                d["prediction_mode"]
            )
        )
        .sort_values(
            ["eligible", "predicted_weekly_qty_w4", "product_id"],
            ascending=[False, False, True],
            kind="mergesort",
        )
        .reset_index(drop=True)
    )

    return {
        "df_predictions": df_merged,
        "model_version": model_version,
        "model_name": model_name,
        "used_mode": used_mode,
        "api_error": api_error,
    }


def apply_forecast_filters(
    df_predictions: pd.DataFrame,
    selected_categories: list[str] | None = None,
    selected_skus: list[str] | None = None,
) -> pd.DataFrame:
    """Apply Category and SKU filters cleanly to prediction DataFrame."""
    if df_predictions.empty:
        return df_predictions.copy()

    filtered = df_predictions.copy()
    if selected_categories:
        filtered = filtered[filtered["category_name"].isin(selected_categories)]
    if selected_skus:
        filtered = filtered[filtered["product_id"].isin(selected_skus)]
    return filtered.reset_index(drop=True)


def compute_forecast_pulse(
    df_pred_filtered: pd.DataFrame,
    artifacts: ForecastArtifacts,
) -> dict[str, Any]:
    """Compute top-level KPI pulse for the Forecasting dashboard page."""
    meta = artifacts.metadata or {}
    test_metrics = meta.get("test_metrics", {})
    conformal = meta.get("split_conformal_p10_p90", {})

    if df_pred_filtered.empty:
        return {
            "total_pred_qty": 0.0,
            "total_p10_qty": 0.0,
            "total_p90_qty": 0.0,
            "ml_count": 0,
            "fallback_count": 0,
            "top_sku_id": "-",
            "top_sku_name": "-",
            "top_sku_pred": 0.0,
            "model_name": str(artifacts.bundle["model_name"]),
            "model_version": str(artifacts.bundle["model_version"]),
            "test_mae": float(test_metrics.get("MAE", 0.0)),
            "test_wape": float(test_metrics.get("WAPE (%)", 0.0)),
            "test_rmse": float(test_metrics.get("RMSE", 0.0)),
            "test_cov_pct": float(conformal.get("test_cov_pct", 0.0)),
            "val_cov_pct": float(conformal.get("val_cov_pct", 0.0)),
        }

    valid = df_pred_filtered[df_pred_filtered["predicted_weekly_qty_w4"].notna()].copy()
    ml_count = int((df_pred_filtered["prediction_mode"] == "ml_adaptive_ridge_fs02").sum())
    fb_count = int((df_pred_filtered["prediction_mode"] == "historical_median_fallback").sum())

    if valid.empty:
        top_id, top_name, top_pred = "-", "-", 0.0
    else:
        top_row = valid.sort_values("predicted_weekly_qty_w4", ascending=False).iloc[0]
        top_id = str(top_row["product_id"])
        top_name = str(top_row["product_name"])
        top_pred = float(top_row["predicted_weekly_qty_w4"])

    return {
        "total_pred_qty": float(valid["predicted_weekly_qty_w4"].sum()) if not valid.empty else 0.0,
        "total_p10_qty": float(valid["lower_bound_p10"].sum()) if not valid.empty else 0.0,
        "total_p90_qty": float(valid["upper_bound_p90"].sum()) if not valid.empty else 0.0,
        "ml_count": ml_count,
        "fallback_count": fb_count,
        "top_sku_id": top_id,
        "top_sku_name": top_name,
        "top_sku_pred": top_pred,
        "model_name": str(artifacts.bundle["model_name"]),
        "model_version": str(artifacts.bundle["model_version"]),
        "test_mae": float(test_metrics.get("MAE", 0.0)),
        "test_wape": float(test_metrics.get("WAPE (%)", 0.0)),
        "test_rmse": float(test_metrics.get("RMSE", 0.0)),
        "test_cov_pct": float(conformal.get("test_cov_pct", 0.0)),
        "val_cov_pct": float(conformal.get("val_cov_pct", 0.0)),
    }


def compute_forecast_backtest(
    df_panel: pd.DataFrame,
    bundle: dict[str, Any],
    df_products: pd.DataFrame,
) -> pd.DataFrame:
    """Run local bundle predictions across historical panel rows with available rolling history."""
    df_bt = df_panel.copy()
    has_hist = df_bt["rolling_observed_count_4"].fillna(0) > 0

    df_bt["pred_qty"] = np.nan
    df_bt["p10"] = np.nan
    df_bt["p90"] = np.nan

    if has_hist.any():
        hist_rows = df_bt.loc[has_hist, ["product_id", "lag_2", "lag_3", "rolling_mean_4"]].to_dict(
            orient="records"
        )
        preds = predict_with_local_bundle(bundle, hist_rows)
        df_bt.loc[has_hist, "pred_qty"] = [p["predicted_weekly_qty_w4"] for p in preds]
        df_bt.loc[has_hist, "p10"] = [p["lower_bound_p10"] for p in preds]
        df_bt.loc[has_hist, "p90"] = [p["upper_bound_p90"] for p in preds]

    df_bt["abs_err"] = np.where(
        df_bt["weekly_qty"].notna() & df_bt["pred_qty"].notna(),
        np.abs(df_bt["weekly_qty"] - df_bt["pred_qty"]),
        np.nan,
    )
    df_bt["in_p10_p90"] = np.where(
        df_bt["weekly_qty"].notna() & df_bt["p10"].notna() & df_bt["p90"].notna(),
        (df_bt["weekly_qty"] >= df_bt["p10"]) & (df_bt["weekly_qty"] <= df_bt["p90"]),
        np.nan,
    )

    if not df_products.empty:
        df_bt = df_bt.merge(
            df_products[["product_id", "product_name", "category_name"]],
            on="product_id",
            how="left",
        )
        df_bt["product_name"] = df_bt["product_name"].fillna(df_bt["product_id"])
        df_bt["category_name"] = df_bt["category_name"].fillna("Tanpa Kategori")

    return df_bt.sort_values(["product_id", "week_end"], kind="mergesort").reset_index(drop=True)
