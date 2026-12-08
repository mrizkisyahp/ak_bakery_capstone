from __future__ import annotations

import sys
from pathlib import Path

import streamlit as st

_DASHBOARD_ROOT = Path(__file__).resolve().parent
if str(_DASHBOARD_ROOT) not in sys.path:
    sys.path.insert(0, str(_DASHBOARD_ROOT))

from components.sidebar import (  # noqa: E402
    PAGE_EVENT_CATEGORY,
    PAGE_FORECASTING,
    PAGE_TRANSMART,
    render_sidebar,
)
from components.theme import get_light_theme_css  # noqa: E402
from pages_view.placeholder_pages import (  # noqa: E402
    render_event_category_placeholder,
    render_forecasting_placeholder,
)
from pages_view.transmart_page import render_transmart_page  # noqa: E402
from services.data_loader import DataValidationError, LoadedDataset, load_local_transmart_data  # noqa: E402


@st.cache_data(show_spinner=False)
def _cached_local_dataset() -> LoadedDataset:
    return load_local_transmart_data()


def main() -> None:
    """Entry point for the modular Adiskirani Bakery analytics dashboard."""
    st.set_page_config(
        page_title="Dashboard Analitik Adiskirani Bakery",
        page_icon=":material/analytics:",
        layout="wide",
    )
    st.markdown(get_light_theme_css(), unsafe_allow_html=True)

    try:
        default_dataset = _cached_local_dataset()
    except DataValidationError as exc:
        st.error(f"Gagal memuat dataset lokal: {exc}")
        st.stop()

    state = render_sidebar(default_dataset)

    if state.active_page == PAGE_TRANSMART:
        render_transmart_page(state)
    elif state.active_page == PAGE_EVENT_CATEGORY:
        render_event_category_placeholder()
    elif state.active_page == PAGE_FORECASTING:
        render_forecasting_placeholder()


if __name__ == "__main__":
    main()
