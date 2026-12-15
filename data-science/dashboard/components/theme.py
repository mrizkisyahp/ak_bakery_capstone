from __future__ import annotations

import math

import plotly.graph_objects as go

from services.transmart_metrics import QUADRANT_LABELS

LIGHT_INK = "#0F172A"
LIGHT_SUBTLE_INK = "#334155"
LIGHT_BORDER = "#CBD5E1"

DARK_BG = "#0F172A"
DARK_SURFACE = "#1E293B"
DARK_BORDER = "#334155"
DARK_INK = "#F8FAFC"
DARK_SUBTLE_INK = "#CBD5E1"

_ACTIVE_DARK_MODE: bool = False

_DARK_TEXT_REPLACEMENTS: frozenset[str] = frozenset(
    {"#0f172a", "#1e293b", "#334155", "black", "#000000"}
)

PALETTE: dict[str, str] = {
    "primary_blue": "#1D4ED8",
    "medium_blue": "#60A5FA",
    "slate_neutral": "#94A3B8",
    "text_dark": "#1E293B",
    "grid": "#E2E8F0",
    "positive": "#16A34A",
    "volume_driver": "#2563EB",
    "seasonal": "#7C3AED",
    "warning": "#DC2626",
    "stable": "#64748B",
}

QUADRANT_COLORS: dict[str, str] = {
    QUADRANT_LABELS[0]: PALETTE["positive"],
    QUADRANT_LABELS[1]: PALETTE["volume_driver"],
    QUADRANT_LABELS[2]: PALETTE["seasonal"],
    QUADRANT_LABELS[3]: PALETTE["warning"],
}

TREND_STATUS_COLORS: dict[str, str] = {
    "Naik Signifikan": PALETTE["positive"],
    "Turun Signifikan": PALETTE["warning"],
    "Stabil": PALETTE["stable"],
    "Baru Muncul": PALETTE["seasonal"],
}

EVENT_RELIABILITY_COLORS: dict[str, str] = {
    "Sampel Lebih Stabil (>= 2 hari)": PALETTE["primary_blue"],
    "Sampel 1 Hari": PALETTE["medium_blue"],
    "Sampel Sangat Kecil (< 10 trx)": PALETTE["slate_neutral"],
}

CHANNEL_COLORS: dict[str, str] = {
    "Mitra Bisnis": PALETTE["primary_blue"],
    "Event": "#D97706",
}

EXPENSE_TREATMENT_COLORS: dict[str, str] = {
    "OPERATING_EXPENSE": "#2E6F9E",
    "COGS_PURCHASE": "#D97706",
    "OWNER_DRAW_OR_PETTY_CASH": "#64748B",
    "UNCLASSIFIED": "#DC2626",
}

PAYMENT_METHOD_COLORS: dict[str, str] = {
    "TRANSFER": "#1D4ED8",
    "TUNAI": "#0D9488",
    "QRIS": "#F59E0B",
}

FORECAST_MODE_COLORS: dict[str, str] = {
    "ml_adaptive_ridge_fs02": "#1D4ED8",
    "historical_median_fallback": "#D97706",
    "not_supported_unknown_sku": "#94A3B8",
}

FORECAST_SPLIT_COLORS: dict[str, str] = {
    "Train": "#64748B",
    "Validation": "#D97706",
    "Test": "#1D4ED8",
}

CATEGORY_COLORS: dict[str, str] = {
    "sweet bread": PALETTE["primary_blue"],
    "white bread": "#0284C7",
    "salt bread": "#D97706",
    "sourdough": PALETTE["seasonal"],
    "hampers": PALETTE["positive"],
    "cookies": "#059669",
    "cake": "#0891B2",
    "sponge cake": "#6366F1",
    "roll bread": PALETTE["stable"],
    "loaf bread": "#475569",
    "chiffon": PALETTE["slate_neutral"],
}


def set_active_theme_mode(dark_mode: bool) -> None:
    """Set the active Light/Dark theme mode used by all Plotly builders during this run."""
    global _ACTIVE_DARK_MODE
    _ACTIVE_DARK_MODE = bool(dark_mode)


def get_active_theme_mode() -> bool:
    """Return True if Dark Mode is currently active."""
    return _ACTIVE_DARK_MODE


def format_int(value: float | int | None) -> str:
    """Format an integer with Indonesian thousand-dot separators."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return "-"
    return f"{int(round(value)):,}".replace(",", ".")


def format_idr(value: float | int | None) -> str:
    """Format a currency amount in IDR ('Rp 53.968.746' or '-Rp 27.750')."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return "-"
    rounded = int(round(value))
    sign = "-" if rounded < 0 else ""
    formatted = f"{abs(rounded):,}".replace(",", ".")
    return f"{sign}Rp {formatted}"


