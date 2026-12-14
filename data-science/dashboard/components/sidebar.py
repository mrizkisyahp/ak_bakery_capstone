from __future__ import annotations

from collections.abc import MutableMapping
from dataclasses import dataclass
from datetime import date
from typing import Any

import streamlit as st

from components.ui_shell import (
    render_sidebar_brand,
    render_sidebar_group_label,
    render_sidebar_nav_marker,
)
from services.data_loader import (
    DataValidationError,
    LoadedDataset,
    build_upload_template_csv,
    parse_uploaded_transmart_csv,
)
from services.event_category_loader import (
    AllChannelsDataset,
    build_event_upload_template_csv,
    parse_uploaded_event_csv,
)
from services.event_category_metrics import EVENT_WINDOW_DEFAULT
from services.expense_loader import (
    ExpenseDataset,
    build_expense_upload_template_csv,
    parse_uploaded_expense_csv,
)
from services.expense_metrics import (
    EXPENSE_FEB_MAR_WINDOW,
    EXPENSE_PERIOD_ALL,
    EXPENSE_PERIOD_CUSTOM,
    EXPENSE_PERIOD_FEB_MAR,
    PAYMENT_METHODS_ORDER,
    TREATMENT_ORDER,
)
from services.forecast_loader import ForecastArtifacts
from services.forecast_metrics import (
    INFERENCE_MODE_API,
    INFERENCE_MODE_LOCAL,
    SKU_SCOPE_ALL,
    SKU_SCOPE_ELIGIBLE,
)

PAGE_TRANSMART = "Konsinyasi Transmart"
PAGE_EVENT_CATEGORY = "Event & Kategori"
PAGE_EXPENSE = "Pengeluaran & Arus Kas"
PAGE_FORECASTING = "Forecasting Mingguan"

CATEGORY_MODE_ALL = "Semua Kategori (10)"
CATEGORY_MODE_DAILY = "Produk Harian Saja"
CATEGORY_MODE_CUSTOM = "Pilih Manual"

PERIOD_PRESET_FULL = "Sepanjang 2026 (Default)"
PERIOD_PRESET_EVENT = "Periode Event (31 Agu – 30 Okt)"
PERIOD_PRESET_CUSTOM = "Pilih Manual"


@dataclass(frozen=True)
class SidebarState:
    """Global sidebar selections shared across the active dashboard page."""

    active_page: str
    dataset: LoadedDataset
    upload_error: str | None
    date_range: tuple[date, date]
    selected_branches: list[str]
    category_mode: str
    selected_categories: list[str]


@dataclass(frozen=True)
class SidebarEventState:
    """Global sidebar selections for the Event & Category (Analysis 03) page."""

    dataset: AllChannelsDataset
    upload_error: str | None
    period_preset: str
    date_range: tuple[date, date]
    selected_channels: list[str]
    selected_events: list[str]
    selected_categories: list[str]


@dataclass(frozen=True)
class SidebarExpenseState:
    """Global sidebar selections for the Expense & Cash Outflow (Analysis 04) page."""

    dataset: ExpenseDataset
    upload_error: str | None
    period_preset: str
    date_range: tuple[date, date]
    selected_treatments: list[str]
    selected_categories: list[str]
    selected_payment_methods: list[str]


@dataclass(frozen=True)
class SidebarForecastState:
    """Global sidebar selections for the Weekly Forecasting page."""

    artifacts: ForecastArtifacts
    inference_mode: str
    api_base_url: str
    api_key: str
    sku_scope: str
    selected_categories: list[str]
    selected_skus: list[str]


