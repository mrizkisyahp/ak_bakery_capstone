# Transmart Analytics Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the standalone modular Streamlit + Plotly analytics dashboard for Adiskirani Bakery's Transmart consignment analysis (Analysis 02) with 100% metric reconciliation (`6/6 PASS`), local relational CSV + validated flat CSV upload support, and clean placeholder slots for Analysis 03 and Forecasting.

**Architecture:** Strict separation between pure Python/Pandas domain modules (`data-science/dashboard/services/`, zero `streamlit` imports), reusable Plotly chart/theme/sidebar components (`data-science/dashboard/components/`), and explicit page views (`data-science/dashboard/pages_view/`) orchestrated by `data-science/dashboard/app.py`. All numeric assertions on default data match `02_transmart_sales_analysis.ipynb` (`2026-01-13` to `2026-12-01`).

**Tech Stack:** Python 3.11 (`python`), Streamlit (`1.65.0`), Plotly (`7.1.0`), Pandas (`3.0.5`), NumPy (`2.4.6`), Pytest (`9.0.3`, including `streamlit.testing.v1.AppTest`).

**Spec:** [`data-science/docs/specs/2026-12-08-transmart-dashboard-design.md`](../specs/2026-12-08-transmart-dashboard-design.md)

---

## Global Constraints