def format_pct(value: float | None, signed: bool = False, decimals: int = 1) -> str:
    """Format a percentage using Indonesian decimal comma ('+17,5%' or '76,5%')."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return "-"
    prefix = "+" if signed and value > 0 else ""
    formatted = f"{prefix}{value:.{decimals}f}%".replace(".", ",")
    return formatted


def apply_standard_layout(
    fig: go.Figure,
    title: str,
    height: int = 420,
    dark_mode: bool | None = None,
) -> go.Figure:
    """Apply consistent Light or Dark typography, high-contrast ink, margins, and subtle gridlines."""
    is_dark = _ACTIVE_DARK_MODE if dark_mode is None else bool(dark_mode)

    if is_dark:
        template = "plotly_dark"
        bg_color = DARK_BG
        ink_color = DARK_INK
        tick_color = DARK_SUBTLE_INK
        grid_color = DARK_BORDER
        line_color = "#475569"
        hover_bg = DARK_SURFACE
        hover_border = "#475569"
    else:
        template = "plotly_white"
        bg_color = "#FFFFFF"
        ink_color = LIGHT_INK
        tick_color = PALETTE["text_dark"]
        grid_color = PALETTE["grid"]
        line_color = LIGHT_BORDER
        hover_bg = "#FFFFFF"
        hover_border = LIGHT_BORDER

    fig.update_layout(
        template=template,
        paper_bgcolor=bg_color,
        plot_bgcolor=bg_color,
        title=dict(
            text=title,
            font=dict(family="Inter, Segoe UI, Arial, sans-serif", size=16, color=ink_color),
            x=0.0,
            xanchor="left",
        ),
        font=dict(family="Inter, Segoe UI, Arial, sans-serif", color=ink_color, size=13),
        legend=dict(font=dict(size=12, color=ink_color)),
        height=height,
        margin=dict(l=24, r=24, t=60, b=40),
        hoverlabel=dict(
            bgcolor=hover_bg,
            bordercolor=hover_border,
            font=dict(family="Inter, Segoe UI, Arial, sans-serif", size=13, color=ink_color),
        ),
    )
    fig.update_xaxes(
        gridcolor=grid_color,
        linecolor=line_color,
        zerolinecolor=line_color,
        title_font=dict(size=13, color=ink_color),
        tickfont=dict(size=12, color=tick_color),
    )
    fig.update_yaxes(
        gridcolor=grid_color,
        linecolor=line_color,
        zerolinecolor=line_color,
        title_font=dict(size=13, color=ink_color),
        tickfont=dict(size=12, color=tick_color),
    )

    for ann in fig.layout.annotations:
        current_color = (ann.font.color or "").strip().lower() if ann.font and ann.font.color else ""
        if not current_color or (is_dark and current_color in _DARK_TEXT_REPLACEMENTS):
            ann.update(font_color=ink_color)
        if ann.font is None or not ann.font.size:
            ann.update(font_size=14)

    if is_dark:
        for trace in fig.data:
            if hasattr(trace, "textfont") and trace.textfont is not None:
                tf_color = (trace.textfont.color or "").strip().lower()
                if tf_color in _DARK_TEXT_REPLACEMENTS:
                    trace.textfont.color = DARK_INK
            if isinstance(trace, go.Heatmap):
                trace.update(
                    colorbar=dict(
                        tickfont=dict(color=DARK_SUBTLE_INK),
                        title=dict(font=dict(color=DARK_INK)),
                    )
                )

    return fig


_SHARED_FONT_AND_STRUCTURE_CSS = """
    @import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700&family=Lato:wght@400;700;900&display=swap');

    :root {
        --ak-radius-control: 8px;
        --ak-radius-panel: 12px;
        --ak-ease: cubic-bezier(0.16, 1, 0.3, 1);
    }

    html, body, .stApp, [data-testid="stAppViewContainer"] {
        font-family: 'Lato', system-ui, -apple-system, 'Segoe UI', sans-serif !important;
    }

    [data-testid="stMainBlockContainer"], .block-container {
        padding-top: 3.75rem !important;
        padding-bottom: 2.5rem !important;
    }

    [data-testid="stMetricValue"],
    [data-testid="stMetricDelta"],
    [data-testid="stDataFrame"] {
        font-variant-numeric: tabular-nums;
    }

    :where(a, button, select, input, textarea, [tabindex]):focus-visible {
        outline: 2.5px solid #355D67 !important;
        outline-offset: 2px;
    }

    /* AK Bakery Reusable Shell Components — Structure */
    .ak-brand {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        padding: 0.15rem 0 0.75rem 0;
        margin-bottom: 0.55rem;
    }
    .ak-brand-seal {
        width: 26px;
        height: 26px;
        border-radius: 9999px;
        background-color: #9A1D22;
        border: 2px solid rgba(224, 160, 63, 0.75);
        flex-shrink: 0;
    }
    .ak-brand-text {
        min-width: 0;
        display: flex;
        flex-direction: column;
        line-height: 1.15;
    }
    .ak-brand-title {
        font-family: 'Cinzel', Georgia, serif !important;
        font-size: 1rem;
        font-weight: 700;
        letter-spacing: 0.03em;
    }
    .ak-brand-sub {
        font-size: 0.75rem;
        font-weight: 400;
        margin-top: 2px;
    }
    .ak-sidebar-group {
        font-size: 0.7rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        margin: 0.4rem 0 0.2rem 0;
    }
    .ak-nav-marker {
        display: none;
        height: 0;
        margin: 0;
        padding: 0;
    }
    [data-testid="stHeading"] h1,
    .ak-page-title {
        font-family: 'Lato', system-ui, sans-serif !important;
        font-size: 1.65rem !important;
        font-weight: 900 !important;
        line-height: 1.2 !important;
        margin: 0 0 0.15rem 0 !important;
        padding: 0 !important;
    }
    .ak-page-subtitle {
        font-size: 0.9rem;
        line-height: 1.4;
        margin: 0 0 0.65rem 0;
    }
    .ak-context-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem 1rem;
        border-radius: 10px;
        padding: 0.55rem 0.9rem;
        margin-bottom: 0.9rem;
    }
    .ak-context-badge {
        display: inline-flex;
        align-items: center;
        border-radius: 6px;
        padding: 0.22rem 0.65rem;
        font-size: 0.8rem;
        font-weight: 700;
        line-height: 1.3;
        font-variant-numeric: tabular-nums;
    }
    .ak-context-meta {
        font-size: 0.82rem;
        line-height: 1.35;
        font-variant-numeric: tabular-nums;
    }
    .ak-section-header {
        margin-bottom: 0.45rem;
    }
    .ak-section-title {
        font-size: 1rem;
        font-weight: 700;
        line-height: 1.3;
        margin: 0;
    }
    .ak-section-subtitle {
        font-size: 0.83rem;
        line-height: 1.35;
        margin: 0.1rem 0 0 0;
    }
    .ak-expander-lead {
        display: none;
    }
    .ak-insight-item {
        border-radius: 10px;
        padding: 0.75rem 0.9rem;
        height: 100%;
    }
    .ak-insight-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.4rem;
        margin-bottom: 0.3rem;
    }
    .ak-insight-title {
        font-size: 0.9rem;
        font-weight: 700;
        line-height: 1.3;
    }
    .ak-insight-badge {
        display: inline-block;
        border-radius: 9999px;
        padding: 0.1rem 0.5rem;
        font-size: 0.72rem;
        font-weight: 700;
        line-height: 1.3;
    }
    .ak-insight-body {
        font-size: 0.84rem;
        line-height: 1.45;
        margin: 0;
    }