def resolve_uploaded_dataset(
    uploaded_file: Any | None, default_dataset: LoadedDataset
) -> tuple[LoadedDataset, str | None]:
    """Parse an uploaded CSV or fall back cleanly to `default_dataset` with an error message."""
    if uploaded_file is None:
        return default_dataset, None
    filename = getattr(uploaded_file, "name", "uploaded.csv")
    try:
        parsed = parse_uploaded_transmart_csv(
            uploaded_file,
            filename=filename,
            fallback_catalog=default_dataset.df_catalog_products,
        )
        return parsed, None
    except DataValidationError as exc:
        return default_dataset, str(exc)


def resolve_uploaded_event_dataset(
    uploaded_file: Any | None, default_dataset: AllChannelsDataset
) -> tuple[AllChannelsDataset, str | None]:
    """Parse an uploaded Event CSV or fall back cleanly to `default_dataset` with an error message."""
    if uploaded_file is None:
        return default_dataset, None
    filename = getattr(uploaded_file, "name", "uploaded_event.csv")
    try:
        parsed = parse_uploaded_event_csv(
            uploaded_file,
            filename=filename,
            fallback_dataset=default_dataset,
        )
        return parsed, None
    except DataValidationError as exc:
        return default_dataset, str(exc)


_EVENT_RESETTABLE_WIDGET_KEYS: tuple[str, ...] = (
    "ev_date_preset",
    "ev_filter_date_range",
    "ev_filter_channels",
    "ev_filter_events",
    "ev_filter_categories",
    "ev_t1_metric",
    "ev_t1_day_basis",
    "ev_t1_hide_tiny",
    "ev_t2_selected_event",
    "ev_t2_top_n",
    "ev_t2_include_tiny_heatmap",
    "ev_t3_sort_by",
    "ev_t3_channel_metric",
    "ev_t3_include_zero",
)


def _clear_event_filter_widgets(state_store: MutableMapping[str, Any]) -> None:
    for widget_key in _EVENT_RESETTABLE_WIDGET_KEYS:
        state_store.pop(widget_key, None)


def _reset_event_filter_state() -> None:
    _clear_event_filter_widgets(st.session_state)


def _sync_event_dataset_state(
    state_store: MutableMapping[str, Any], dataset_signature: tuple[Any, ...]
) -> bool:
    previous_sig = state_store.get("_active_event_dataset_signature")
    state_store["_active_event_dataset_signature"] = dataset_signature
    if previous_sig is not None and previous_sig != dataset_signature:
        _clear_event_filter_widgets(state_store)
        return True
    return False


_RESETTABLE_WIDGET_KEYS: tuple[str, ...] = (
    "filter_date_range",
    "filter_branches",
    "filter_category_mode",
    "filter_categories",
    "pulse_granularity",
    "pulse_metric",
    "a1_top_n",
    "a1_threshold_pct",
    "a2_threshold_pct",
    "a2_num_weeks",
    "a2_status_filter",
    "a2_hide_small",
    "c2_quadrant_filter",
    "c2_sort_metric",
    "c2_scale_mode",
    "a3_include_short",
    "a3_top_n",
)


def _clear_filter_widgets(state_store: MutableMapping[str, Any]) -> None:
    for widget_key in _RESETTABLE_WIDGET_KEYS:
        state_store.pop(widget_key, None)


def sync_dataset_filter_state(
    state_store: MutableMapping[str, Any],
    dataset_signature: tuple[Any, ...],
    min_date: date,
    max_date: date,
) -> bool:
    """Clear stale filter state whenever the active dataset source changes."""
    del min_date, max_date
    previous_sig = state_store.get("_active_dataset_signature")
    state_store["_active_dataset_signature"] = dataset_signature
    if previous_sig is not None and previous_sig != dataset_signature:
        _clear_filter_widgets(state_store)
        return True
    return False


def _reset_filter_state() -> None:
    _clear_filter_widgets(st.session_state)


def _detect_browser_dark_mode() -> bool:
    """Detect whether the user's Streamlit browser theme is currently dark."""
    try:
        theme_ctx = getattr(st.context, "theme", None)
        theme_type = getattr(theme_ctx, "type", None)
        if isinstance(theme_type, str):
            return theme_type.strip().lower() == "dark"
    except Exception:
        pass
    return False


