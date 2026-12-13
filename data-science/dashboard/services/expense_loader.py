from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import Path
from typing import IO

import pandas as pd

from services.data_loader import DataValidationError, resolve_relational_dir

EXPENSE_CANONICAL_COLUMNS: tuple[str, ...] = (
    "id",
    "category_id",
    "category_name",
    "report_treatment",
    "treatment_label",
    "transaction_date",
    "amount",
    "payment_method",
    "description",
)

ALLOWED_PAYMENT_METHODS: tuple[str, ...] = ("TRANSFER", "TUNAI", "QRIS")
ALLOWED_REPORT_TREATMENTS: tuple[str, ...] = (
    "OPERATING_EXPENSE",
    "COGS_PURCHASE",
    "OWNER_DRAW_OR_PETTY_CASH",
)

_REQUIRED_UPLOAD_COLUMNS: tuple[str, ...] = (
    "transaction_date",
    "category_name",
    "amount",
    "payment_method",
    "description",
)


@dataclass(frozen=True)
class ExpenseDataset:
    """Validated expense dataset (expenses + expense_categories) for Analysis 04."""

    df_expenses: pd.DataFrame
    df_categories: pd.DataFrame
    source_label: str
    is_uploaded: bool
    row_count: int
    total_amount: int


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


def _normalize_treatment(value: object) -> object:
    if value is None or pd.isna(value):
        return pd.NA
    text = str(value).strip().upper()
    if text == "" or text == "NAN" or text == "NONE" or text == "NULL":
        return pd.NA
    return text


def load_local_expense_data(data_dir: Path | None = None) -> ExpenseDataset:
    """Load and validate expenses.csv and expense_categories.csv from relational directory."""
    rel_dir = resolve_relational_dir(data_dir)
    required_files = ["expenses.csv", "expense_categories.csv"]
    missing = [name for name in required_files if not (rel_dir / name).exists()]
    if missing:
        raise DataValidationError(
            f"File CSV pengeluaran tidak ditemukan di {rel_dir}: {', '.join(missing)}"
        )

    df_exp_raw = _strip_string_columns(pd.read_csv(rel_dir / "expenses.csv"))
    df_cat_raw = _strip_string_columns(
        pd.read_csv(rel_dir / "expense_categories.csv", keep_default_na=True)
    )

    if not df_cat_raw["id"].is_unique:
        raise DataValidationError("Duplikat PK pada expense_categories.csv.")
    if not df_exp_raw["id"].is_unique:
        raise DataValidationError("Duplikat PK pada expenses.csv.")
    if not df_exp_raw["category_id"].isin(df_cat_raw["id"]).all():
        raise DataValidationError("Integritas relasional gagal: ditemukan category_id tidak dikenal.")

    df_cat_raw["report_treatment"] = df_cat_raw["report_treatment"].map(_normalize_treatment)
    invalid_treatments = set(df_cat_raw["report_treatment"].dropna().unique()) - set(
        ALLOWED_REPORT_TREATMENTS
    )
    if invalid_treatments:
        raise DataValidationError(
            f"Nilai report_treatment tidak valid: {', '.join(sorted(invalid_treatments))}"
        )

    df_exp_raw["payment_method"] = df_exp_raw["payment_method"].astype(str).str.strip().str.upper()
    invalid_payments = set(df_exp_raw["payment_method"].unique()) - set(ALLOWED_PAYMENT_METHODS)
    if invalid_payments:
        raise DataValidationError(
            f"Nilai payment_method tidak valid: {', '.join(sorted(invalid_payments))}"
        )

    df_exp_raw["amount"] = pd.to_numeric(df_exp_raw["amount"], errors="coerce")
    if df_exp_raw["amount"].isna().any() or (df_exp_raw["amount"] <= 0).any():
        raise DataValidationError("Kolom amount wajib berupa angka positif > 0.")
    df_exp_raw["amount"] = df_exp_raw["amount"].round().astype("int64")

    parsed_dates = pd.to_datetime(
        df_exp_raw["transaction_date"], format="%Y-%m-%d", errors="coerce"
    )
    if parsed_dates.isna().any():
        raise DataValidationError("Kolom transaction_date wajib berformat YYYY-MM-DD yang valid.")
    df_exp_raw["transaction_date"] = parsed_dates.dt.normalize()

    merged = (
        df_exp_raw.merge(
            df_cat_raw[["id", "category_name", "report_treatment"]].rename(
                columns={"id": "category_id"}
            ),
            on="category_id",
            how="left",
        )
        .assign(
            treatment_label=lambda d: d["report_treatment"].fillna("UNCLASSIFIED"),
            description=lambda d: d["description"].fillna("").astype(str).str.strip(),
        )
        .loc[:, list(EXPENSE_CANONICAL_COLUMNS)]
        .sort_values(["transaction_date", "id"], kind="mergesort")
        .reset_index(drop=True)
    )

    return ExpenseDataset(
        df_expenses=merged,
        df_categories=df_cat_raw[["id", "category_name", "report_treatment"]].reset_index(drop=True),
        source_label=f"Dataset Lokal ({rel_dir.name}/expenses.csv)",
        is_uploaded=False,
        row_count=len(merged),
        total_amount=int(merged["amount"].sum()),
    )