"""


def get_theme_css(dark_mode: bool = False) -> str:
    """Return CSS rules enforcing airy Light (AK Bakery FigCraft) or accessible Dark surfaces."""
    if dark_mode:
        return f"""
        <style>
            {_SHARED_FONT_AND_STRUCTURE_CSS}

            .stApp, [data-testid="stAppViewContainer"], [data-testid="stHeader"] {{
                background-color: #0F172A;
                color: #F8FAFC;
            }}
            [data-testid="stHeader"] *,
            [data-testid="stHeader"] button,
            [data-testid="stHeader"] svg {{
                color: #F8FAFC !important;
            }}
            [data-testid="stHeader"] [data-testid="stToolbarActionButtonIcon"] {{
                filter: invert(1) brightness(1.8) !important;
            }}
            [data-testid="stSidebar"] {{
                background-color: #1E293B;
                border-right: 1px solid #334155;
            }}
            [data-testid="stSidebar"] * {{
                color: #F8FAFC;
            }}
            [data-testid="stSidebar"] [data-testid="stRadio"] label {{
                border-radius: 8px;
                padding: 5px 10px;
                margin-bottom: 2px;
                transition: background-color 150ms var(--ak-ease);
            }}
            [data-testid="stSidebar"] [data-testid="stRadio"] label:hover {{
                background-color: #334155;
            }}
            [data-testid="stSidebar"] [data-testid="stRadio"] label:has(input:checked) {{
                background-color: #334155;
            }}
            [data-testid="stSidebar"] [data-testid="stRadio"] label:has(input:checked) p {{
                color: #FCA5A5 !important;
                font-weight: 700 !important;
            }}
            [data-testid="stElementContainer"]:has(.ak-nav-marker) + [data-testid="stElementContainer"] [data-testid="stRadio"] label > div:first-child,
            .element-container:has(.ak-nav-marker) + .element-container [data-testid="stRadio"] label > div:first-child {{
                display: none;
            }}

            [data-testid="stMetric"] {{
                background-color: #1E293B;
                border: 1px solid #334155;
                border-radius: 12px;
                padding: 13px 15px;
            }}
            [data-testid="stMetricLabel"] p {{
                color: #CBD5E1 !important;
                font-size: 0.84rem !important;
                font-weight: 700 !important;
            }}
            [data-testid="stMetricValue"] {{
                color: #F8FAFC !important;
                font-size: 1.38rem !important;
                font-weight: 700 !important;
            }}
            [data-testid="stMetricDelta"] {{
                background-color: rgba(51, 65, 85, 0.85) !important;
                border: 1px solid #475569 !important;
                color: #E2E8F0 !important;
                font-size: 0.82rem !important;
            }}
            [data-testid="stMetricDelta"] *,
            [data-testid="stMetricDelta"] svg {{
                color: inherit !important;
                fill: currentColor !important;
            }}
            [data-testid="stMetricDelta"]:has([data-testid="stMetricDeltaIcon-Up"]) {{
                background-color: rgba(22, 163, 74, 0.22) !important;
                border-color: rgba(74, 222, 128, 0.4) !important;
                color: #86EFAC !important;
            }}
            [data-testid="stMetricDelta"]:has([data-testid="stMetricDeltaIcon-Down"]) {{
                background-color: rgba(220, 38, 38, 0.22) !important;
                border-color: rgba(248, 113, 113, 0.4) !important;
                color: #FCA5A5 !important;
            }}

            .stMarkdown p, .stMarkdown li, .stMarkdown h1, .stMarkdown h2, .stMarkdown h3, .stMarkdown h4,
            [data-testid="stCaptionContainer"] p, [data-testid="stHeading"] * {{
                color: #F8FAFC;
            }}
            .stMarkdown p, .stMarkdown li, [data-testid="stCaptionContainer"] p {{
                font-size: 0.92rem;
            }}
            [data-testid="stCaptionContainer"] p {{
                color: #CBD5E1;
            }}
            [data-testid="stWidgetLabel"] p,
            [data-testid="stRadio"] label p,
            [data-testid="stCheckbox"] label p,
            [data-testid="stToggle"] label p,
            [data-testid="stSlider"] label p,
            [data-testid="stExpander"] summary,
            [data-testid="stExpander"] summary *,
            [data-testid="stExpander"] summary svg {{
                color: #F8FAFC !important;
            }}
            [data-testid="stSlider"] [data-testid="stTickBarMin"],
            [data-testid="stSlider"] [data-testid="stTickBarMax"],
            [data-testid="stThumbValue"],
            [data-testid="stSlider"] [data-testid="stSliderTickBar"],
            [data-testid="stSlider"] [data-testid="stSliderTickBar"] *,
            [data-testid="stSlider"] [data-testid="stSliderThumbValue"],
            [data-testid="stSlider"] [data-testid="stSliderThumbValue"] * {{
                color: #E2E8F0 !important;
            }}

            [data-baseweb="tab-list"],
            [data-testid="stTabs"] [role="tablist"] {{
                border-bottom: 1px solid #334155 !important;
                gap: 4px;
            }}
            [data-testid="stTabs"] [role="tablist"]::after {{
                background-color: #334155 !important;
            }}
            button[data-baseweb="tab"] {{
                min-height: 42px;
                padding: 0 14px;
                background-color: transparent !important;
            }}
            button[data-baseweb="tab"] p {{
                color: #CBD5E1 !important;
                font-size: 0.92rem !important;
                font-weight: 700 !important;
            }}
            button[data-baseweb="tab"]:hover p {{
                color: #F8FAFC !important;
            }}
            button[data-baseweb="tab"][aria-selected="true"] p {{
                color: #FCA5A5 !important;
            }}
            [data-baseweb="tab-highlight"] {{
                background-color: #F87171 !important;
                height: 2.5px !important;
            }}
            [data-testid="stTab"],
            [data-testid="stTabs"] [role="tab"] {{
                min-height: 42px;
                padding: 0 12px !important;
                background-color: transparent !important;
                color: #CBD5E1 !important;
            }}
            [data-testid="stTab"] *,
            [data-testid="stTabs"] [role="tab"] * {{
                color: #CBD5E1 !important;
                font-size: 0.92rem !important;
                font-weight: 700 !important;
            }}
            [data-testid="stTab"]:hover,
            [data-testid="stTab"][data-hovered],
            [data-testid="stTabs"] [role="tab"]:hover,
            [data-testid="stTab"]:hover *,
            [data-testid="stTab"][data-hovered] *,
            [data-testid="stTabs"] [role="tab"]:hover * {{
                color: #F8FAFC !important;
            }}
            [data-testid="stTab"][data-selected],
            [data-testid="stTab"][aria-selected="true"],
            [data-testid="stTabs"] [role="tab"][aria-selected="true"],
            [data-testid="stTab"][data-selected] *,
            [data-testid="stTab"][aria-selected="true"] *,
            [data-testid="stTabs"] [role="tab"][aria-selected="true"] * {{
                color: #FCA5A5 !important;
            }}
            [data-testid="stTab"] .react-aria-SelectionIndicator {{
                background-color: transparent !important;
                height: 2.5px !important;
            }}
            [data-testid="stTab"][data-selected] .react-aria-SelectionIndicator,
            [data-testid="stTab"][aria-selected="true"] .react-aria-SelectionIndicator {{
                background-color: #F87171 !important;
                height: 2.5px !important;
            }}
            [data-testid="stTabsScrollLeft"] {{
                color: #CBD5E1 !important;
                background-color: transparent !important;
                background-image: linear-gradient(to left, rgba(15, 23, 42, 0), #0F172A 40%) !important;
            }}
            [data-testid="stTabsScrollRight"] {{
                color: #CBD5E1 !important;
                background-color: transparent !important;
                background-image: linear-gradient(to right, rgba(15, 23, 42, 0), #0F172A 40%) !important;
            }}
            [data-testid="stTabsScrollLeft"]:hover,
            [data-testid="stTabsScrollRight"]:hover {{
                color: #F8FAFC !important;
            }}
            [data-testid="stTabsScrollLeft"] svg,
            [data-testid="stTabsScrollRight"] svg {{
                color: inherit !important;
                fill: currentColor !important;
            }}

            [data-testid="stVerticalBlockBorderWrapper"] {{
                border-color: #334155 !important;
                background-color: #1E293B;
                border-radius: 12px !important;
                padding: 14px 16px;
            }}
            [data-testid="stExpander"] {{
                background-color: #1E293B;
                border: 1px solid #334155;
                border-radius: 10px;
            }}
            [data-testid="stBaseButton-secondary"],
            [data-testid="stDownloadButton"] button {{
                background-color: #1E293B !important;
                border: 1px solid #475569 !important;
                border-radius: 8px !important;
                color: #F8FAFC !important;
                min-height: 38px;
                font-weight: 700 !important;
            }}
            [data-testid="stBaseButton-secondary"]:hover,
            [data-testid="stDownloadButton"] button:hover {{
                border-color: #FCA5A5 !important;
                background-color: #334155 !important;
            }}
            [data-testid="stBaseButton-secondary"] p,
            [data-testid="stDownloadButton"] button p {{
                color: #F8FAFC !important;
            }}

            [data-baseweb="select"] > div,
            [data-baseweb="input"] > div {{
                background-color: #1E293B !important;
                border-color: #475569 !important;
                color: #F8FAFC !important;
                border-radius: 8px !important;
            }}
            [data-baseweb="select"] *,
            [data-baseweb="input"] input {{
                color: #F8FAFC !important;
            }}
            [data-baseweb="tag"] {{
                background-color: #334155 !important;
                border: 1px solid #475569 !important;
                color: #F8FAFC !important;
            }}
            [data-baseweb="popover"] > div,
            [data-baseweb="menu"],
            [role="listbox"] {{
                background-color: #1E293B !important;
                border: 1px solid #475569 !important;
                color: #F8FAFC !important;
            }}
            [role="option"] {{
                color: #F8FAFC !important;
            }}
            [role="option"]:hover,
            [role="option"][aria-selected="true"] {{
                background-color: #334155 !important;
            }}

            /* Streamlit 1.65+ React Aria inputs, selects, datepickers, & popovers */
            [data-testid="stSelectbox"] div:has(> input[role="combobox"]),
            [data-testid="stMultiSelect"] div:has(> [data-testid="stMultiSelectTagsContainer"]),
            [data-testid="stDateInputField"],
            [data-testid="stNumberInputContainer"],
            [data-testid="stTextInputRootElement"] {{
                background-color: #1E293B !important;
                border-color: #475569 !important;
                color: #F8FAFC !important;
                border-radius: 8px !important;
            }}
            [data-testid="stSidebar"] [data-testid="stSelectbox"] div:has(> input[role="combobox"]),
            [data-testid="stSidebar"] [data-testid="stMultiSelect"] div:has(> [data-testid="stMultiSelectTagsContainer"]),
            [data-testid="stSidebar"] [data-testid="stDateInputField"],
            [data-testid="stSidebar"] [data-testid="stNumberInputContainer"],
            [data-testid="stSidebar"] [data-testid="stTextInputRootElement"] {{
                background-color: #0F172A !important;
            }}
            [data-testid="stSelectbox"] input,
            [data-testid="stSelectbox"] svg,
            [data-testid="stMultiSelect"] input,
            [data-testid="stMultiSelect"] svg,
            [data-testid="stDateInputField"] *,
            [data-testid="stNumberInputField"],
            [data-testid="stNumberInputStepDown"],
            [data-testid="stNumberInputStepUp"],
            [data-testid="stNumberInputClearButton"],
            [data-testid="stTextInputField"],
            [data-testid="stTextInputClearButton"] {{
                color: #F8FAFC !important;
            }}
            [data-testid="stMultiSelect"] [data-tag] {{
                background-color: #334155 !important;
                border: 1px solid #475569 !important;
                color: #F8FAFC !important;
            }}
            [data-testid="stSelectboxVirtualDropdown"],
            [data-testid="stMultiSelectDropdown"],
            [data-testid="stDateInputCalendar"],
            [data-testid="stDateInputQuickSelectPopover"],
            [data-testid="stMainMenuPopover"],
            [data-testid="stPopoverBody"] {{
                background-color: #1E293B !important;
                border: 1px solid #475569 !important;
                color: #F8FAFC !important;
            }}
            [data-testid="stSelectboxVirtualDropdown"] *,
            [data-testid="stMultiSelectDropdown"] *,
            [data-testid="stDateInputCalendar"] *,
            [data-testid="stDateInputQuickSelectPopover"] *,
            [data-testid="stMainMenuPopover"] *,
            [data-testid="stPopoverBody"] * {{
                color: #F8FAFC !important;
            }}
            [data-testid="stSelectboxVirtualDropdown"] [role="option"]:hover,
            [data-testid="stSelectboxVirtualDropdown"] [role="option"][data-hovered],
            [data-testid="stSelectboxVirtualDropdown"] [role="option"][data-focused],
            [data-testid="stMultiSelectDropdown"] [role="option"]:hover,
            [data-testid="stMultiSelectDropdown"] [role="option"][data-hovered],
            [data-testid="stMultiSelectDropdown"] [role="option"][data-focused] {{
                background-color: #334155 !important;
            }}

            [data-testid="stFileUploaderDropzone"] {{
                background-color: #1E293B !important;
                border-color: #475569 !important;
            }}
            [data-testid="stFileUploaderDropzone"] * {{
                color: #F8FAFC !important;
            }}
            [data-testid="stAlert"],
            [data-testid="stAlertContainer"] {{
                background-color: #1E293B !important;
                border: 1px solid #475569 !important;
                border-radius: 10px !important;
                color: #F8FAFC !important;
            }}
            [data-testid="stAlert"] p,
            [data-testid="stAlert"] li,
            [data-testid="stAlertContainer"] * {{
                color: #F8FAFC !important;
            }}
            [data-testid="stTooltipContent"] {{
                background-color: #1E293B !important;
                color: #F8FAFC !important;
                border: 1px solid #475569 !important;
            }}
            [data-testid="stTooltipContent"] * {{
                color: #F8FAFC !important;
            }}
            [data-testid="stTooltipIcon"] svg {{
                color: #CBD5E1 !important;
            }}
            code {{
                background-color: #334155 !important;
                color: #93C5FD !important;
                border-radius: 4px;
                padding: 0.1rem 0.35rem;
            }}

            /* AK Bakery HTML Components — Dark Mode */
            .ak-brand {{
                border-bottom: 1px solid #334155;
            }}
            .ak-brand-title {{
                color: #F8FAFC;
            }}
            .ak-brand-sub {{
                color: #CBD5E1;
            }}
            .ak-sidebar-group {{
                color: #94A3B8;
            }}
            .ak-page-title {{
                color: #F8FAFC;
            }}
            .ak-page-subtitle {{
                color: #CBD5E1;
            }}
            .ak-context-bar {{
                background-color: #1E293B;
                border: 1px solid #334155;
                color: #F8FAFC;
            }}
            .ak-context-badge {{
                background-color: #9A1D22;
                color: #FFFFFF;
            }}
            .ak-context-meta {{
                color: #CBD5E1;
            }}
            .ak-section-title {{
                color: #F8FAFC;
            }}
            .ak-section-subtitle {{
                color: #CBD5E1;
            }}
            .ak-insight-item {{
                background-color: #0F172A;
                border: 1px solid #334155;
            }}
            .ak-insight-title {{
                color: #F8FAFC;
            }}
            .ak-insight-badge {{
                background-color: rgba(224, 160, 63, 0.22);
                color: #FDE68A;
                border: 1px solid rgba(224, 160, 63, 0.5);
            }}
            .ak-insight-body {{
                color: #E2E8F0;
            }}
            .ak-insight-body strong {{
                color: #FFFFFF;
            }}
        </style>
        """

    return f"""
    <style>
        {_SHARED_FONT_AND_STRUCTURE_CSS}

        .stApp, [data-testid="stAppViewContainer"], [data-testid="stHeader"] {{
            background-color: #FAF9F5;
            color: #1F1F1F;
        }}
        [data-testid="stHeader"] * {{
            color: #1F1F1F;
        }}
        [data-testid="stSidebar"] {{
            background-color: #FFFFFF;
            border-right: 1px solid #EAE7E1;
        }}
        [data-testid="stSidebar"] * {{
            color: #1F1F1F;
        }}
        [data-testid="stSidebar"] [data-testid="stRadio"] label {{
            border-radius: 8px;
            padding: 5px 10px;
            margin-bottom: 2px;
            transition: background-color 150ms var(--ak-ease);
        }}
        [data-testid="stSidebar"] [data-testid="stRadio"] label:hover {{
            background-color: #F4F2EC;
        }}
        [data-testid="stSidebar"] [data-testid="stRadio"] label:has(input:checked) {{
            background-color: #EFEFEF;
        }}
        [data-testid="stSidebar"] [data-testid="stRadio"] label:has(input:checked) p {{
            color: #9A1D22 !important;
            font-weight: 700 !important;
        }}
        [data-testid="stElementContainer"]:has(.ak-nav-marker) + [data-testid="stElementContainer"] [data-testid="stRadio"] label > div:first-child,
        .element-container:has(.ak-nav-marker) + .element-container [data-testid="stRadio"] label > div:first-child {{
            display: none;
        }}

        [data-testid="stMetric"] {{
            background-color: #FFFFFF;
            border: 1px solid #EAE7E1;
            border-radius: 12px;
            padding: 13px 15px;
            transition: border-color 150ms var(--ak-ease);
        }}
        [data-testid="stMetric"]:hover {{
            border-color: rgba(154, 29, 34, 0.3);
        }}
        [data-testid="stMetricLabel"] p {{
            color: #525252 !important;
            font-size: 0.84rem !important;
            font-weight: 700 !important;
        }}
        [data-testid="stMetricValue"] {{
            color: #1F1F1F !important;
            font-size: 1.38rem !important;
            font-weight: 700 !important;
        }}
        [data-testid="stMetricDelta"] {{
            font-size: 0.82rem !important;
        }}

        .stMarkdown p, .stMarkdown li, .stMarkdown h1, .stMarkdown h2, .stMarkdown h3, .stMarkdown h4,
        [data-testid="stCaptionContainer"] p, [data-testid="stHeading"] * {{
            color: #1F1F1F;
        }}
        .stMarkdown p, .stMarkdown li, [data-testid="stCaptionContainer"] p {{
            font-size: 0.92rem;
        }}
        [data-testid="stCaptionContainer"] p {{
            color: #525252;
        }}
        [data-testid="stWidgetLabel"] p,
        [data-testid="stRadio"] label p,
        [data-testid="stCheckbox"] label p,
        [data-testid="stToggle"] label p,
        [data-testid="stSlider"] label p,
        [data-testid="stExpander"] summary p {{
            color: #1F1F1F !important;
        }}

        [data-baseweb="tab-list"],
        [data-testid="stTabs"] [role="tablist"] {{
            border-bottom: 1px solid #EAE7E1;
            gap: 4px;
        }}
        button[data-baseweb="tab"] {{
            min-height: 42px;
            padding: 0 14px;
            background-color: transparent !important;
            transition: color 150ms var(--ak-ease);
        }}
        button[data-baseweb="tab"] p {{
            color: #6B6B6B !important;
            font-size: 0.92rem !important;
            font-weight: 700 !important;
        }}
        button[data-baseweb="tab"]:hover p {{
            color: #1F1F1F !important;
        }}
        button[data-baseweb="tab"][aria-selected="true"] p {{
            color: #9A1D22 !important;
        }}
        [data-baseweb="tab-highlight"] {{
            background-color: #9A1D22 !important;
            height: 2.5px !important;
        }}
        [data-testid="stTab"],
        [data-testid="stTabs"] [role="tab"] {{
            min-height: 42px;
            padding: 0 12px !important;
            background-color: transparent !important;
            color: #6B6B6B !important;
            transition: color 150ms var(--ak-ease);
        }}
        [data-testid="stTab"] *,
        [data-testid="stTabs"] [role="tab"] * {{
            color: #6B6B6B !important;
            font-size: 0.92rem !important;
            font-weight: 700 !important;
        }}
        [data-testid="stTab"]:hover *,
        [data-testid="stTab"][data-hovered] *,
        [data-testid="stTabs"] [role="tab"]:hover * {{
            color: #1F1F1F !important;
        }}
        [data-testid="stTab"][data-selected] *,
        [data-testid="stTab"][aria-selected="true"] *,
        [data-testid="stTabs"] [role="tab"][aria-selected="true"] * {{
            color: #9A1D22 !important;
        }}
        [data-testid="stTab"][data-selected] .react-aria-SelectionIndicator,
        [data-testid="stTab"][aria-selected="true"] .react-aria-SelectionIndicator {{
            background-color: #9A1D22 !important;
            height: 2.5px !important;
        }}

        [data-testid="stVerticalBlockBorderWrapper"] {{
            background-color: #FFFFFF;
            border-color: #EAE7E1 !important;
            border-radius: 12px !important;
            padding: 14px 16px;
        }}
        [data-testid="stExpander"] {{
            background-color: #FFFFFF;
            border: 1px solid #EAE7E1;
            border-radius: 10px;
        }}

        [data-testid="stBaseButton-secondary"],
        [data-testid="stDownloadButton"] button {{
            background-color: #FFFFFF !important;
            border: 1px solid #E0DCD3 !important;
            border-radius: 8px !important;
            color: #1F1F1F !important;
            min-height: 38px;
            font-weight: 700 !important;
            transition: border-color 150ms var(--ak-ease), background-color 150ms var(--ak-ease);
        }}
        [data-testid="stBaseButton-secondary"]:hover,
        [data-testid="stDownloadButton"] button:hover {{
            border-color: #9A1D22 !important;
            background-color: #FAF9F5 !important;
        }}
        [data-testid="stBaseButton-secondary"]:hover p,
        [data-testid="stDownloadButton"] button:hover p {{
            color: #9A1D22 !important;
        }}
        [data-testid="stBaseButton-secondary"] p,
        [data-testid="stDownloadButton"] button p {{
            color: #1F1F1F !important;
        }}

        [data-baseweb="select"] > div,
        [data-baseweb="input"] > div {{
            background-color: #FFFFFF !important;
            border-color: #E0DCD3 !important;
            color: #1F1F1F !important;
            border-radius: 8px !important;
        }}
        [data-baseweb="select"] *,
        [data-baseweb="input"] input {{
            color: #1F1F1F !important;
        }}
        [data-baseweb="tag"] {{
            background-color: #EFEFEF !important;
            border: 1px solid #E0DCD3 !important;
            color: #1F1F1F !important;
        }}
        [data-testid="stAlert"] {{
            border-radius: 10px !important;
        }}
        [data-testid="stTooltipIcon"] svg {{
            color: #525252 !important;
        }}
        code {{
            background-color: #EFEFEF !important;
            color: #9A1D22 !important;
            border-radius: 4px;
            padding: 0.1rem 0.35rem;
        }}

        /* AK Bakery HTML Components — Light Mode (FigCraft Minimalist) */
        .ak-brand {{
            border-bottom: 1px solid #EAE7E1;
        }}
        .ak-brand-title {{
            color: #1F1F1F;
        }}
        .ak-brand-sub {{
            color: #525252;
        }}
        .ak-sidebar-group {{
            color: #6B6B6B;
        }}
        .ak-page-title {{
            color: #1F1F1F;
        }}
        .ak-page-subtitle {{
            color: #525252;
        }}
        .ak-context-bar {{
            background-color: #FFFFFF;
            border: 1px solid #EAE7E1;
            color: #1F1F1F;
        }}
        .ak-context-badge {{
            background-color: #9A1D22;
            color: #FFFFFF;
        }}
        .ak-context-meta {{
            color: #525252;
        }}
        .ak-section-title {{
            color: #1F1F1F;
        }}
        .ak-section-subtitle {{
            color: #525252;
        }}
        .ak-insight-item {{
            background-color: #FAF9F5;
            border: 1px solid #EAE7E1;
        }}
        .ak-insight-title {{
            color: #1F1F1F;
        }}
        .ak-insight-badge {{
            background-color: #FFF4B3;
            color: #1F1F1F;
            border: 1px solid rgba(224, 160, 63, 0.55);
        }}
        .ak-insight-body {{
            color: #3F3F46;
        }}
        .ak-insight-body strong {{
            color: #1F1F1F;
        }}
    </style>
    """


def get_light_theme_css() -> str:
    """Return CSS rules enforcing crisp light-mode surfaces and legible typography."""
    return get_theme_css(dark_mode=False)