def get_initial_dark_mode() -> bool:
    """Return active Dark Mode state before rendering CSS and charts."""
    if "ui_dark_mode" not in st.session_state:
        st.session_state["ui_dark_mode"] = _detect_browser_dark_mode()
    return bool(st.session_state["ui_dark_mode"])


def render_sidebar_footer_theme_toggle() -> bool:
    """Render Dark Mode toggle neatly in the sidebar footer."""
    st.sidebar.divider()
    render_sidebar_group_label("Tampilan")
    is_dark = st.sidebar.toggle(
        "Mode Gelap",
        key="ui_dark_mode",
        help="Otomatis mengikuti tema browser saat pertama dibuka; dapat diganti kapan saja.",
    )
    return bool(is_dark)


def render_theme_toggle() -> bool:
    """Render brand header and Light/Dark mode toggle (backwards-compatible helper)."""
    render_sidebar_brand()
    return render_sidebar_footer_theme_toggle()


def render_sidebar(default_dataset: LoadedDataset) -> SidebarState:
    """Render FigCraft-style sidebar navigation and concise Transmart global filters."""
    render_sidebar_brand()
    render_sidebar_group_label("Navigasi")
    render_sidebar_nav_marker()
    active_page = st.sidebar.radio(
        "Navigasi Halaman",
        options=[PAGE_TRANSMART, PAGE_EVENT_CATEGORY, PAGE_EXPENSE, PAGE_FORECASTING],
        key="nav_page",
        label_visibility="collapsed",
    )

    df_default = default_dataset.df_transmart
    min_date = df_default["transaction_date"].min().date()
    max_date = df_default["transaction_date"].max().date()

    if active_page != PAGE_TRANSMART:
        return SidebarState(
            active_page=active_page,
            dataset=default_dataset,
            upload_error=None,
            date_range=(min_date, max_date),
            selected_branches=[],
            category_mode="all",
            selected_categories=[],
        )

    active_dataset = default_dataset
    upload_error: str | None = None
    if st.session_state.get("data_source_mode") == "Unggah File CSV":
        active_dataset, upload_error = resolve_uploaded_dataset(
            st.session_state.get("transmart_csv_uploader"), default_dataset
        )

    df_active = active_dataset.df_transmart
    active_min = df_active["transaction_date"].min().date()
    active_max = df_active["transaction_date"].max().date()
    dataset_signature = (active_dataset.source_label, active_dataset.row_count, active_min, active_max)
    sync_dataset_filter_state(st.session_state, dataset_signature, active_min, active_max)

    st.sidebar.divider()
    render_sidebar_group_label("Filter")

    raw_date_val = st.sidebar.date_input(
        "Rentang Tanggal",
        value=(active_min, active_max),
        min_value=active_min,
        max_value=active_max,
        key="filter_date_range",
    )
    if isinstance(raw_date_val, (tuple, list)):
        if len(raw_date_val) >= 2:
            date_range = (raw_date_val[0], raw_date_val[1])
        elif len(raw_date_val) == 1:
            date_range = (raw_date_val[0], raw_date_val[0])
        else:
            date_range = (active_min, active_max)
    else:
        date_range = (raw_date_val, raw_date_val)

    all_branches = sorted(df_active["consignment_branch_name"].dropna().unique().tolist())
    selected_branches = st.sidebar.multiselect(
        "Cabang",
        options=all_branches,
        default=[],
        placeholder="Semua cabang",
        key="filter_branches",
    )

    cat_choice = st.sidebar.radio(
        "Kategori Produk",
        options=[CATEGORY_MODE_ALL, CATEGORY_MODE_DAILY, CATEGORY_MODE_CUSTOM],
        key="filter_category_mode",
    )
    all_categories = sorted(df_active["category_name"].dropna().unique().tolist())
    selected_categories: list[str] = []
    if cat_choice == CATEGORY_MODE_DAILY:
        category_mode = "daily"
    elif cat_choice == CATEGORY_MODE_CUSTOM:
        category_mode = "custom"
        selected_categories = st.sidebar.multiselect(
            "Pilih Kategori",
            options=all_categories,
            default=all_categories,
            placeholder="Pilih kategori",
            key="filter_categories",
        )
    else:
        category_mode = "all"

    st.sidebar.button(
        "Reset Filter",
        on_click=_reset_filter_state,
        key="reset_filters_btn",
        icon=":material/restart_alt:",
        width="stretch",
    )

    with st.sidebar.expander("Sumber Data (CSV)", expanded=False):
        source_mode = st.radio(
            "Sumber",
            options=["Dataset Lokal (Default)", "Unggah File CSV"],
            key="data_source_mode",
            label_visibility="collapsed",
        )
        if source_mode == "Unggah File CSV":
            st.download_button(
                label="Unduh Template CSV",
                data=build_upload_template_csv(),
                file_name="template_transmart_adiskirani.csv",
                mime="text/csv",
                icon=":material/download:",
                width="stretch",
            )
            st.file_uploader(
                "Unggah CSV Transmart",
                type=["csv"],
                key="transmart_csv_uploader",
            )

    return SidebarState(
        active_page=active_page,
        dataset=active_dataset,
        upload_error=upload_error,
        date_range=date_range,
        selected_branches=selected_branches,
        category_mode=category_mode,
        selected_categories=selected_categories,
    )


