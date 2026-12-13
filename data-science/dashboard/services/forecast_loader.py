from __future__ import annotations

import json
import math
import urllib.error
import urllib.request
import warnings
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import pandas as pd

from services.data_loader import DataValidationError

REQUIRED_BUNDLE_KEYS: frozenset[str] = frozenset(
    {
        "model_version",
        "model_name",
        "sklearn_pipeline",
        "num_cols",
        "prod_base",
        "global_base",
        "group_med",
        "global_med",
        "log_resid_q10",
        "log_resid_q90",
        "resid_clip_bounds",
        "eligible_products",
        "non_eligible_fallback",
    }
)


@dataclass(frozen=True)
class ForecastArtifacts:
    """Loaded forecasting bundle, metadata, spec, panel dataset, and evaluation tables."""

    bundle: dict[str, Any]
    metadata: dict[str, Any]
    spec: dict[str, Any]
    df_panel: pd.DataFrame
    df_products: pd.DataFrame
    df_experiment_ranking: pd.DataFrame
    df_per_product_error: pd.DataFrame
    bundle_source_label: str
    bundle_path: Path


def resolve_repo_root(repo_root: Path | None = None) -> Path:
    """Resolve repository root containing data-science/, model-dev/, and ai-service/."""
    if repo_root is not None:
        return Path(repo_root).resolve()

    default_root = Path(__file__).resolve().parents[3]
    if (default_root / "data-science").exists():
        return default_root

    cwd = Path.cwd().resolve()
    for candidate in (cwd, *cwd.parents):
        if (candidate / "data-science").exists():
            return candidate
    raise DataValidationError("Root repositori ak_bakery_capstone tidak ditemukan.")


def load_local_forecast_artifacts(repo_root: Path | None = None) -> ForecastArtifacts:
    """Load model bundle (prioritizing model-dev, falling back to ai-service) and datasets."""
    root = resolve_repo_root(repo_root)

    model_dev_dir = root / "model-dev" / "model_artifacts"
    ai_service_dir = root / "ai-service" / "models" / "sales_forecasting"

    model_dev_bundle = model_dev_dir / "adiskirani_forecast_bundle.joblib"
    ai_service_bundle = ai_service_dir / "adiskirani_forecast_bundle.joblib"

    if model_dev_bundle.exists():
        bundle_path = model_dev_bundle
        meta_path = model_dev_dir / "model_metadata.json"
        bundle_source_label = "model-dev/model_artifacts"
    elif ai_service_bundle.exists():
        bundle_path = ai_service_bundle
        meta_path = ai_service_dir / "model_metadata.json"
        bundle_source_label = "ai-service/models/sales_forecasting"
    else:
        raise DataValidationError(
            "Bundle model forecasting (.joblib) tidak ditemukan di model-dev/model_artifacts "
            "maupun ai-service/models/sales_forecasting."
        )

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        bundle = joblib.load(bundle_path)

    if not isinstance(bundle, dict):
        raise DataValidationError("Format bundle model forecasting tidak valid (bukan dict).")
    missing_keys = REQUIRED_BUNDLE_KEYS - set(bundle.keys())
    if missing_keys:
        raise DataValidationError(
            f"Key wajib pada bundle forecasting tidak lengkap: {sorted(missing_keys)}"
        )

    metadata: dict[str, Any] = {}
    if meta_path.exists():
        metadata = json.loads(meta_path.read_text(encoding="utf-8"))

    forecasting_dir = root / "data-science" / "datasets" / "processed" / "forecasting"
    spec_path = forecasting_dir / "forecasting_spec.json"
    panel_path = forecasting_dir / "model_ready_dataset.csv"
    if not spec_path.exists() or not panel_path.exists():
        raise DataValidationError(
            f"Artefak dataset forecasting tidak lengkap di {forecasting_dir}."
        )

    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    df_panel = pd.read_csv(panel_path, parse_dates=["week_start", "week_end"])
    df_panel["week_start"] = pd.to_datetime(df_panel["week_start"]).dt.normalize()
    df_panel["week_end"] = pd.to_datetime(df_panel["week_end"]).dt.normalize()
    df_panel["product_id"] = df_panel["product_id"].astype(str).str.strip()

    relational_dir = root / "data-science" / "datasets" / "processed" / "relational"
    products_path = relational_dir / "products.csv"
    categories_path = relational_dir / "product_categories.csv"
    if not products_path.exists() or not categories_path.exists():
        raise DataValidationError(
            f"Tabel produk relasional tidak ditemukan di {relational_dir}."
        )

    df_prod_raw = pd.read_csv(products_path)
    df_cat_raw = pd.read_csv(categories_path)
    df_products = (
        df_prod_raw[["id", "product_name", "product_category_id", "price", "hpp"]]
        .merge(
            df_cat_raw[["id", "category_name"]],
            left_on="product_category_id",
            right_on="id",
            how="left",
            suffixes=("", "_cat"),
        )
        .rename(columns={"id": "product_id"})
        .loc[:, ["product_id", "product_name", "category_name", "price", "hpp"]]
        .copy()
    )
    df_products["product_id"] = df_products["product_id"].astype(str).str.strip()
    df_products["product_name"] = df_products["product_name"].fillna("").astype(str).str.strip()
    df_products["category_name"] = (
        df_products["category_name"].fillna("Tanpa Kategori").astype(str).str.strip()
    )

    ranking_path = model_dev_dir / "experiment_ranking.csv"
    df_experiment_ranking = (
        pd.read_csv(ranking_path) if ranking_path.exists() else pd.DataFrame()
    )

    per_prod_path = model_dev_dir / "test_per_product_error.csv"
    df_per_product_error = (
        pd.read_csv(per_prod_path) if per_prod_path.exists() else pd.DataFrame()
    )

    return ForecastArtifacts(
        bundle=bundle,
        metadata=metadata,
        spec=spec,
        df_panel=df_panel,
        df_products=df_products,
        df_experiment_ranking=df_experiment_ranking,
        df_per_product_error=df_per_product_error,
        bundle_source_label=bundle_source_label,
        bundle_path=bundle_path,
    )


