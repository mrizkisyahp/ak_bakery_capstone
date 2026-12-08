from __future__ import annotations

import io
import re
from dataclasses import dataclass
from pathlib import Path
from typing import IO

import numpy as np
import pandas as pd

CANONICAL_COLUMNS: tuple[str, ...] = (
    "sale_id",
    "transaction_date",
    "product_id",
    "product_name",
    "category_name",
    "branch_id",
    "consignment_branch_name",
    "city",
    "quantity",
    "unit_price",
    "unit_hpp",
    "subtotal",
    "hpp_total",
)

CATALOG_COLUMNS: tuple[str, ...] = (
    "product_id",
    "product_name",
    "category_name",
    "price",
    "hpp",
)

_COLUMN_ALIASES: dict[str, str] = {
    "qty": "quantity",
    "price": "unit_price",
    "hpp": "unit_hpp",
    "category": "category_name",
}

_REQUIRED_UPLOAD_COLUMNS: tuple[str, ...] = (
    "transaction_date",
    "product_id",
    "product_name",
    "category_name",
    "consignment_branch_name",
    "quantity",
    "unit_price",
    "unit_hpp",
)

_BRANCH_CODE_PATTERN = re.compile(r"^\s*\d+\s*-\s*(.+?)\s*(?:-\s*[A-Za-z0-9]+)?\s*$")


class DataValidationError(ValueError):
    """Raised when local dataset loading or uploaded CSV validation fails."""


@dataclass(frozen=True)
class LoadedDataset:
    """Validated Transmart transaction dataset bundled with product catalog metadata."""

    df_transmart: pd.DataFrame
    df_catalog_products: pd.DataFrame
    source_label: str
    is_uploaded: bool
    row_count: int
    unique_sales_count: int


def resolve_relational_dir(base_dir: Path | None = None) -> Path:
    """Resolve the path to `datasets/processed/relational/` from module or CWD."""
    if base_dir is not None:
        candidate = Path(base_dir)
        if candidate.exists():
            return candidate
        raise DataValidationError(f"Folder dataset lokal tidak ditemukan: {candidate}")

    candidates = [
        Path(__file__).resolve().parents[2] / "datasets" / "processed" / "relational",
        Path.cwd() / "datasets" / "processed" / "relational",
        Path.cwd() / "data-science" / "datasets" / "processed" / "relational",
    ]
    for path in candidates:
        if path.exists():
            return path

    searched = ", ".join(str(p) for p in candidates)
    raise DataValidationError(
        "Folder dataset lokal tidak ditemukan. Lokasi yang diperiksa: "
        f"{searched}. Jalankan pipeline `01_dataset_processing.ipynb` atau unggah file CSV manual."
    )


def extract_branch_name(raw_branch_code: object) -> str:
    """Extract clean branch name from strings like '417 - Bintaro Jakarta - ZC'."""
    if raw_branch_code is None or pd.isna(raw_branch_code):
        return ""
    text = str(raw_branch_code).strip()
    if not text:
        return ""
    match = _BRANCH_CODE_PATTERN.match(text)
    if match:
        return match.group(1).strip()
    return text


def _strip_string_columns(df: pd.DataFrame) -> pd.DataFrame:
    cleaned = df.copy()
    cleaned.columns = [str(col).strip() for col in cleaned.columns]
    for col in cleaned.select_dtypes(include=["object", "string"]).columns:
        cleaned[col] = cleaned[col].map(lambda val: val.strip() if isinstance(val, str) else val)
    return cleaned