def render_event_category_sidebar(default_dataset: AllChannelsDataset) -> SidebarEventState:
    """Render concise sidebar filters and collapsed CSV data source for Event & Category."""
    active_dataset = default_dataset
    upload_error: str | None = None
    if st.session_state.get("ev_data_source_mode") == "Unggah CSV Event":
        active_dataset, upload_error = resolve_uploaded_event_dataset(
            st.session_state.get("ev_csv_uploader"), default_dataset
        )

    df_active = active_dataset.df_all_sales
    active_min = df_active["transaction_date"].min().date()
    active_max = df_active["transaction_date"].max().date()
    dataset_signature = (active_dataset.source_label, active_dataset.row_count, active_min, active_max)
    _sync_event_dataset_state(st.session_state, dataset_signature)

    st.sidebar.divider()
    render_sidebar_group_label("Filter")

    period_preset = st.sidebar.radio(
        "Periode",
        options=[PERIOD_PRESET_FULL, PERIOD_PRESET_EVENT, PERIOD_PRESET_CUSTOM],
        key="ev_date_preset",
    )
    if period_preset == PERIOD_PRESET_EVENT:
        ev_start = max(active_min, EVENT_WINDOW_DEFAULT[0])
        ev_end = min(active_max, EVENT_WINDOW_DEFAULT[1])
        if ev_start <= ev_end:
            date_range = (ev_start, ev_end)
        else:
            date_range = (active_min, active_max)
    elif period_preset == PERIOD_PRESET_CUSTOM:
        raw_date_val = st.sidebar.date_input(
            "Rentang Tanggal",
            value=(active_min, active_max),
            min_value=active_min,
            max_value=active_max,
            key="ev_filter_date_range",
        )
        if isinstance(raw_date_val, (tuple, list)):
            if len(raw_date_val) >= 2:
                date_range = (raw_date_val[0], raw_date_val[1])
            elif len(raw_date_val) == 1:
                date_range = (raw_date_val[0], raw_date_val[0])
            else:
                date_range = (active_min, active_max)
        else:
            date_range = (raw_date_val, raw_date_val)
    else:
        date_range = (active_min, active_max)

    all_channels = sorted(df_active["sales_channel_name"].dropna().unique().tolist())
    selected_channels = st.sidebar.multiselect(
        "Kanal",
        options=all_channels,
        default=[],
        placeholder="Semua kanal",
        key="ev_filter_channels",
    )

    all_events = sorted(
        ev_name
        for ev_name in df_active.loc[df_active["channel_kind"] == "EVENT", "event_name"]
        .dropna()
        .unique()
        .tolist()
        if str(ev_name).strip()
    )
    selected_events = st.sidebar.multiselect(
        "Event",
        options=all_events,
        default=[],
        placeholder="Semua event",
        key="ev_filter_events",
    )

    all_categories = sorted(active_dataset.df_categories["category_name"].dropna().unique().tolist())
    selected_categories = st.sidebar.multiselect(
        "Kategori",
        options=all_categories,
        default=[],
        placeholder="Semua kategori",
        key="ev_filter_categories",
    )

    st.sidebar.button(
        "Reset Filter",
        on_click=_reset_event_filter_state,
        key="ev_reset_filters_btn",
        icon=":material/restart_alt:",
        width="stretch",
    )

    with st.sidebar.expander("Sumber Data (CSV)", expanded=False):
        source_mode = st.radio(
            "Sumber Event",
            options=["Dataset Lokal (Default)", "Unggah CSV Event"],
            key="ev_data_source_mode",
            label_visibility="collapsed",
        )
        if source_mode == "Unggah CSV Event":
            st.download_button(
                label="Unduh Template CSV Event",
                data=build_event_upload_template_csv(),
                file_name="template_event_adiskirani.csv",
                mime="text/csv",
                icon=":material/download:",
                width="stretch",
            )
            st.file_uploader(
                "Unggah CSV Event",
                type=["csv"],
                key="ev_csv_uploader",
            )

    return SidebarEventState(
        dataset=active_dataset,
        upload_error=upload_error,
        period_preset=period_preset,
        date_range=date_range,
        selected_channels=selected_channels,
        selected_events=selected_events,
        selected_categories=selected_categories,
    )


