from __future__ import annotations

import io
import re
from dataclasses import dataclass
from pathlib import Path
from typing import IO

import numpy as np
import pandas as pd

from services.data_loader import (
    CATALOG_COLUMNS,
    DataValidationError,
    resolve_relational_dir,
)

ALL_SALES_COLUMNS: tuple[str, ...] = (
    "sale_id",
    "transaction_date",
    "channel_id",
    "sales_channel_name",
    "channel_kind",
    "event_period_id",
    "event_name",
    "location",
    "product_id",
    "product_name",
    "category_name",
    "quantity",
    "unit_price",
    "unit_hpp",
    "subtotal",
    "hpp_total",
)

EVENT_PERIOD_COLUMNS: tuple[str, ...] = (
    "event_period_id",
    "event_id",
    "event_name",
    "starts_at",
    "ends_at",
    "location",
    "sched_days",
)

_EVENT_COLUMN_ALIASES: dict[str, str] = {
    "product_clean": "product_name",
    "event": "event_name",
    "qty": "quantity",
    "price": "unit_price",
    "hpp": "unit_hpp",
    "total_price": "subtotal",
    "category": "category_name",
}

_REQUIRED_EVENT_UPLOAD_COLUMNS: tuple[str, ...] = (
    "transaction_date",
    "event_name",
    "product_id",
    "product_name",
    "quantity",
    "unit_price",
)


@dataclass(frozen=True)
class AllChannelsDataset:
    """Validated multi-channel dataset (Mitra Bisnis + Event) for Analysis 03."""

    df_all_sales: pd.DataFrame
    df_event_periods: pd.DataFrame
    df_categories: pd.DataFrame
    df_catalog_products: pd.DataFrame
    source_label: str
    is_uploaded: bool
    row_count: int
    unique_sales_count: int


def _strip_string_columns(df: pd.DataFrame) -> pd.DataFrame:
    cleaned = df.copy()
    cleaned.columns = [str(col).strip() for col in cleaned.columns]
    for col in cleaned.select_dtypes(include=["object", "string"]).columns:
        cleaned[col] = cleaned[col].map(lambda val: val.strip() if isinstance(val, str) else val)
    return cleaned


def _read_raw_bytes(file_source: bytes | bytearray | IO[bytes]) -> bytes:
    if isinstance(file_source, (bytes, bytearray)):
        return bytes(file_source)
    if hasattr(file_source, "getvalue"):
        return bytes(file_source.getvalue())
    return bytes(file_source.read())


def normalize_event_name(raw_name: object) -> str:
    """Normalize event names cleanly (e.g. 'ICE_BSD' -> 'ICE BSD')."""
    if raw_name is None or pd.isna(raw_name):
        return ""
    text = str(raw_name).strip().replace("_", " ")
    text = re.sub(r"\s+", " ", text)
    return text.upper()