def build_expense_upload_template_csv() -> bytes:
    """Return a clean CSV upload template compatible with parse_uploaded_expense_csv."""
    sample = pd.DataFrame(
        [
            {
                "transaction_date": "2026-04-01",
                "category_name": "Bahan Baku",
                "report_treatment": "COGS_PURCHASE",
                "amount": 450000,
                "payment_method": "QRIS",
                "description": "belanja tepung & keju",
            },
            {
                "transaction_date": "2026-04-10",
                "category_name": "Gaji & Upah",
                "report_treatment": "OPERATING_EXPENSE",
                "amount": 3900000,
                "payment_method": "TRANSFER",
                "description": "gaji karyawan bulanan",
            },
            {
                "transaction_date": "2026-04-12",
                "category_name": "Kas Kecil",
                "report_treatment": "OWNER_DRAW_OR_PETTY_CASH",
                "amount": 200000,
                "payment_method": "TUNAI",
                "description": "tarik tunai kas kecil",
            },
        ]
    )
    return sample.to_csv(index=False).encode("utf-8")


def parse_uploaded_expense_csv(
    file_source: bytes | bytearray | IO[bytes],
    filename: str,
    fallback_categories: pd.DataFrame | None = None,
) -> ExpenseDataset:
    """Parse and validate a clean uploaded expense CSV file."""
    raw_bytes = _read_raw_bytes(file_source)
    if not raw_bytes:
        raise DataValidationError("File CSV pengeluaran yang diunggah kosong.")

    try:
        df_raw = pd.read_csv(io.BytesIO(raw_bytes), keep_default_na=True)
    except Exception as exc:
        raise DataValidationError(f"File CSV pengeluaran gagal dibaca: {exc}") from exc

    if df_raw.empty:
        raise DataValidationError("File CSV pengeluaran tidak memiliki baris transaksi.")

    df = _strip_string_columns(df_raw)
    missing_cols = [col for col in _REQUIRED_UPLOAD_COLUMNS if col not in df.columns]
    if missing_cols:
        raise DataValidationError(
            "Format kolom CSV pengeluaran tidak sesuai template. Kolom wajib yang belum ada: "
            + ", ".join(missing_cols)
        )

    # Validate dates
    parsed_dates = pd.to_datetime(df["transaction_date"], format="%Y-%m-%d", errors="coerce")
    if parsed_dates.isna().any():
        bad_count = int(parsed_dates.isna().sum())
        raise DataValidationError(
            f"Ditemukan {bad_count} baris dengan format transaction_date tidak valid (wajib YYYY-MM-DD)."
        )
    df["transaction_date"] = parsed_dates.dt.normalize()

    # Validate amount
    df["amount"] = pd.to_numeric(df["amount"], errors="coerce")
    if df["amount"].isna().any() or (df["amount"] <= 0).any():
        raise DataValidationError("Semua nilai amount wajib berupa angka positif > 0.")
    df["amount"] = df["amount"].round().astype("int64")

    # Validate payment_method
    df["payment_method"] = df["payment_method"].fillna("").astype(str).str.strip().str.upper()
    invalid_pay = set(df["payment_method"].unique()) - set(ALLOWED_PAYMENT_METHODS)
    if invalid_pay:
        raise DataValidationError(
            f"payment_method wajib salah satu dari {', '.join(ALLOWED_PAYMENT_METHODS)}. "
            f"Ditemukan: {', '.join(sorted(invalid_pay))}"
        )

    # Validate category_name & description
    df["category_name"] = df["category_name"].fillna("").astype(str).str.strip()
    if (df["category_name"] == "").any():
        raise DataValidationError("Kolom category_name tidak boleh kosong.")
    df["description"] = df["description"].fillna("").astype(str).str.strip()
    if (df["description"] == "").any():
        raise DataValidationError("Kolom description tidak boleh kosong.")

    # Resolve report_treatment
    fallback_map: dict[str, object] = {}
    if fallback_categories is not None and not fallback_categories.empty:
        for _, row in fallback_categories.iterrows():
            key = str(row["category_name"]).strip().lower()
            fallback_map[key] = _normalize_treatment(row["report_treatment"])

    if "report_treatment" in df.columns:
        df["report_treatment"] = df["report_treatment"].map(_normalize_treatment)
        invalid_treat = set(df["report_treatment"].dropna().unique()) - set(
            ALLOWED_REPORT_TREATMENTS
        )
        if invalid_treat:
            raise DataValidationError(
                "report_treatment wajib salah satu dari "
                f"{', '.join(ALLOWED_REPORT_TREATMENTS)} atau kosong. "
                f"Ditemukan: {', '.join(sorted(invalid_treat))}"
            )
        # Fill missing treatment from fallback catalog when category matches
        df["report_treatment"] = df.apply(
            lambda r: fallback_map.get(r["category_name"].lower(), pd.NA)
            if pd.isna(r["report_treatment"])
            else r["report_treatment"],
            axis=1,
        )
    else:
        df["report_treatment"] = df["category_name"].map(
            lambda c: fallback_map.get(str(c).lower(), pd.NA)
        )

    # Check consistency: 1 category_name cannot have conflicting treatments
    cat_pairs = df[["category_name", "report_treatment"]].drop_duplicates()
    if not cat_pairs["category_name"].str.lower().is_unique:
        raise DataValidationError(
            "Satu nama kategori tidak boleh memiliki lebih dari satu report_treatment dalam file yang sama."
        )

    df_categories = (
        cat_pairs.sort_values("category_name", key=lambda s: s.str.lower(), kind="mergesort")
        .reset_index(drop=True)
    )
    df_categories.insert(0, "id", range(1, len(df_categories) + 1))

    cat_id_map = {
        str(row["category_name"]).lower(): int(row["id"])
        for _, row in df_categories.iterrows()
    }
    df_out = df.sort_values(["transaction_date"], kind="mergesort").reset_index(drop=True)
    df_out["id"] = range(1, len(df_out) + 1)
    df_out["category_id"] = df_out["category_name"].str.lower().map(cat_id_map).astype("int64")
    df_out["treatment_label"] = df_out["report_treatment"].fillna("UNCLASSIFIED")
    df_out = df_out.loc[:, list(EXPENSE_CANONICAL_COLUMNS)].copy()

    return ExpenseDataset(
        df_expenses=df_out,
        df_categories=df_categories[["id", "category_name", "report_treatment"]].copy(),
        source_label=f"Unggahan CSV ({filename})",
        is_uploaded=True,
        row_count=len(df_out),
        total_amount=int(df_out["amount"].sum()),
    )