def resolve_uploaded_expense_dataset(
    uploaded_file: Any | None, default_dataset: ExpenseDataset
) -> tuple[ExpenseDataset, str | None]:
    """Parse a clean uploaded Expense CSV or fall back to `default_dataset` with an error message."""
    if uploaded_file is None:
        return default_dataset, None
    filename = getattr(uploaded_file, "name", "uploaded_expense.csv")
    try:
        parsed = parse_uploaded_expense_csv(
            uploaded_file,
            filename=filename,
            fallback_categories=default_dataset.df_categories,
        )
        return parsed, None
    except DataValidationError as exc:
        return default_dataset, str(exc)


_EXPENSE_RESETTABLE_WIDGET_KEYS: tuple[str, ...] = (
    "exp_date_preset",
    "exp_filter_date_range",
    "exp_filter_treatments",
    "exp_filter_categories",
    "exp_filter_payments",
    "exp_pareto_threshold",
)


def _clear_expense_filter_widgets(state_store: MutableMapping[str, Any]) -> None:
    for widget_key in _EXPENSE_RESETTABLE_WIDGET_KEYS:
        state_store.pop(widget_key, None)


def _reset_expense_filter_state() -> None:
    _clear_expense_filter_widgets(st.session_state)


def _sync_expense_dataset_state(
    state_store: MutableMapping[str, Any], dataset_signature: tuple[Any, ...]
) -> bool:
    previous_sig = state_store.get("_active_expense_dataset_signature")
    state_store["_active_expense_dataset_signature"] = dataset_signature
    if previous_sig is not None and previous_sig != dataset_signature:
        _clear_expense_filter_widgets(state_store)
        return True
    return False


