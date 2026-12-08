from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pytest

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
