from __future__ import annotations

import sys
from pathlib import Path

import streamlit as st

_DASHBOARD_ROOT = Path(__file__).resolve().parent
if str(_DASHBOARD_ROOT) not in sys.path:
    sys.path.insert(0, str(_DASHBOARD_ROOT))

from components.sidebar import (  # noqa: E402
    PAGE_EVENT_CATEGORY,
    PAGE_EXPENSE,
    PAGE_FORECASTING,
    PAGE_TRANSMART,
    get_initial_dark_mode,
    render_event_category_sidebar,
    render_expense_sidebar,
    render_forecast_sidebar,
    render_sidebar,
    render_sidebar_footer_theme_toggle,
)
from components.theme import get_theme_css, set_active_theme_mode  # noqa: E402
from pages_view.event_category_page import render_event_category_page  # noqa: E402
from pages_view.expense_page import render_expense_page  # noqa: E402
from pages_view.forecast_page import render_forecast_page  # noqa: E402
from pages_view.transmart_page import render_transmart_page  # noqa: E402
from services.data_loader import DataValidationError, LoadedDataset, load_local_transmart_data  # noqa: E402
from services.event_category_loader import (  # noqa: E402
    AllChannelsDataset,
    load_local_all_channels_data,
)
from services.expense_loader import ExpenseDataset, load_local_expense_data  # noqa: E402
from services.forecast_loader import ForecastArtifacts, load_local_forecast_artifacts  # noqa: E402


@st.cache_data(show_spinner=False)
def _cached_local_dataset() -> LoadedDataset:
    return load_local_transmart_data()


@st.cache_data(show_spinner=False)
def _cached_event_category_dataset() -> AllChannelsDataset:
    return load_local_all_channels_data()


@st.cache_data(show_spinner=False)
def _cached_expense_dataset() -> ExpenseDataset:
    return load_local_expense_data()


@st.cache_resource(show_spinner=False)
def _cached_forecast_artifacts() -> ForecastArtifacts:
    return load_local_forecast_artifacts()


def main() -> None:
    """Entry point for the modular Adiskirani Bakery analytics dashboard."""
    st.set_page_config(
        page_title="Dashboard Analitik Adiskirani Bakery",
        page_icon=":material/analytics:",
        layout="wide",
    )

    is_dark_mode = get_initial_dark_mode()
    set_active_theme_mode(is_dark_mode)
    try:
        st.markdown(get_theme_css(dark_mode=is_dark_mode), unsafe_allow_html=True)

        try:
            default_dataset = _cached_local_dataset()
        except DataValidationError as exc:
            st.error(f"Gagal memuat dataset lokal Transmart: {exc}")
            st.stop()

        state = render_sidebar(default_dataset)

        if state.active_page == PAGE_TRANSMART:
            render_transmart_page(state)
        elif state.active_page == PAGE_EVENT_CATEGORY:
            try:
                default_event_dataset = _cached_event_category_dataset()
            except DataValidationError as exc:
                st.error(f"Gagal memuat dataset lokal Event & Kategori: {exc}")
                st.stop()
            event_state = render_event_category_sidebar(default_event_dataset)
            render_event_category_page(event_state)
        elif state.active_page == PAGE_EXPENSE:
            try:
                default_expense_dataset = _cached_expense_dataset()
            except DataValidationError as exc:
                st.error(f"Gagal memuat dataset lokal Pengeluaran: {exc}")
                st.stop()
            expense_state = render_expense_sidebar(default_expense_dataset)
            render_expense_page(expense_state)
        elif state.active_page == PAGE_FORECASTING:
            try:
                forecast_artifacts = _cached_forecast_artifacts()
            except DataValidationError as exc:
                st.error(f"Gagal memuat artefak forecasting: {exc}")
                st.stop()
            forecast_state = render_forecast_sidebar(forecast_artifacts)
            render_forecast_page(forecast_state)

        render_sidebar_footer_theme_toggle()
    finally:
        set_active_theme_mode(False)


if __name__ == "__main__":
    main()