def render_expense_sidebar(default_dataset: ExpenseDataset) -> SidebarExpenseState:
    """Render concise sidebar filters and collapsed CSV data source for Expense Analysis."""
    active_dataset = default_dataset
    upload_error: str | None = None
    if st.session_state.get("exp_data_source_mode") == "Unggah CSV Pengeluaran":
        active_dataset, upload_error = resolve_uploaded_expense_dataset(
            st.session_state.get("exp_csv_uploader"), default_dataset
        )

    df_active = active_dataset.df_expenses
    active_min = df_active["transaction_date"].min().date()
    active_max = df_active["transaction_date"].max().date()
    dataset_signature = (
        active_dataset.source_label,
        active_dataset.row_count,
        active_min,
        active_max,
    )
    _sync_expense_dataset_state(st.session_state, dataset_signature)

    st.sidebar.divider()
    render_sidebar_group_label("Filter")

    period_preset = st.sidebar.radio(
        "Periode",
        options=[EXPENSE_PERIOD_ALL, EXPENSE_PERIOD_FEB_MAR, EXPENSE_PERIOD_CUSTOM],
        key="exp_date_preset",
    )
    if period_preset == EXPENSE_PERIOD_FEB_MAR:
        win_start = max(active_min, EXPENSE_FEB_MAR_WINDOW[0])
        win_end = min(active_max, EXPENSE_FEB_MAR_WINDOW[1])
        date_range = (win_start, win_end) if win_start <= win_end else (active_min, active_max)
    elif period_preset == EXPENSE_PERIOD_CUSTOM:
        raw_date_val = st.sidebar.date_input(
            "Rentang Tanggal",
            value=(active_min, active_max),
            min_value=active_min,
            max_value=active_max,
            key="exp_filter_date_range",
        )
        if isinstance(raw_date_val, (tuple, list)):
            if len(raw_date_val) >= 2:
                date_range = (raw_date_val[0], raw_date_val[1])
            elif len(raw_date_val) == 1:
                date_range = (raw_date_val[0], raw_date_val[0])
            else:
                date_range = (active_min, active_max)
        else:
            date_range = (raw_date_val, raw_date_val)
    else:
        date_range = (active_min, active_max)

    available_treatments = [
        t for t in TREATMENT_ORDER if t in set(df_active["treatment_label"].unique())
    ]
    selected_treatments = st.sidebar.multiselect(
        "Klasifikasi",
        options=available_treatments,
        default=[],
        placeholder="Semua klasifikasi",
        key="exp_filter_treatments",
    )

    all_categories = sorted(df_active["category_name"].dropna().unique().tolist())
    selected_categories = st.sidebar.multiselect(
        "Kategori",
        options=all_categories,
        default=[],
        placeholder="Semua kategori",
        key="exp_filter_categories",
    )

    available_payments = [
        p for p in PAYMENT_METHODS_ORDER if p in set(df_active["payment_method"].unique())
    ]
    selected_payment_methods = st.sidebar.multiselect(
        "Pembayaran",
        options=available_payments,
        default=[],
        placeholder="Semua metode",
        key="exp_filter_payments",
    )

    st.sidebar.button(
        "Reset Filter",
        on_click=_reset_expense_filter_state,
        key="exp_reset_filters_btn",
        icon=":material/restart_alt:",
        width="stretch",
    )

    with st.sidebar.expander("Sumber Data (CSV)", expanded=False):
        source_mode = st.radio(
            "Sumber Pengeluaran",
            options=["Dataset Lokal (Default)", "Unggah CSV Pengeluaran"],
            key="exp_data_source_mode",
            label_visibility="collapsed",
        )
        if source_mode == "Unggah CSV Pengeluaran":
            st.download_button(
                label="Unduh Template CSV Pengeluaran",
                data=build_expense_upload_template_csv(),
                file_name="template_pengeluaran_adiskirani.csv",
                mime="text/csv",
                icon=":material/download:",
                width="stretch",
            )
            st.file_uploader(
                "Unggah CSV Pengeluaran",
                type=["csv"],
                key="exp_csv_uploader",
            )

    return SidebarExpenseState(
        dataset=active_dataset,
        upload_error=upload_error,
        period_preset=period_preset,
        date_range=date_range,
        selected_treatments=selected_treatments,
        selected_categories=selected_categories,
        selected_payment_methods=selected_payment_methods,
    )