def _sanitize_record_for_json(record: dict[str, Any]) -> dict[str, Any]:
    clean: dict[str, Any] = {"product_id": str(record.get("product_id", "")).strip()}
    for col in ("lag_2", "lag_3", "rolling_mean_4"):
        val = record.get(col)
        if val is None:
            clean[col] = None
        else:
            try:
                fval = float(val)
            except (TypeError, ValueError):
                clean[col] = None
            else:
                clean[col] = fval if math.isfinite(fval) else None
    return clean


def call_forecast_api(
    base_url: str,
    api_key: str,
    records: list[dict[str, Any]],
    timeout: float = 10.0,
) -> dict[str, Any]:
    """Call FastAPI POST /api/v1/forecast endpoint using Python stdlib urllib."""
    cleaned_url = str(base_url or "").strip().rstrip("/")
    if not cleaned_url:
        raise DataValidationError("URL FastAPI tidak boleh kosong.")
    if not records:
        raise DataValidationError("Daftar records untuk API forecast tidak boleh kosong.")

    endpoint = f"{cleaned_url}/api/v1/forecast"
    payload = {"records": [_sanitize_record_for_json(r) for r in records]}
    body = json.dumps(payload, allow_nan=False).encode("utf-8")

    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    cleaned_key = str(api_key or "").strip()
    if cleaned_key:
        headers["X-API-Key"] = cleaned_key

    req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw_text = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", errors="ignore")[:240]
        except Exception:
            detail = ""
        raise DataValidationError(
            f"FastAPI mengembalikan HTTP {exc.code} ({exc.reason}). {detail}".strip()
        ) from exc
    except urllib.error.URLError as exc:
        raise DataValidationError(
            f"Gagal menghubungi layanan FastAPI di {endpoint}: {exc.reason}"
        ) from exc
    except TimeoutError as exc:
        raise DataValidationError(f"Timeout menghubungi FastAPI di {endpoint}.") from exc

    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise DataValidationError(f"Respons JSON dari FastAPI tidak valid: {exc}") from exc

    if not isinstance(parsed, dict) or not parsed.get("success"):
        raise DataValidationError("Respons FastAPI tidak menyertakan success=true.")
    preds = parsed.get("predictions")
    if not isinstance(preds, list) or len(preds) != len(records):
        raise DataValidationError(
            "Jumlah item predictions dari FastAPI tidak cocok dengan jumlah records."
        )
    return parsed
