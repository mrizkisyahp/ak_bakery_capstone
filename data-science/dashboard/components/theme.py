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


def get_theme_css(dark_mode: bool = False) -> str:
    """Return CSS rules enforcing crisp Light or Dark surfaces and high-contrast typography."""
    if dark_mode:
        return """
        <style>
            .stApp, [data-testid="stAppViewContainer"], [data-testid="stHeader"] {
                background-color: #0F172A;
                color: #F8FAFC;
            }
            [data-testid="stHeader"] * {
                color: #F8FAFC;
            }
            [data-testid="stSidebar"] {
                background-color: #1E293B;
                border-right: 1px solid #334155;
            }
            [data-testid="stSidebar"] * {
                color: #F8FAFC;
            }
            [data-testid="stMetric"] {
                background-color: #1E293B;
                border: 1px solid #334155;
                border-radius: 10px;
                padding: 12px 14px;
            }
            [data-testid="stMetricLabel"] p {
                color: #CBD5E1 !important;
                font-size: 0.92rem !important;
                font-weight: 600 !important;
            }
            [data-testid="stMetricValue"] {
                color: #F8FAFC !important;
                font-size: 1.45rem !important;
                font-weight: 700 !important;
            }
            [data-testid="stMetricDelta"] {
                color: #CBD5E1 !important;
            }
            .stMarkdown p, .stMarkdown li, .stMarkdown h1, .stMarkdown h2, .stMarkdown h3, .stMarkdown h4,
            [data-testid="stCaptionContainer"] p, [data-testid="stHeading"] * {
                color: #F8FAFC;
            }
            .stMarkdown p, .stMarkdown li, [data-testid="stCaptionContainer"] p {
                font-size: 0.96rem;
            }
            [data-testid="stCaptionContainer"] p {
                color: #CBD5E1;
            }
            [data-testid="stWidgetLabel"] p,
            [data-testid="stRadio"] label p,
            [data-testid="stCheckbox"] label p,
            [data-testid="stToggle"] label p,
            [data-testid="stExpander"] summary p {
                color: #F8FAFC !important;
            }
            button[data-baseweb="tab"] p {
                color: #CBD5E1 !important;
                font-size: 0.98rem !important;
                font-weight: 600 !important;
            }
            button[data-baseweb="tab"][aria-selected="true"] p {
                color: #60A5FA !important;
            }
            [data-testid="stVerticalBlockBorderWrapper"] {
                border-color: #334155 !important;
                background-color: #1E293B;
            }
            [data-testid="stExpander"] {
                background-color: #1E293B;
                border: 1px solid #334155;
                border-radius: 8px;
            }
            [data-testid="stBaseButton-secondary"],
            [data-testid="stDownloadButton"] button {
                background-color: #1E293B !important;
                border: 1px solid #475569 !important;
                color: #F8FAFC !important;
            }
            [data-testid="stBaseButton-secondary"] p,
            [data-testid="stDownloadButton"] button p {
                color: #F8FAFC !important;
            }
            [data-baseweb="select"] > div,
            [data-baseweb="input"] > div {
                background-color: #1E293B !important;
                border-color: #475569 !important;
                color: #F8FAFC !important;
            }
            [data-baseweb="select"] *,
            [data-baseweb="input"] input {
                color: #F8FAFC !important;
            }
            [data-testid="stFileUploaderDropzone"] {
                background-color: #1E293B !important;
                border-color: #475569 !important;
            }
            [data-testid="stAlert"] {
                background-color: #1E293B !important;
                border: 1px solid #334155 !important;
                color: #F8FAFC !important;
            }
            [data-testid="stAlert"] p {
                color: #F8FAFC !important;
            }
            code {
                background-color: #334155 !important;
                color: #93C5FD !important;
            }
        </style>
        """

    return """
    <style>
        .stApp, [data-testid="stAppViewContainer"], [data-testid="stHeader"] {
            background-color: #FFFFFF;
            color: #0F172A;
        }
        [data-testid="stHeader"] * {
            color: #0F172A;
        }
        [data-testid="stSidebar"] {
            background-color: #F8FAFC;
            border-right: 1px solid #E2E8F0;
        }
        [data-testid="stSidebar"] * {
            color: #0F172A;
        }
        [data-testid="stMetric"] {
            background-color: #F8FAFC;
            border: 1px solid #E2E8F0;
            border-radius: 10px;
            padding: 12px 14px;
        }
        [data-testid="stMetricLabel"] p {
            color: #334155 !important;
            font-size: 0.92rem !important;
            font-weight: 600 !important;
        }
        [data-testid="stMetricValue"] {
            color: #0F172A !important;
            font-size: 1.45rem !important;
            font-weight: 700 !important;
        }
        .stMarkdown p, .stMarkdown li, .stMarkdown h1, .stMarkdown h2, .stMarkdown h3, .stMarkdown h4,
        [data-testid="stCaptionContainer"] p, [data-testid="stHeading"] * {
            color: #0F172A;
        }
        .stMarkdown p, .stMarkdown li, [data-testid="stCaptionContainer"] p {
            font-size: 0.96rem;
        }
        [data-testid="stWidgetLabel"] p,
        [data-testid="stRadio"] label p,
        [data-testid="stCheckbox"] label p,
        [data-testid="stToggle"] label p,
        [data-testid="stExpander"] summary p {
            color: #0F172A !important;
        }
        button[data-baseweb="tab"] p {
            color: #334155 !important;
            font-size: 0.98rem !important;
            font-weight: 600 !important;
        }
        button[data-baseweb="tab"][aria-selected="true"] p {
            color: #1D4ED8 !important;
        }
        [data-testid="stBaseButton-secondary"],
        [data-testid="stDownloadButton"] button {
            background-color: #FFFFFF !important;
            border: 1px solid #CBD5E1 !important;
            color: #0F172A !important;
        }
        [data-testid="stBaseButton-secondary"] p,
        [data-testid="stDownloadButton"] button p {
            color: #0F172A !important;
        }
        [data-baseweb="select"] > div,
        [data-baseweb="input"] > div {
            background-color: #FFFFFF !important;
            border-color: #CBD5E1 !important;
            color: #0F172A !important;
        }
        [data-baseweb="select"] *,
        [data-baseweb="input"] input {
            color: #0F172A !important;
        }
    </style>
    """


def get_light_theme_css() -> str:
    """Return CSS rules enforcing crisp light-mode surfaces and legible typography."""
    return get_theme_css(dark_mode=False)