_FORECAST_RESETTABLE_WIDGET_KEYS: tuple[str, ...] = (
    "fc_inference_mode",
    "fc_api_base_url",
    "fc_api_key",
    "fc_sku_scope",
    "fc_filter_categories",
    "fc_filter_skus",
    "fc_whatif_sku",
    "fc_bt_sku",
    "fc_bt_split_mode",
)


def _reset_forecast_filter_state() -> None:
    for widget_key in _FORECAST_RESETTABLE_WIDGET_KEYS:
        st.session_state.pop(widget_key, None)


def render_forecast_sidebar(artifacts: ForecastArtifacts) -> SidebarForecastState:
    """Render concise sidebar controls and collapsed inference mode for Forecasting."""
    st.sidebar.divider()
    render_sidebar_group_label("Filter")
    sku_scope = st.sidebar.radio(
        "Cakupan SKU",
        options=[SKU_SCOPE_ELIGIBLE, SKU_SCOPE_ALL],
        key="fc_sku_scope",
    )

    eligible_set = set(artifacts.bundle["eligible_products"])
    fallback_set = set(artifacts.bundle.get("non_eligible_fallback", {}).keys())
    allowed_ids = eligible_set if sku_scope == SKU_SCOPE_ELIGIBLE else (eligible_set | fallback_set)

    df_scoped_prods = artifacts.df_products[
        artifacts.df_products["product_id"].isin(allowed_ids)
    ].copy()
    all_categories = sorted(df_scoped_prods["category_name"].dropna().unique().tolist())
    selected_categories = st.sidebar.multiselect(
        "Kategori",
        options=all_categories,
        default=[],
        placeholder="Semua kategori",
        key="fc_filter_categories",
    )

    if selected_categories:
        df_sku_opts = df_scoped_prods[df_scoped_prods["category_name"].isin(selected_categories)]
    else:
        df_sku_opts = df_scoped_prods

    sku_options = sorted(df_sku_opts["product_id"].unique().tolist())
    sku_label_map = dict(
        zip(
            df_sku_opts["product_id"],
            df_sku_opts["product_id"] + " - " + df_sku_opts["product_name"],
        )
    )
    selected_skus = st.sidebar.multiselect(
        "Pilih SKU",
        options=sku_options,
        default=[],
        placeholder="Semua produk",
        format_func=lambda pid: sku_label_map.get(pid, pid),
        key="fc_filter_skus",
    )

    st.sidebar.button(
        "Reset Filter",
        on_click=_reset_forecast_filter_state,
        key="fc_reset_filters_btn",
        icon=":material/restart_alt:",
        width="stretch",
    )

    with st.sidebar.expander("Mode Inferensi (Lokal / API)", expanded=False):
        inference_mode = st.radio(
            "Sumber prediksi",
            options=[INFERENCE_MODE_LOCAL, INFERENCE_MODE_API],
            key="fc_inference_mode",
            label_visibility="collapsed",
        )
        api_base_url = "http://localhost:8000"
        api_key = ""
        if inference_mode == INFERENCE_MODE_API:
            api_base_url = st.text_input(
                "URL Layanan FastAPI",
                value="http://localhost:8000",
                key="fc_api_base_url",
                help="Endpoint target: POST {URL}/api/v1/forecast",
            )
            api_key = st.text_input(
                "X-API-Key (opsional)",
                value="",
                type="password",
                key="fc_api_key",
            )

    return SidebarForecastState(
        artifacts=artifacts,
        inference_mode=inference_mode,
        api_base_url=api_base_url,
        api_key=api_key,
        sku_scope=sku_scope,
        selected_categories=selected_categories,
        selected_skus=selected_skus,
    )