- Use global `python` (`python -m pytest`, `python -m streamlit run`); do NOT invoke `data-science/.venv` (it only contains `pip`).
- Zero new third-party dependencies outside `data-science/requirements.txt` (`streamlit`, `pandas`, `numpy`, `plotly`).
- `data-science/dashboard/services/*` MUST NOT import `streamlit`.
- Use `pages_view/` manual navigation (NOT Streamlit's automatic `pages/` folder).
- Use Streamlit `width="stretch"` on `st.plotly_chart`, `st.dataframe`, `st.download_button`, and `st.button` (never deprecated `use_container_width`).
- Default unfiltered metrics MUST reconcile 100% with `02_transmart_sales_analysis.ipynb` (`2,076` rows, `252` sales, `6,461` units, `Rp 94,979,796`, `Rp 53,968,746` est. gross profit, `9` branches).
- Every profit metric/label MUST state **"estimasi laba kotor"** (never actual net profit); Pulse timeline MUST NOT include any linear regression trendline ($R^2 \le 0.1665$); placeholder pages MUST NOT display dummy metrics or charts.
- Do NOT modify `data-science/datasets/*` or `data-science/notebooks/03_event_sales_analysis.ipynb`.
- All Python identifiers use clean English `snake_case`; all user-facing UI labels, hover tooltips, and insights use clear Indonesian.

## Review Focus

- Uploaded CSV with UTF-8 BOM, whitespace padding, missing required columns, unparseable dates, or non-positive `quantity`/`unit_price`/`unit_hpp` (`<= 0`) -> must raise `DataValidationError` naming exact offending columns/reasons and fall back to the default local dataset without crashing *(pinned in Task 1 & Task 5)*.
- Uploaded flat `clean_transmart_transaction.csv` (`2,093` raw rows with `17` multi-invoice overlap pairs on the same `(branch_code, transaction_date, product_id)`) -> must normalize `branch_code` (`"NNN - Name - ZC"` -> `"Name"`) and aggregate overlaps so row count (`2,076`), unique `sale_id` (`252`), total qty (`6,461`), and revenue (`Rp 94,979,796`) match the relational source 100% *(pinned in Task 1)*.
- Date range filter shorter than `2 * num_weeks * 7` days (e.g., `20` days on a 4-week window) or empty 0-row filter combination -> `compute_weekly_trend` must return `is_window_valid=False` with zero `inf`/`ZeroDivisionError`, and all metric functions must return valid empty structures *(pinned in Task 2)*.
- Custom uploaded CSV containing zero or negative unit margin (`unit_price <= unit_hpp`) while C2 Quadrant is set to `Log-Log Simetris` -> `build_quadrant_scatter_chart` must fall back cleanly to linear scale and return `fell_back_to_linear=True` instead of dropping points silently or raising a log error *(pinned in Task 4)*.
- Switching sidebar navigation to placeholder pages, filtering to a single branch, or clicking `Reset Semua Filter` in a live Streamlit session -> placeholder pages must hide Transmart global filters and show zero dummy data, 1-branch filter must hide the cross-branch heatmap with `st.info` while keeping ranking + drill-down working, and `app.py` must render with zero uncaught exceptions under `AppTest` *(pinned in Task 5 & Task 6)*.

---

## File Structure Map

- `data-science/dashboard/app.py` — Entry point (`st.set_page_config`, cached local dataset loader, sidebar dispatch to page views).
- `data-science/dashboard/services/__init__.py` — Package exports for pure data/metric/insight services.
- `data-science/dashboard/services/data_loader.py` — Canonical 7-CSV relational loader, flat/joined CSV upload normalizer & validator, and template CSV builder.
- `data-science/dashboard/services/transmart_metrics.py` — Pure Pandas aggregations for global filters, Pulse KPIs/timeline, A1 Pareto, A2 4-week trend, C2 gross profit & quadrants, and A3 branch performance.
- `data-science/dashboard/services/insights.py` — Dynamic 4-item operational insight generator (`Sorotan Aksi Cepat`) and 5 transparency limitation notes.
- `data-science/dashboard/components/__init__.py` — Package exports for UI/chart components.
- `data-science/dashboard/components/theme.py` — Standardized color palette hex codes, IDR/percent/integer formatters, and shared Plotly layout helper.
- `data-science/dashboard/components/sidebar.py` — Top page navigation, Transmart data-source/CSV upload controls, global filters, and `Reset Semua Filter` state manager.
- `data-science/dashboard/components/transmart_charts.py` — All 14 interactive Plotly figure builders (Pulse + Tab 1–4 primary and drill-down charts).
- `data-science/dashboard/pages_view/__init__.py` — Package exports for page view renderers.
- `data-science/dashboard/pages_view/placeholder_pages.py` — Honest readiness views for `Event & Kategori` (Analysis 03) and `Forecasting Mingguan` (zero dummy data).
- `data-science/dashboard/pages_view/transmart_page.py` — Full Transmart Analytics page (`Executive Pulse` + 4 Decision Tabs + CSV downloads + Audit & Methodology expanders).
- `data-science/tests/test_dashboard_transmart.py` — Automated pytest suite covering `6/6 PASS` reconciliation, upload validation, edge cases, Plotly builders, and Streamlit `AppTest` flows.

---

### Task 1: Canonical Data Loader & CSV Upload Validator

**Files:**
- Create: `data-science/dashboard/services/__init__.py`
- Create: `data-science/dashboard/services/data_loader.py`
- Create: `data-science/tests/test_dashboard_transmart.py`

**Interfaces:**
- Consumes: 7 relational CSVs in `data-science/datasets/processed/relational/` (`sale_items.csv`, `sales.csv`, `sales_channels.csv`, `consignment_branches.csv`, `consignment_partners.csv`, `products.csv`, `product_categories.csv`).
- Produces:
  - `CANONICAL_COLUMNS: tuple[str, ...]` (`sale_id`, `transaction_date`, `product_id`, `product_name`, `category_name`, `branch_id`, `consignment_branch_name`, `city`, `quantity`, `unit_price`, `unit_hpp`, `subtotal`, `hpp_total`)
  - `CATALOG_COLUMNS: tuple[str, ...]` (`product_id`, `product_name`, `category_name`, `price`, `hpp`)
  - `class DataValidationError(ValueError)`
  - `@dataclass(frozen=True) class LoadedDataset(df_transmart: pd.DataFrame, df_catalog_products: pd.DataFrame, source_label: str, is_uploaded: bool, row_count: int, unique_sales_count: int)`
  - `resolve_relational_dir(base_dir: Path | None = None) -> Path`
  - `extract_branch_name(raw_branch_code: str) -> str`
  - `load_local_transmart_data(data_dir: Path | None = None) -> LoadedDataset`
  - `parse_uploaded_transmart_csv(file_source: bytes | IO[bytes], filename: str, fallback_catalog: pd.DataFrame | None = None) -> LoadedDataset`
  - `build_upload_template_csv() -> bytes`

- [ ] **Step 1: Write the failing loader & upload validation tests**

Add these exact tests to `data-science/tests/test_dashboard_transmart.py` (inserting `data-science/dashboard` on `sys.path` cleanly at module top):

```python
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
    bad_date = b"transaction_date,product_id,product_name,category_name,consignment_branch_name,quantity,unit_price,unit_hpp\nbukan-tanggal,P001,Roti,sweet bread,Transmart Cibubur,2,10000,4000\n"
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "loader or upload or template" -v`
Expected: FAIL with `ModuleNotFoundError` (`services.data_loader` not defined).

- [ ] **Step 3: Implement `data-science/dashboard/services/__init__.py` and `data-science/dashboard/services/data_loader.py`**

Implementation details pinned by spec & tests:
- `resolve_relational_dir` walks relative to `Path(__file__).resolve().parents[2] / "datasets" / "processed" / "relational"` (falling back to checking `cwd`).
- `load_local_transmart_data` loads the 7 relational CSVs, performs sequential `left join` verifying `len(df_joined) == len(df_sale_items)`, filters `(channel_kind == "CONSIGNMENT") & (consignment_partner_name == "Transmart")`, parses `transaction_date` to `datetime64[ns]`, and projects `CANONICAL_COLUMNS`.
- `extract_branch_name` splits `"NNN - <Branch Name> - ZC"` cleanly (stripping numeric prefix and trailing `" - ZC"` if present; returns stripped string otherwise).
- `parse_uploaded_transmart_csv` validates `.csv` suffix and non-empty bytes, reads with `utf-8-sig`, strips headers and string cells, maps aliases (`qty -> quantity`, `price -> unit_price`, `hpp -> unit_hpp`, `category -> category_name`), derives `consignment_branch_name` and `branch_id` from `branch_code` when absent, validates required columns, parses `transaction_date` strictly, validates numeric `> 0` without `NaN` on `quantity`, `unit_price`, `unit_hpp`, computes `subtotal` and `hpp_total` when absent, fills missing `city` with `"Tidak diketahui"`, and when `sale_id` is absent aggregates overlap rows by `["branch_id", "consignment_branch_name", "city", "transaction_date", "product_id", "product_name", "category_name"]` (summing `quantity`, `subtotal`, `hpp_total`, keeping `unit_price`/`unit_hpp` first) and assigns deterministic `sale_id` per `(consignment_branch_name, transaction_date)` sorted ascending.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "loader or upload or template" -v`
Expected: 5 PASSED, 0 warnings/errors.

- [ ] **Step 5: Commit**

```bash
git add data-science/dashboard/services/__init__.py data-science/dashboard/services/data_loader.py data-science/tests/test_dashboard_transmart.py
git commit -m "feat(data-science): add canonical Transmart data loader and CSV validator"
```

---

### Task 2: Transmart Analytics Engine (Filters, Pulse, A1, A2, C2, A3)

**Files:**
- Create: `data-science/dashboard/services/transmart_metrics.py`
- Modify: `data-science/tests/test_dashboard_transmart.py`

**Interfaces:**
- Consumes: `LoadedDataset`, `load_local_transmart_data` from `services.data_loader`.
- Produces:
  - `SEASONAL_CATEGORIES = ("cookies", "hampers")`
  - `QUADRANT_LABELS`: exact 4 strings matching notebook 02 (`"Kuadran 1: Unggulan (Volume Tinggi, Margin Tinggi)"`, `"Kuadran 2: Penggerak Volume (Volume Tinggi, Margin Lebih Rendah)"`, `"Kuadran 3: Spesialis/Musiman (Volume Rendah, Margin Tinggi)"`, `"Kuadran 4: Perlu Evaluasi (Volume Rendah, Margin Lebih Rendah)"`)
  - `apply_global_filters(df: pd.DataFrame, date_range: tuple[date, date] | None = None, branches: list[str] | None = None, category_mode: str = "all", selected_categories: list[str] | None = None) -> pd.DataFrame`
  - `compute_pulse_kpis(df: pd.DataFrame, df_catalog: pd.DataFrame, num_weeks: int = 4, min_active_weeks: int = 10) -> dict[str, Any]`
  - `compute_pulse_timeline(df: pd.DataFrame, granularity: str = "W-TUE") -> pd.DataFrame`
  - `compute_pareto(df: pd.DataFrame, threshold_pct: float = 80.0) -> dict[str, Any]`
  - `compute_product_drilldown(df: pd.DataFrame, product_id: str) -> dict[str, pd.DataFrame]`
  - `compute_weekly_trend(df: pd.DataFrame, num_weeks: int = 4, threshold_pct: float = 25.0, min_combined_qty: int = 0) -> dict[str, Any]`
  - `compute_gross_profit(df: pd.DataFrame, df_catalog: pd.DataFrame) -> dict[str, Any]`
  - `compute_branch_performance(df: pd.DataFrame, min_active_weeks: int = 10, top_n: int = 5, include_short_sample: bool = True) -> dict[str, Any]`
  - `compute_branch_drilldown(df: pd.DataFrame, branch_name: str, top_n: int = 5) -> dict[str, pd.DataFrame]`

- [ ] **Step 1: Write failing reconciliation & edge-case tests**

Append tests to `data-science/tests/test_dashboard_transmart.py` asserting exact Spec 8.3 numbers and edge cases:
- `test_metrics_pareto_a1_reconciles_with_notebook_02`: `total_qty == 6461`, `top10_qty == 4945`, `top10_share_pct == pytest.approx(76.54, abs=0.01)`, `threshold_rank == 12`, `threshold_row["product_id"] == "P001"`, `threshold_row["cumulative_pct"] == pytest.approx(81.04, abs=0.01)`, `df_pareto["cumulative_pct"].iloc[-1] == pytest.approx(100.0, abs=1e-6)`.
- `test_metrics_weekly_trend_a2_reconciles_with_notebook_02`: `is_window_valid is True`, `prev_total_qty == 343`, `last_total_qty == 403`, `overall_pct_change == pytest.approx(17.49, abs=0.05)`, `len(df_active) == 20`, `len(df_new_products) == 1`, `df_new_products.iloc[0]["product_id"] == "P065"`, `inactive_count == 33`, status counts `Naik Signifikan == 8`, `Turun Signifikan == 2`, `Stabil == 9`, zero `inf` in `df_compared["pct_change"]`.
- `test_metrics_gross_profit_c2_reconciles_with_notebook_02`: `total_est_profit == 53968746`, `total_hist_profit == 53996496`, `diff_vs_historical == -27750`, `set(df_price_reconciliation["product_id"]) == {"P018", "P062"}`, `median_qty == 17`, `median_unit_margin == 24869`, quadrant counts `K1=5, K2=23, K3=22, K4=3`, K4 IDs `{"P025", "P030", "P029"}`, `len(df_unsold_catalog) == 13`.
- `test_metrics_branch_performance_a3_reconciles_with_notebook_02`: `len(df_branches) == 9`, `int(df_branches["total_qty"].sum()) == 6461`, `int(df_branches["total_revenue"].sum()) == 94979796`, top branch `Transmart Cibubur` (`active_weeks == 45`, `avg_qty_per_active_week == pytest.approx(46.98, abs=0.01)`, `avg_revenue_per_active_week == pytest.approx(609233.93, abs=0.1)`), `set(short_sample_branches) == {"Transmart Bekasi Juanda", "Cilandak"}`, Top 5 `Kota Kasablanka` all have `category_name == "white bread"`, `df_heatmap_matrix.shape == (9, 10)`.
- `test_metrics_pulse_and_filters_edge_cases`: `compute_pulse_kpis` returns `total_qty == 6461`, `total_revenue == 94979796`, `est_gross_profit == 53968746`, `top_branch_name == "Transmart Cibubur"`; `apply_global_filters(..., category_mode="daily")` removes all `cookies` and `hampers`; empty filter returns valid zeroed KPIs & empty tables without raising; 20-day slice sets `is_window_valid=False` (`required_span_days == 56`); Jan–Apr slice computes `P062` `latest_unit_price == 20000`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "metrics" -v`
Expected: FAIL with `ModuleNotFoundError` (`services.transmart_metrics` not defined).

- [ ] **Step 3: Implement `data-science/dashboard/services/transmart_metrics.py`**

Implement the exact formulas documented in Spec Section 6 (`A1`, `A2`, `C2`, `A3`), plus:
- `apply_global_filters`: `"all"` keeps all, `"daily"` excludes `SEASONAL_CATEGORIES`, `"custom"` filters `selected_categories`; date filter converts bounds cleanly with `pd.Timestamp`; empty `branches` or `None` keeps all branches.
- `compute_pulse_timeline`: groups by `W-TUE` period (keeping `period_label`, `period_start`, `period_end`, `qty`, `revenue`, `est_gross_profit`, `active_branches`) or `"M"` month period.
- `compute_weekly_trend`: checks `available_span_days = (max_date - min_date).days + 1` against `required_span_days = 2 * num_weeks * 7`; maps action labels (`"Tambah Kuota"` vs `"Tambah Bertahap"`, `"Kurangi / Evaluasi"` vs `"Pantau Basis Kecil"`, `"Pertahankan"`, `"Pantau Produk Baru"`) using `qty_prev + qty_last >= 10` threshold.
- `compute_branch_performance`: when `include_short_sample=False`, excludes `active_weeks < min_active_weeks` from `df_branches` and `df_heatmap_matrix` while preserving `short_sample_branches` metadata.
- Every function gracefully handles `df.empty` returning consistent keys with empty DataFrames / zero scalars.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "metrics" -v`
Expected: All 5 metric tests PASSED (`6/6 PASS` reconciliation + edge cases).

- [ ] **Step 5: Commit**

```bash
git add data-science/dashboard/services/transmart_metrics.py data-science/tests/test_dashboard_transmart.py
git commit -m "feat(data-science): implement Transmart dashboard metrics engine"
```

---

### Task 3: Dynamic Insights Generator & Shared Theme/Formatters

**Files:**
- Create: `data-science/dashboard/services/insights.py`
- Create: `data-science/dashboard/components/__init__.py`
- Create: `data-science/dashboard/components/theme.py`
- Modify: `data-science/tests/test_dashboard_transmart.py`

**Interfaces:**
- Consumes: return dicts from `transmart_metrics.py`.
- Produces:
  - In `components/theme.py`:
    - `PALETTE: dict[str, str]` with exact Spec 5.1 hexes (`primary_blue="#1D4ED8"`, `medium_blue="#60A5FA"`, `slate_neutral="#94A3B8"`, `text_dark="#1E293B"`, `grid="#E2E8F0"`, `positive="#16A34A"`, `volume_driver="#2563EB"`, `seasonal="#7C3AED"`, `warning="#DC2626"`, `stable="#64748B"`)
    - `QUADRANT_COLORS: dict[str, str]`, `TREND_STATUS_COLORS: dict[str, str]`
    - `format_idr(value: float | int) -> str`
    - `format_pct(value: float | None, signed: bool = False, decimals: int = 1) -> str`
    - `format_int(value: float | int) -> str`
    - `apply_standard_layout(fig: go.Figure, title: str, height: int = 420) -> go.Figure`
  - In `services/insights.py`:
    - `DATA_LIMITATIONS_NOTES: tuple[str, ...]` (exact 5 transparency notes from Spec 8.2)
    - `generate_quick_action_insights(pareto_res: dict, trend_res: dict, profit_res: dict, branch_res: dict, pareto_threshold_pct: float = 80.0, trend_threshold_pct: float = 25.0) -> list[dict[str, str]]` (each item has `title`, `badge`, `detail` covering A1, A2, C2, A3).

- [ ] **Step 1: Write failing tests for formatters, theme palette, and dynamic insights**

Append tests to `data-science/tests/test_dashboard_transmart.py`:
- `test_theme_formatters_and_palette`: checks `format_idr(53968746) == "Rp 53.968.746"`, `format_idr(-27750) == "-Rp 27.750"`, `format_pct(17.49, signed=True) == "+17,5%"`, `format_pct(None) == "-"`, `format_int(6461) == "6.461"`, and `PALETTE["primary_blue"] == "#1D4ED8"`.
- `test_dynamic_insights_reflect_default_and_empty_states`: checks `len(DATA_LIMITATIONS_NOTES) == 5`; on default metrics `generate_quick_action_insights` returns 4 items referencing `"12 produk"` (A1), `"+25%"` / `"8 produk"` (A2), `"P025"` / `"P030"` / `"P029"` (C2), and `"Transmart Cibubur"` + `"Kota Kasablanka"` (A3); on empty metric results returns 4 safe fallback notices without raising.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "theme or insights" -v`
Expected: FAIL with `ModuleNotFoundError`.

- [ ] **Step 3: Implement `components/__init__.py`, `components/theme.py`, and `services/insights.py`**

Implement Indonesian thousand-dot / comma-decimal formatters (`Rp 53.968.746`, `+17,5%`), shared Plotly template helper (`plotly_white`, `PALETTE["text_dark"]`, `#E2E8F0` grid, readable margins), `DATA_LIMITATIONS_NOTES` matching Spec 8.2, and dynamic insight text computed strictly from the passed metric dicts (including graceful fallback text when `is_window_valid=False` or empty DataFrames).

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "theme or insights" -v`
Expected: 2 PASSED.

- [ ] **Step 5: Commit**

```bash
git add data-science/dashboard/components/__init__.py data-science/dashboard/components/theme.py data-science/dashboard/services/insights.py data-science/tests/test_dashboard_transmart.py
git commit -m "feat(data-science): add dashboard theme formatters and dynamic insights"
```

---

### Task 4: Interactive Plotly Chart Builders

**Files:**
- Create: `data-science/dashboard/components/transmart_charts.py`
- Modify: `data-science/tests/test_dashboard_transmart.py`

**Interfaces:**
- Consumes: `PALETTE`, `QUADRANT_COLORS`, `TREND_STATUS_COLORS`, `format_idr`, `format_pct`, `format_int`, `apply_standard_layout` from `components.theme`; metric dicts/DataFrames from `services.transmart_metrics`.
- Produces 14 builders:
  - `build_pulse_timeline_chart(df_timeline: pd.DataFrame, metric: str = "qty", granularity: str = "W-TUE") -> go.Figure`
  - `build_pareto_chart(df_pareto: pd.DataFrame, top_n: int | None = 15, threshold_pct: float = 80.0, threshold_row: dict | None = None) -> go.Figure`
  - `build_category_share_chart(df_categories: pd.DataFrame) -> go.Figure`
  - `build_product_weekly_chart(df_weekly: pd.DataFrame, product_label: str) -> go.Figure`
  - `build_product_branch_chart(df_by_branch: pd.DataFrame, product_label: str) -> go.Figure`
  - `build_diverging_trend_chart(df_compared: pd.DataFrame, threshold_pct: float = 25.0) -> go.Figure`
  - `build_dumbbell_volume_chart(df_compared: pd.DataFrame, num_weeks: int = 4) -> go.Figure`
  - `build_quadrant_scatter_chart(df_profit: pd.DataFrame, median_qty: float, median_unit_margin: float, use_log_scale: bool = True) -> tuple[go.Figure, bool]`
  - `build_top_bottom_profit_chart(df_profit: pd.DataFrame, sort_col: str = "est_total_gross_profit") -> go.Figure`
  - `build_quadrant_summary_chart(df_quadrant_summary: pd.DataFrame) -> go.Figure`
  - `build_branch_performance_chart(df_branches: pd.DataFrame, min_active_weeks: int = 10) -> go.Figure`
  - `build_branch_product_heatmap(df_heatmap_matrix: pd.DataFrame, df_heatmap_qty_matrix: pd.DataFrame) -> go.Figure`
  - `build_branch_top_products_chart(df_top_products: pd.DataFrame, branch_name: str) -> go.Figure`
  - `build_branch_weekly_chart(df_weekly: pd.DataFrame, branch_name: str) -> go.Figure`

- [ ] **Step 1: Write failing tests for all 14 Plotly builders + Log-Log fallback + empty guard**

Append tests to `data-science/tests/test_dashboard_transmart.py`:
- `test_all_plotly_charts_build_on_default_data`: verifies all 14 builders return `go.Figure` with `len(fig.data) >= 1` on default data, and `build_pulse_timeline_chart` has only 1 data trace (no linear trendline trace).
- `test_quadrant_scatter_falls_back_to_linear_when_non_positive_values`: constructs a small `df_profit` with `est_unit_gross_profit = -500` while `use_log_scale=True`; asserts `fig, fell_back = build_quadrant_scatter_chart(..., use_log_scale=True)` returns `fell_back is True` and `fig.layout.xaxis.type == "linear"` and `fig.layout.yaxis.type == "linear"`.
- `test_all_plotly_charts_handle_empty_dataframes_safely`: calls each builder with empty DataFrames and verifies each returns a `go.Figure` with an annotation and zero uncaught exceptions.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "plotly or quadrant_scatter" -v`
Expected: FAIL with `ModuleNotFoundError` (`components.transmart_charts` not defined).

- [ ] **Step 3: Implement `data-science/dashboard/components/transmart_charts.py`**

Implement all 14 Plotly charts matching Spec Section 5:
- Shared internal `_empty_figure(title, message)` helper for clean empty states.
- `build_pulse_timeline_chart`: single bar/area trace (`qty` or `revenue`), rich Indonesian hover (`Rentang pekan`, `Unit`, `Omzet`, `Est. Laba Kotor`, `Cabang Aktif`), subtle March 2026 seasonal peak annotation when `metric == "revenue"` and `2026-03` is present; strictly NO linear trendline.
- `build_pareto_chart`: `make_subplots(specs=[[{"secondary_y": True}]])` with bar color hierarchy (`#1D4ED8` Top 10, `#60A5FA` threshold `11..k`, `#94A3B8` rest), dashed `threshold_pct` line, and annotation on `threshold_row`.
- `build_diverging_trend_chart` & `build_dumbbell_volume_chart`: sorted ascending so highest gain appears at top; hover always displays absolute volume (`qty_prev`, `qty_last`, `avg_prev -> avg_last`).
- `build_quadrant_scatter_chart`: checks `(df_profit["total_qty"] > 0).all() and (df_profit["est_unit_gross_profit"] > 0).all()` before setting `type="log"`; returns `(fig, fell_back_to_linear)`.
- `build_branch_performance_chart`: `make_subplots(rows=1, cols=2, shared_yaxes=True)` coloring `active_weeks >= min_active_weeks` in `#1D4ED8` and `< min_active_weeks` in `#94A3B8`.
- `build_branch_product_heatmap`: `go.Heatmap` with `colorscale="Blues"`, text annotations `.1f%`, and custom hover including exact `qty`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "plotly or quadrant_scatter" -v`
Expected: 3 PASSED.

- [ ] **Step 5: Commit**

```bash
git add data-science/dashboard/components/transmart_charts.py data-science/tests/test_dashboard_transmart.py
git commit -m "feat(data-science): add interactive Plotly charts for Transmart dashboard"
```

---

### Task 5: Modular App Shell, Sidebar Global Filters & Placeholder Pages

**Files:**
- Create: `data-science/dashboard/components/sidebar.py`
- Create: `data-science/dashboard/pages_view/__init__.py`
- Create: `data-science/dashboard/pages_view/placeholder_pages.py`
- Modify: `data-science/dashboard/app.py`
- Modify: `data-science/tests/test_dashboard_transmart.py`

**Interfaces:**
- Consumes: `services.data_loader` (`load_local_transmart_data`, `parse_uploaded_transmart_csv`, `build_upload_template_csv`, `DataValidationError`, `LoadedDataset`).
- Produces:
  - `PAGE_TRANSMART = "Konsinyasi Transmart"`, `PAGE_EVENT_CATEGORY = "Event & Kategori"`, `PAGE_FORECASTING = "Forecasting Mingguan"`
  - `@dataclass(frozen=True) class SidebarState(active_page: str, dataset: LoadedDataset, upload_error: str | None, date_range: tuple[date, date], selected_branches: list[str], category_mode: str, selected_categories: list[str])`
  - `resolve_uploaded_dataset(uploaded_file: Any | None, default_dataset: LoadedDataset) -> tuple[LoadedDataset, str | None]`
  - `render_sidebar(default_dataset: LoadedDataset) -> SidebarState`
  - `render_event_category_placeholder() -> None`
  - `render_forecasting_placeholder() -> None`
  - Temporary stub in `app.py` for `PAGE_TRANSMART` (replaced in Task 6 once `transmart_page.py` exists) so `app.py` boots cleanly right away.

- [ ] **Step 1: Write failing `AppTest` & upload-fallback tests for navigation shell & placeholder pages**

Append tests to `data-science/tests/test_dashboard_transmart.py`:
- `test_resolve_uploaded_dataset_falls_back_cleanly_on_invalid_csv`: passes a mock invalid `.csv` file object (`name="rusak.csv"`, `getvalue() -> b"bad,cols\n1,2\n"`) and `default_dataset` to `resolve_uploaded_dataset`, asserting returned dataset `is default_dataset` and `upload_error` is non-empty naming missing required columns.
- `test_app_navigation_and_placeholder_pages_have_no_dummy_data`: uses `AppTest.from_file("data-science/dashboard/app.py", default_timeout=20).run()`:
  - Asserts `not at.exception`.
  - Switches sidebar radio (`key="nav_page"`) to `"Event & Kategori"` -> `at.run()`: asserts no exception, heading mentions `"Event & Kategori"`, `"Rp 18.450.000"` and `"Rp 6.820.000"` are absent, and Transmart sidebar date/branch filters (`key="filter_branches"`) are not rendered.
  - Switches sidebar radio to `"Forecasting Mingguan"` -> `at.run()`: asserts no exception, heading mentions `"Forecasting Mingguan"`, mentions `Adaptive50+Ridge` / readiness status without dummy numbers.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "navigation_and_placeholder or resolve_uploaded_dataset" -v`
Expected: FAIL (old dummy `app.py` has no `nav_page` radio and `resolve_uploaded_dataset` is not defined).

- [ ] **Step 3: Implement `sidebar.py`, `placeholder_pages.py`, and modular `app.py`**

Key requirements:
- `sidebar.py`: top `st.radio` with `key="nav_page"` for `(PAGE_TRANSMART, PAGE_EVENT_CATEGORY, PAGE_FORECASTING)`. Only when `active_page == PAGE_TRANSMART`, renders:
  1. `Sumber Data` radio (`Dataset Lokal (Default)` vs `Unggah File CSV`) + `st.download_button("Unduh Contoh Template CSV", data=build_upload_template_csv(), ..., width="stretch")` + `st.file_uploader(..., type=["csv"])`, delegated through `resolve_uploaded_dataset(uploaded_file, default_dataset)` which catches `DataValidationError` and returns `(default_dataset, str(err))`.
  2. `Rentang Tanggal` (`st.date_input` bounded by dataset min/max, `key="filter_date_range"`).
  3. `Cabang Transmart` (`st.multiselect`, empty = all, `key="filter_branches"`).
  4. `Mode Kategori Produk` (`Semua Kategori (10)`, `Produk Harian Saja`, `Pilih Manual`, `key="filter_category_mode"`) + conditional `st.multiselect(..., key="filter_categories")`.
  5. `st.button("Reset Semua Filter", on_click=_reset_filter_state, width="stretch")` resetting session state keys cleanly (callback resets global & local widget keys before rerun).
- `placeholder_pages.py`: concise status cards explaining readiness of `03_event_sales_analysis.ipynb` and `ai-service/models/sales_forecasting/` with zero dummy metrics/charts.
- `app.py`: sets `st.set_page_config`, caches `load_local_transmart_data()` with `@st.cache_data(show_spinner=False)`, calls `render_sidebar`, dispatches to page renderers.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "navigation_and_placeholder or resolve_uploaded_dataset" -v`
Expected: 2 PASSED.

- [ ] **Step 5: Commit**

```bash
git add data-science/dashboard/components/sidebar.py data-science/dashboard/pages_view/__init__.py data-science/dashboard/pages_view/placeholder_pages.py data-science/dashboard/app.py data-science/tests/test_dashboard_transmart.py
git commit -m "feat(data-science): add modular app shell, sidebar filters, and placeholder pages"
```

---

### Task 6: Complete Transmart Page View & End-to-End Verification

**Files:**
- Create: `data-science/dashboard/pages_view/transmart_page.py`
- Modify: `data-science/dashboard/app.py`
- Modify: `data-science/tests/test_dashboard_transmart.py`

**Interfaces:**
- Consumes: `SidebarState`, `services.transmart_metrics`, `services.insights`, `components.theme`, `components.transmart_charts`.
- Produces: `render_transmart_page(state: SidebarState) -> None` wired as the `PAGE_TRANSMART` handler in `app.py`.

- [ ] **Step 1: Write failing end-to-end `AppTest` tests for the full Transmart page**

Append tests to `data-science/tests/test_dashboard_transmart.py`:
- `test_transmart_page_default_render_and_interactions`: runs `AppTest.from_file("data-science/dashboard/app.py", default_timeout=25).run()`:
  - Asserts `not at.exception` and no uncaught `at.error`.
  - Checks rendered metric values/markdown contain `"6.461"`, `"Rp 94.979.796"`, `"Rp 53.968.746"`, `"Estimasi Laba Kotor"`, `"Transmart Cibubur"`, and `"Sorotan Aksi Cepat"`.
  - Switches global category mode (`key="filter_category_mode"`) to `"Produk Harian Saja"` -> `at.run()`: asserts `not at.exception` and total qty updates below `6461`.
  - Selects single branch `["Kota Kasablanka"]` (`key="filter_branches"`) -> `at.run()`: asserts `not at.exception` and at least one `st.info` message mentions `"minimal 2 cabang"`.
  - Sets `filter_date_range` to a 20-day range `(date(2026, 11, 10), date(2026, 11, 30))` -> `at.run()`: asserts `not at.exception` and `st.warning` appears for short Tab 2 window.
  - Clicks `"Reset Semua Filter"` -> `at.run()`: asserts default `"6.461"` is restored.

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m pytest data-science/tests/test_dashboard_transmart.py -k "transmart_page_default" -v`
Expected: FAIL (stub page does not render full KPIs/tabs/warnings).

- [ ] **Step 3: Implement `data-science/dashboard/pages_view/transmart_page.py` and wire into `app.py`**

Implement `render_transmart_page(state)` matching Spec Sections 3–5 & 8:
1. Header + Status Strip (active date range, row/sale count, data source label, `"estimasi laba kotor"` reminder).
2. If `state.upload_error`: display `st.error(state.upload_error)` + fallback confirmation.
3. Apply `apply_global_filters(...)`; if `df_filtered.empty`, show `st.info` empty state and return early.
4. Compute `kpis`, `pareto`, `trend`, `profit`, `branch` metrics cleanly.
5. Render 5 KPI cards (`st.columns(5)`), Pulse Timeline with local granularity (`Mingguan (W-TUE)` / `Bulanan`) & metric (`Kuantitas (Unit)` / `Omzet Bersih (Rp)`) controls, and dynamic 4-point `Sorotan Aksi Cepat`.
6. Render 4 `st.tabs`:
   - **Tab 1 — Prioritas Produksi (A1):** local `Top N`, `threshold_pct` slider, Pareto chart, Category Share chart, product selector + weekly/branch drill-down charts, full table + CSV download (`width="stretch"`).
   - **Tab 2 — Penyesuaian Kuota 4 Pekan (A2):** local `±X%` slider, window weeks (`2/4/6/8`), status filter, `"Sembunyikan volume kecil (< 10 unit / 2 jendela)"` checkbox; show `st.warning` if `not trend["is_window_valid"]`; Diverging Bar + Dumbbell chart + Baru Muncul & Non-Aktif panel + action table + CSV download.
   - **Tab 3 — Estimasi Laba & Kelayakan (C2):** local quadrant filter, sort metric, `Log-Log Simetris` / `Linear` toggle; Quadrant Scatter (showing `st.warning` if `fell_back_to_linear`) + Top/Bottom 10 bar + Quadrant Summary bar + Profit table + CSV download + `Audit Transparansi (2 SKU Beda Harga & 13 SKU Katalog Belum Terjual)` expander.
   - **Tab 4 — Performa & Alokasi Cabang (A3):** local `"Sertakan sampel pendek (< 10 pkn aktif)"` checkbox, `Top N` (`3/5/10`), branch selector; 2-panel Branch Performance bar + Cross-branch Heatmap (or `st.info` when `< 2` branches in filtered data) + Branch drill-down Top N & weekly activity charts + Branch summary table + CSV download.
7. Footer `st.expander("Catatan Metodologi & Keterbatasan Data")` rendering `DATA_LIMITATIONS_NOTES`.

- [ ] **Step 4: Run full pytest suite and headless Streamlit smoke check**

Run:
1. `python -m pytest data-science/tests/test_dashboard_transmart.py -v`
Expected: ALL tests PASSED, 0 failures.
2. Start `python -m streamlit run data-science/dashboard/app.py --server.headless true --server.port 8509` briefly, verify HTTP 200 on `http://localhost:8509` and clean logs with zero Python tracebacks, then stop the background server cleanly.

- [ ] **Step 5: Commit**

```bash
git add data-science/dashboard/pages_view/transmart_page.py data-science/dashboard/app.py data-science/tests/test_dashboard_transmart.py
git commit -m "feat(data-science): implement Transmart analytics page view and e2e tests"
```