def load_local_all_channels_data(data_dir: Path | None = None) -> AllChannelsDataset:
    """Load and join the 7 relational CSV tables across all sales channels."""
    rel_dir = resolve_relational_dir(data_dir)
    required_files = [
        "sale_items.csv",
        "sales.csv",
        "sales_channels.csv",
        "events.csv",
        "event_periods.csv",
        "products.csv",
        "product_categories.csv",
    ]
    missing_files = [name for name in required_files if not (rel_dir / name).exists()]
    if missing_files:
        raise DataValidationError(
            f"File CSV relasional tidak lengkap di {rel_dir}: {', '.join(missing_files)}"
        )

    df_items = pd.read_csv(rel_dir / "sale_items.csv")
    df_sales = pd.read_csv(rel_dir / "sales.csv", parse_dates=["transaction_date"])
    df_channels = pd.read_csv(rel_dir / "sales_channels.csv")
    df_events = pd.read_csv(rel_dir / "events.csv")
    df_evp = pd.read_csv(rel_dir / "event_periods.csv", parse_dates=["starts_at", "ends_at"])
    df_products = pd.read_csv(rel_dir / "products.csv")
    df_categories_raw = pd.read_csv(rel_dir / "product_categories.csv")

    # Integrity checks matching Notebook 03 Cell 4
    orphan_sales = len(set(df_sales["id"]) - set(df_items["sale_id"]))
    orphan_items = len(set(df_items["sale_id"]) - set(df_sales["id"]))
    unknown_products = len(set(df_items["product_id"]) - set(df_products["id"]))
    if orphan_sales > 0 or orphan_items > 0 or unknown_products > 0:
        raise DataValidationError(
            f"Integritas relasional gagal: sale_tanpa_item={orphan_sales}, "
            f"item_tanpa_sale={orphan_items}, produk_tak_dikenal={unknown_products}."
        )

    bad_subtotal = int((df_items["quantity"] * df_items["unit_price"] != df_items["subtotal"]).sum())
    if bad_subtotal > 0:
        raise DataValidationError(
            f"Integritas subtotal gagal: ditemukan {bad_subtotal} baris subtotal != qty * unit_price."
        )

    df_categories = _strip_string_columns(
        df_categories_raw[["id", "category_name"]].rename(columns={"id": "category_id"})
    ).reset_index(drop=True)

    df_catalog = _strip_string_columns(
        df_products[["id", "product_name", "product_category_id", "price", "hpp"]]
        .merge(
            df_categories_raw[["id", "category_name"]],
            left_on="product_category_id",
            right_on="id",
            how="left",
            suffixes=("", "_cat"),
        )
        .rename(columns={"id": "product_id"})
        .loc[:, list(CATALOG_COLUMNS)]
    ).reset_index(drop=True)

    df_event_periods = (
        df_evp[["id", "event_id", "starts_at", "ends_at", "location"]]
        .rename(columns={"id": "event_period_id"})
        .merge(
            df_events[["id", "event_name"]],
            left_on="event_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
    )
    df_event_periods = _strip_string_columns(df_event_periods)
    df_event_periods["event_name"] = df_event_periods["event_name"].map(normalize_event_name)
    df_event_periods["starts_at"] = pd.to_datetime(df_event_periods["starts_at"]).dt.normalize()
    df_event_periods["ends_at"] = pd.to_datetime(df_event_periods["ends_at"]).dt.normalize()
    df_event_periods["sched_days"] = (
        (df_event_periods["ends_at"] - df_event_periods["starts_at"]).dt.days + 1
    ).astype(int)
    df_event_periods = df_event_periods.loc[:, list(EVENT_PERIOD_COLUMNS)].reset_index(drop=True)

    initial_rows = len(df_items)
    df_joined = (
        df_items[["sale_id", "product_id", "quantity", "unit_price", "unit_hpp", "subtotal", "hpp_total"]]
        .merge(
            df_sales[["id", "channel_id", "event_period_id", "transaction_date"]],
            left_on="sale_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_channels[["id", "sales_channel_name", "channel_kind"]],
            left_on="channel_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_event_periods[["event_period_id", "event_name", "location"]],
            on="event_period_id",
            how="left",
        )
        .merge(
            df_products[["id", "product_name", "product_category_id"]],
            left_on="product_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_categories_raw[["id", "category_name"]],
            left_on="product_category_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
    )

    if len(df_joined) != initial_rows:
        raise DataValidationError(
            f"Integritas join gagal: baris awal {initial_rows}, sesudah join {len(df_joined)}."
        )

    df_joined = _strip_string_columns(df_joined)
    df_joined["transaction_date"] = pd.to_datetime(df_joined["transaction_date"]).dt.normalize()
    df_joined["channel_id"] = df_joined["channel_id"].astype(int)
    df_joined["event_period_id"] = df_joined["event_period_id"].astype("Int64")
    df_joined["event_name"] = df_joined["event_name"].fillna("")
    df_joined["location"] = df_joined["location"].fillna("")
    df_joined["quantity"] = df_joined["quantity"].astype(int)
    df_joined = df_joined.loc[:, list(ALL_SALES_COLUMNS)].reset_index(drop=True)

    return AllChannelsDataset(
        df_all_sales=df_joined,
        df_event_periods=df_event_periods,
        df_categories=df_categories,
        df_catalog_products=df_catalog,
        source_label="Dataset Lokal (datasets/processed/relational/)",
        is_uploaded=False,
        row_count=len(df_joined),
        unique_sales_count=int(df_joined["sale_id"].nunique()),
    )


def parse_uploaded_event_csv(
    file_source: bytes | bytearray | IO[bytes],
    filename: str,
    fallback_dataset: AllChannelsDataset | None = None,
) -> AllChannelsDataset:
    """Parse, normalize, and validate an uploaded Event CSV (raw or template format)."""
    if not str(filename).lower().endswith(".csv"):
        raise DataValidationError(f"Format file '{filename}' tidak didukung. Harap unggah file .csv.")

    raw_bytes = _read_raw_bytes(file_source)
    if not raw_bytes or not raw_bytes.strip():
        raise DataValidationError(f"File '{filename}' kosong dan tidak memiliki baris data.")

    try:
        df_raw = pd.read_csv(io.BytesIO(raw_bytes), encoding="utf-8-sig")
    except Exception as exc:
        raise DataValidationError(f"Gagal membaca CSV '{filename}': {exc}") from exc

    if df_raw.empty:
        raise DataValidationError(f"File '{filename}' tidak memiliki baris transaksi.")

    df = _strip_string_columns(df_raw)
    rename_map = {
        col: target
        for col, target in _EVENT_COLUMN_ALIASES.items()
        if col in df.columns and target not in df.columns
    }
    df = df.rename(columns=rename_map)

    missing_cols = [col for col in _REQUIRED_EVENT_UPLOAD_COLUMNS if col not in df.columns]
    if missing_cols:
        raise DataValidationError(
            "Kolom wajib tidak lengkap pada CSV Event unggahan: "
            f"{', '.join(missing_cols)}. Gunakan template CSV Event yang tersedia."
        )

    for text_col in ("event_name", "product_id", "product_name"):
        empty_mask = df[text_col].isna() | (df[text_col].astype(str).str.strip() == "")
        if empty_mask.any():
            raise DataValidationError(
                f"Kolom '{text_col}' mengandung nilai kosong pada {int(empty_mask.sum())} baris."
            )

    df["event_name"] = df["event_name"].map(normalize_event_name)
    if (df["event_name"] == "").any():
        raise DataValidationError("Kolom 'event_name' tidak boleh kosong setelah normalisasi.")

    parsed_dates = pd.to_datetime(df["transaction_date"], errors="coerce")
    bad_date_count = int(parsed_dates.isna().sum())
    if bad_date_count > 0:
        raise DataValidationError(
            f"Kolom 'transaction_date' gagal diparsing pada {bad_date_count} baris (gunakan format YYYY-MM-DD)."
        )
    df["transaction_date"] = parsed_dates.dt.normalize()

    numeric_cols_to_check = ["quantity", "unit_price"]
    if "unit_hpp" in df.columns:
        numeric_cols_to_check.append("unit_hpp")

    for num_col in numeric_cols_to_check:
        numeric_series = pd.to_numeric(df[num_col], errors="coerce")
        if num_col == "unit_price":
            invalid_mask = numeric_series.isna() | (~np.isfinite(numeric_series)) | (numeric_series < 0)
            if invalid_mask.any():
                raise DataValidationError(
                    f"Kolom '{num_col}' harus berupa angka hingga (finite) >= 0 tanpa nilai kosong "
                    f"(ditemukan {int(invalid_mask.sum())} baris tidak valid)."
                )
            df[num_col] = numeric_series
        else:
            invalid_mask = numeric_series.isna() | (~np.isfinite(numeric_series)) | (numeric_series <= 0)
            if num_col == "quantity":
                invalid_mask = invalid_mask | (numeric_series.round() <= 0)
            if invalid_mask.any():
                raise DataValidationError(
                    f"Kolom '{num_col}' harus berupa angka hingga (finite) > 0 tanpa nilai kosong "
                    f"(ditemukan {int(invalid_mask.sum())} baris tidak valid)."
                )
            df[num_col] = numeric_series

    # Exclude 0-price complimentary/sample rows (consistent with 01_dataset_processing.ipynb)
    df = df[df["unit_price"] > 0].copy()
    if df.empty:
        raise DataValidationError(
            "Kolom 'unit_price' tidak memiliki baris dengan harga > 0 setelah menyaring baris nol."
        )

    df["quantity"] = df["quantity"].round().astype(int)

    if "unit_hpp" not in df.columns:
        if fallback_dataset is not None and not fallback_dataset.df_catalog_products.empty:
            hpp_map = fallback_dataset.df_catalog_products.set_index("product_id")["hpp"].to_dict()
            df["unit_hpp"] = df["product_id"].map(hpp_map).fillna(0.0)
        else:
            df["unit_hpp"] = 0.0

    if "category_name" not in df.columns or df["category_name"].isna().any() or (
        df["category_name"].astype(str).str.strip() == ""
    ).any():
        if fallback_dataset is not None and not fallback_dataset.df_catalog_products.empty:
            cat_map = (
                fallback_dataset.df_catalog_products.set_index("product_id")["category_name"].to_dict()
            )
            if "category_name" not in df.columns:
                df["category_name"] = df["product_id"].map(cat_map)
            else:
                blank_cat = df["category_name"].isna() | (
                    df["category_name"].astype(str).str.strip() == ""
                )
                df.loc[blank_cat, "category_name"] = df.loc[blank_cat, "product_id"].map(cat_map)
        missing_cat_mask = df.get("category_name", pd.Series(index=df.index, dtype=object)).isna() | (
            df.get("category_name", pd.Series("", index=df.index)).astype(str).str.strip() == ""
        )
        if missing_cat_mask.any():
            unknown_ids = sorted(df.loc[missing_cat_mask, "product_id"].astype(str).unique().tolist())
            raise DataValidationError(
                "Kolom 'category_name' tidak ditemukan dan product_id berikut tidak terdaftar di katalog: "
                f"{', '.join(unknown_ids[:10])}."
            )

    if "subtotal" not in df.columns:
        df["subtotal"] = df["quantity"] * df["unit_price"]
    else:
        parsed_sub = pd.to_numeric(df["subtotal"], errors="coerce")
        df["subtotal"] = parsed_sub.fillna(df["quantity"] * df["unit_price"])

    if "hpp_total" not in df.columns:
        df["hpp_total"] = df["quantity"] * df["unit_hpp"]
    else:
        parsed_hpp = pd.to_numeric(df["hpp_total"], errors="coerce")
        df["hpp_total"] = parsed_hpp.fillna(df["quantity"] * df["unit_hpp"])

    if "location" not in df.columns:
        df["location"] = "Tidak diketahui"
    else:
        df["location"] = df["location"].fillna("Tidak diketahui").replace("", "Tidak diketahui")

    df["channel_id"] = 2
    df["sales_channel_name"] = "Event"
    df["channel_kind"] = "EVENT"

    event_names_sorted = sorted(df["event_name"].unique().tolist())
    event_id_map = {name: idx + 1 for idx, name in enumerate(event_names_sorted)}
    df["event_period_id"] = df["event_name"].map(event_id_map).astype("Int64")

    if "sale_id" not in df.columns or df["sale_id"].isna().any():
        df = df.reset_index(drop=True)
        df["sale_id"] = [f"UPEV-{idx:05d}" for idx in range(1, len(df) + 1)]
    else:
        df["sale_id"] = df["sale_id"].astype(str)

    df_uploaded_events = df.loc[:, list(ALL_SALES_COLUMNS)].reset_index(drop=True)

    df_event_periods = (
        df_uploaded_events.groupby(["event_period_id", "event_name", "location"], as_index=False)
        .agg(
            starts_at=("transaction_date", "min"),
            ends_at=("transaction_date", "max"),
            sched_days=("transaction_date", "nunique"),
        )
    )
    df_event_periods["event_id"] = df_event_periods["event_name"].map(event_id_map)
    df_event_periods = df_event_periods.loc[:, list(EVENT_PERIOD_COLUMNS)].reset_index(drop=True)

    if fallback_dataset is not None:
        df_consignment = fallback_dataset.df_all_sales[
            fallback_dataset.df_all_sales["channel_kind"] != "EVENT"
        ].copy()
        df_consignment["sale_id"] = df_consignment["sale_id"].astype(str)
        df_combined = pd.concat([df_consignment, df_uploaded_events], ignore_index=True)
        df_categories = fallback_dataset.df_categories.copy()
        extra_cats = sorted(set(df_combined["category_name"].unique()) - set(df_categories["category_name"]))
        if extra_cats:
            next_id = int(df_categories["category_id"].max()) + 1 if not df_categories.empty else 1
            df_extra = pd.DataFrame(
                [{"category_id": next_id + i, "category_name": name} for i, name in enumerate(extra_cats)]
            )
            df_categories = pd.concat([df_categories, df_extra], ignore_index=True)
        df_catalog = fallback_dataset.df_catalog_products.copy()
        source_label = f"Mitra Bisnis (Lokal) + Event (CSV Unggahan: {filename})"
    else:
        df_combined = df_uploaded_events
        unique_cats = sorted(df_combined["category_name"].unique().tolist())
        df_categories = pd.DataFrame(
            [{"category_id": idx + 1, "category_name": name} for idx, name in enumerate(unique_cats)]
        )
        df_catalog = (
            df_combined.groupby(["product_id", "product_name", "category_name"], as_index=False)
            .agg(price=("unit_price", "last"), hpp=("unit_hpp", "first"))
            .loc[:, list(CATALOG_COLUMNS)]
        )
        source_label = f"CSV Event Unggahan: {filename}"

    return AllChannelsDataset(
        df_all_sales=df_combined.loc[:, list(ALL_SALES_COLUMNS)].reset_index(drop=True),
        df_event_periods=df_event_periods,
        df_categories=df_categories.reset_index(drop=True),
        df_catalog_products=df_catalog.reset_index(drop=True),
        source_label=source_label,
        is_uploaded=True,
        row_count=len(df_combined),
        unique_sales_count=int(df_combined["sale_id"].nunique()),
    )


def build_event_upload_template_csv() -> bytes:
    """Build a small valid Event CSV template matching the canonical upload schema."""
    sample = pd.DataFrame(
        [
            {
                "transaction_date": "2026-10-15",
                "event_name": "KEMENHUT",
                "location": "Jakarta",
                "product_id": "P014",
                "product_name": "Original Salt Bread",
                "category_name": "salt bread",
                "quantity": 10,
                "unit_price": 16000,
                "unit_hpp": 4000,
            },
            {
                "transaction_date": "2026-10-06",
                "event_name": "MENARA MERDEKA",
                "location": "Jakarta",
                "product_id": "P013",
                "product_name": "Garlic Cheese Salt Bread",
                "category_name": "salt bread",
                "quantity": 6,
                "unit_price": 16000,
                "unit_hpp": 5000,
            },
            {
                "transaction_date": "2026-10-07",
                "event_name": "MENARA MERDEKA",
                "location": "Jakarta",
                "product_id": "P001",
                "product_name": "Cranberry Cheese Sourdough",
                "category_name": "sourdough",
                "quantity": 5,
                "unit_price": 16600,
                "unit_hpp": 5900,
            },
        ]
    )
    return sample.to_csv(index=False).encode("utf-8")