def load_local_transmart_data(data_dir: Path | None = None) -> LoadedDataset:
    """Load and join the 7 relational CSV tables, returning clean Transmart records."""
    rel_dir = resolve_relational_dir(data_dir)
    required_files = [
        "sale_items.csv",
        "sales.csv",
        "sales_channels.csv",
        "consignment_branches.csv",
        "consignment_partners.csv",
        "products.csv",
        "product_categories.csv",
    ]
    missing_files = [name for name in required_files if not (rel_dir / name).exists()]
    if missing_files:
        raise DataValidationError(
            f"File CSV relasional tidak lengkap di {rel_dir}: {', '.join(missing_files)}"
        )

    df_sale_items = pd.read_csv(rel_dir / "sale_items.csv")
    df_sales = pd.read_csv(rel_dir / "sales.csv")
    df_channels = pd.read_csv(rel_dir / "sales_channels.csv")
    df_branches = pd.read_csv(rel_dir / "consignment_branches.csv")
    df_partners = pd.read_csv(rel_dir / "consignment_partners.csv")
    df_products = pd.read_csv(rel_dir / "products.csv")
    df_categories = pd.read_csv(rel_dir / "product_categories.csv")

    df_catalog = (
        df_products[["id", "product_name", "product_category_id", "price", "hpp"]]
        .merge(
            df_categories[["id", "category_name"]],
            left_on="product_category_id",
            right_on="id",
            how="left",
            suffixes=("", "_cat"),
        )
        .rename(columns={"id": "product_id"})
        .loc[:, list(CATALOG_COLUMNS)]
    )
    df_catalog = _strip_string_columns(df_catalog)

    initial_rows = len(df_sale_items)
    df_joined = (
        df_sale_items[
            ["sale_id", "product_id", "quantity", "unit_price", "unit_hpp", "subtotal", "hpp_total"]
        ]
        .merge(
            df_sales[["id", "channel_id", "branch_id", "transaction_date"]],
            left_on="sale_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_channels[["id", "channel_kind"]],
            left_on="channel_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_branches[["id", "partner_id", "consignment_branch_name", "city"]],
            left_on="branch_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_partners[["id", "consignment_partner_name"]],
            left_on="partner_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_products[["id", "product_name", "product_category_id"]],
            left_on="product_id",
            right_on="id",
            how="left",
        )
        .drop(columns=["id"])
        .merge(
            df_categories[["id", "category_name"]],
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

    df_transmart = df_joined[
        (df_joined["channel_kind"] == "CONSIGNMENT")
        & (df_joined["consignment_partner_name"] == "Transmart")
    ].copy()
    df_transmart["transaction_date"] = pd.to_datetime(df_transmart["transaction_date"])
    df_transmart["branch_id"] = df_transmart["branch_id"].astype(int)
    df_transmart["quantity"] = df_transmart["quantity"].astype(int)
    df_transmart = _strip_string_columns(df_transmart)
    df_transmart = df_transmart.loc[:, list(CANONICAL_COLUMNS)].reset_index(drop=True)

    return LoadedDataset(
        df_transmart=df_transmart,
        df_catalog_products=df_catalog.reset_index(drop=True),
        source_label="Dataset Lokal (datasets/processed/relational/)",
        is_uploaded=False,
        row_count=len(df_transmart),
        unique_sales_count=int(df_transmart["sale_id"].nunique()),
    )


def _read_raw_bytes(file_source: bytes | bytearray | IO[bytes]) -> bytes:
    if isinstance(file_source, (bytes, bytearray)):
        return bytes(file_source)
    if hasattr(file_source, "getvalue"):
        return bytes(file_source.getvalue())
    return bytes(file_source.read())


def parse_uploaded_transmart_csv(
    file_source: bytes | bytearray | IO[bytes],
    filename: str,
    fallback_catalog: pd.DataFrame | None = None,
) -> LoadedDataset:
    """Parse, normalize, validate, and canonicalize an uploaded flat or joined Transmart CSV."""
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
        for col, target in _COLUMN_ALIASES.items()
        if col in df.columns and target not in df.columns
    }
    df = df.rename(columns=rename_map)

    if "consignment_branch_name" not in df.columns and "branch_code" in df.columns:
        blank_code_mask = df["branch_code"].isna() | (df["branch_code"].astype(str).str.strip() == "")
        if blank_code_mask.any():
            raise DataValidationError(
                f"Kolom 'branch_code' mengandung nilai kosong pada {int(blank_code_mask.sum())} baris."
            )
        df["consignment_branch_name"] = df["branch_code"].map(extract_branch_name)
        if "branch_id" not in df.columns:
            df["branch_id"] = df["branch_code"].astype(str)

    missing_cols = [col for col in _REQUIRED_UPLOAD_COLUMNS if col not in df.columns]
    if missing_cols:
        raise DataValidationError(
            "Kolom wajib tidak lengkap pada CSV unggahan: "
            f"{', '.join(missing_cols)}. Gunakan template CSV yang tersedia."
        )

    for text_col in ("product_id", "product_name", "category_name", "consignment_branch_name"):
        empty_mask = df[text_col].isna() | (df[text_col].astype(str).str.strip() == "")
        if empty_mask.any():
            raise DataValidationError(
                f"Kolom '{text_col}' mengandung nilai kosong pada {int(empty_mask.sum())} baris."
            )

    parsed_dates = pd.to_datetime(df["transaction_date"], errors="coerce")
    bad_date_count = int(parsed_dates.isna().sum())
    if bad_date_count > 0:
        raise DataValidationError(
            f"Kolom 'transaction_date' gagal diparsing pada {bad_date_count} baris (gunakan format YYYY-MM-DD)."
        )
    df["transaction_date"] = parsed_dates.dt.normalize()

    for num_col in ("quantity", "unit_price", "unit_hpp"):
        numeric_series = pd.to_numeric(df[num_col], errors="coerce")
        invalid_mask = numeric_series.isna() | (~np.isfinite(numeric_series)) | (numeric_series <= 0)
        if num_col == "quantity":
            invalid_mask = invalid_mask | (numeric_series.round() <= 0)
        if invalid_mask.any():
            raise DataValidationError(
                f"Kolom '{num_col}' harus berupa angka hingga (finite) > 0 tanpa nilai kosong "
                f"(ditemukan {int(invalid_mask.sum())} baris tidak valid)."
            )
        df[num_col] = numeric_series

    df["quantity"] = df["quantity"].round().astype(int)

    if "city" not in df.columns:
        df["city"] = "Tidak diketahui"
    else:
        df["city"] = df["city"].fillna("Tidak diketahui").replace("", "Tidak diketahui")

    if "branch_id" not in df.columns:
        df["branch_id"] = df["consignment_branch_name"]

    if "subtotal" not in df.columns:
        df["subtotal"] = df["quantity"] * df["unit_price"]
    else:
        df["subtotal"] = pd.to_numeric(df["subtotal"], errors="coerce").fillna(
            df["quantity"] * df["unit_price"]
        )

    if "hpp_total" not in df.columns:
        df["hpp_total"] = df["quantity"] * df["unit_hpp"]
    else:
        df["hpp_total"] = pd.to_numeric(df["hpp_total"], errors="coerce").fillna(
            df["quantity"] * df["unit_hpp"]
        )

    if "sale_id" not in df.columns or df["sale_id"].isna().any():
        group_cols = [
            "branch_id",
            "consignment_branch_name",
            "city",
            "transaction_date",
            "product_id",
            "product_name",
            "category_name",
        ]
        df = (
            df.groupby(group_cols, as_index=False, sort=True)
            .agg(
                quantity=("quantity", "sum"),
                unit_price=("unit_price", "first"),
                unit_hpp=("unit_hpp", "first"),
                subtotal=("subtotal", "sum"),
                hpp_total=("hpp_total", "sum"),
            )
            .sort_values(by=["transaction_date", "consignment_branch_name", "product_id"])
            .reset_index(drop=True)
        )
        sale_pairs = (
            df[["transaction_date", "consignment_branch_name"]]
            .drop_duplicates()
            .sort_values(by=["transaction_date", "consignment_branch_name"])
            .reset_index(drop=True)
        )
        sale_pairs["sale_id"] = [f"UP-{idx:04d}" for idx in range(1, len(sale_pairs) + 1)]
        df = df.merge(sale_pairs, on=["transaction_date", "consignment_branch_name"], how="left")

    df = df.loc[:, list(CANONICAL_COLUMNS)].reset_index(drop=True)

    if fallback_catalog is not None and not fallback_catalog.empty:
        df_catalog = fallback_catalog.loc[:, list(CATALOG_COLUMNS)].copy().reset_index(drop=True)
    else:
        df_catalog = (
            df.sort_values(by=["transaction_date", "sale_id"])
            .groupby(["product_id", "product_name", "category_name"], as_index=False)
            .agg(price=("unit_price", "last"), hpp=("unit_hpp", "first"))
            .loc[:, list(CATALOG_COLUMNS)]
            .reset_index(drop=True)
        )

    return LoadedDataset(
        df_transmart=df,
        df_catalog_products=df_catalog,
        source_label=f"CSV Unggahan: {filename}",
        is_uploaded=True,
        row_count=len(df),
        unique_sales_count=int(df["sale_id"].nunique()),
    )


def build_upload_template_csv() -> bytes:
    """Build a small valid CSV template matching the canonical upload schema."""
    sample = pd.DataFrame(
        [
            {
                "transaction_date": "2026-12-01",
                "product_id": "P016",
                "product_name": "Double Choco Sweet Bread",
                "category_name": "sweet bread",
                "consignment_branch_name": "Transmart Cibubur",
                "city": "Depok",
                "quantity": 10,
                "unit_price": 10000,
                "unit_hpp": 4000,
            },
            {
                "transaction_date": "2026-12-01",
                "product_id": "P006",
                "product_name": "Milk Cheese White Bread",
                "category_name": "white bread",
                "consignment_branch_name": "Kota Kasablanka",
                "city": "Jakarta Selatan",
                "quantity": 6,
                "unit_price": 25000,
                "unit_hpp": 9900,
            },
        ]
    )
    return sample.to_csv(index=False).encode("utf-8")
