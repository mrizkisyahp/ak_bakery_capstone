from __future__ import annotations

from collections.abc import MutableMapping
from dataclasses import dataclass
from datetime import date
from typing import Any

import streamlit as st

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

PAGE_TRANSMART = "Konsinyasi Transmart"
PAGE_EVENT_CATEGORY = "Event & Kategori"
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


def render_theme_toggle() -> bool:
    """Render Light/Dark mode toggle at the top of the sidebar (auto-detecting browser preference)."""
    st.sidebar.title(":material/storefront: Adiskirani Bakery")
    st.sidebar.caption("Dashboard Analitik Bisnis")

    if "ui_dark_mode" not in st.session_state:
        st.session_state["ui_dark_mode"] = _detect_browser_dark_mode()

    is_dark = st.sidebar.toggle(
        "Mode Gelap (Dark Mode)",
        key="ui_dark_mode",
        help="Otomatis mengikuti tema browser saat pertama dibuka; dapat diganti kapan saja.",
    )
    return bool(is_dark)


def render_sidebar(default_dataset: LoadedDataset) -> SidebarState:
    """Render top modular navigation and conditional Transmart global filters."""
    active_page = st.sidebar.radio(
        "Navigasi Halaman",
        options=[PAGE_TRANSMART, PAGE_EVENT_CATEGORY, PAGE_FORECASTING],
        key="nav_page",
    )

    df_default = default_dataset.df_transmart
    min_date = df_default["transaction_date"].min().date()
    max_date = df_default["transaction_date"].max().date()

    if active_page != PAGE_TRANSMART:
        if active_page == PAGE_FORECASTING:
            st.sidebar.divider()
            st.sidebar.info(
                "Filter global khusus Analisis 02 aktif saat membuka halaman Konsinyasi Transmart."
            )
        return SidebarState(
            active_page=active_page,
            dataset=default_dataset,
            upload_error=None,
            date_range=(min_date, max_date),
            selected_branches=[],
            category_mode="all",
            selected_categories=[],
        )

    st.sidebar.divider()
    st.sidebar.subheader(":material/database: Sumber Data")
    source_mode = st.sidebar.radio(
        "Pilih sumber data:",
        options=["Dataset Lokal (Default)", "Unggah File CSV"],
        key="data_source_mode",
    )

    active_dataset = default_dataset
    upload_error: str | None = None
    if source_mode == "Unggah File CSV":
        st.sidebar.download_button(
            label="Unduh Contoh Template CSV",
            data=build_upload_template_csv(),
            file_name="template_transmart_adiskirani.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )
        uploaded_file = st.sidebar.file_uploader(
            "Unggah CSV Transmart (format pipeline / joined)",
            type=["csv"],
            key="transmart_csv_uploader",
        )
        active_dataset, upload_error = resolve_uploaded_dataset(uploaded_file, default_dataset)

    df_active = active_dataset.df_transmart
    active_min = df_active["transaction_date"].min().date()
    active_max = df_active["transaction_date"].max().date()
    dataset_signature = (active_dataset.source_label, active_dataset.row_count, active_min, active_max)
    sync_dataset_filter_state(st.session_state, dataset_signature, active_min, active_max)

    st.sidebar.divider()
    st.sidebar.subheader(":material/filter_alt: Filter Global")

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
        "Cabang Transmart (kosong = semua)",
        options=all_branches,
        default=[],
        key="filter_branches",
    )

    cat_choice = st.sidebar.radio(
        "Mode Kategori Produk",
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
            key="filter_categories",
        )
    else:
        category_mode = "all"

    st.sidebar.button(
        "Reset Semua Filter",
        on_click=_reset_filter_state,
        key="reset_filters_btn",
        icon=":material/restart_alt:",
        width="stretch",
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
    """Render sidebar data-source and global filters dedicated to Event & Category (Analysis 03)."""
    st.sidebar.divider()
    st.sidebar.subheader(":material/database: Sumber Data")
    source_mode = st.sidebar.radio(
        "Pilih sumber data Event & Kategori:",
        options=["Dataset Lokal (Default)", "Unggah CSV Event"],
        key="ev_data_source_mode",
    )

    active_dataset = default_dataset
    upload_error: str | None = None
    if source_mode == "Unggah CSV Event":
        st.sidebar.download_button(
            label="Unduh Contoh Template CSV Event",
            data=build_event_upload_template_csv(),
            file_name="template_event_adiskirani.csv",
            mime="text/csv",
            icon=":material/download:",
            width="stretch",
        )
        uploaded_file = st.sidebar.file_uploader(
            "Unggah CSV Event (format raw / template)",
            type=["csv"],
            key="ev_csv_uploader",
        )
        active_dataset, upload_error = resolve_uploaded_event_dataset(uploaded_file, default_dataset)

    df_active = active_dataset.df_all_sales
    active_min = df_active["transaction_date"].min().date()
    active_max = df_active["transaction_date"].max().date()
    dataset_signature = (active_dataset.source_label, active_dataset.row_count, active_min, active_max)
    _sync_event_dataset_state(st.session_state, dataset_signature)

    st.sidebar.divider()
    st.sidebar.subheader(":material/filter_alt: Filter Event & Kategori")

    period_preset = st.sidebar.radio(
        "Preset Periode",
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
        "Channel Penjualan (kosong = semua)",
        options=all_channels,
        default=[],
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
        "Filter Event (kosong = semua)",
        options=all_events,
        default=[],
        key="ev_filter_events",
    )

    all_categories = sorted(active_dataset.df_categories["category_name"].dropna().unique().tolist())
    selected_categories = st.sidebar.multiselect(
        "Kategori Produk (kosong = semua)",
        options=all_categories,
        default=[],
        key="ev_filter_categories",
    )

    st.sidebar.button(
        "Reset Filter Event & Kategori",
        on_click=_reset_event_filter_state,
        key="ev_reset_filters_btn",
        icon=":material/restart_alt:",
        width="stretch",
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
