from __future__ import annotations

import math

import plotly.graph_objects as go

from services.transmart_metrics import QUADRANT_LABELS

LIGHT_INK = "#0F172A"
LIGHT_SUBTLE_INK = "#334155"
LIGHT_BORDER = "#CBD5E1"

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


def apply_standard_layout(fig: go.Figure, title: str, height: int = 420) -> go.Figure:
    """Apply consistent light-mode typography, high-contrast ink, margins, and subtle gridlines."""
    fig.update_layout(
        template="plotly_white",
        paper_bgcolor="#FFFFFF",
        plot_bgcolor="#FFFFFF",
        title=dict(
            text=title,
            font=dict(family="Inter, Segoe UI, Arial, sans-serif", size=16, color=LIGHT_INK),
            x=0.0,
            xanchor="left",
        ),
        font=dict(family="Inter, Segoe UI, Arial, sans-serif", color=LIGHT_INK, size=13),
        legend=dict(font=dict(size=12, color=LIGHT_INK)),
        height=height,
        margin=dict(l=24, r=24, t=60, b=40),
        hoverlabel=dict(
            bgcolor="#FFFFFF",
            bordercolor=LIGHT_BORDER,
            font=dict(family="Inter, Segoe UI, Arial, sans-serif", size=13, color=LIGHT_INK),
        ),
    )
    fig.update_xaxes(
        gridcolor=PALETTE["grid"],
        linecolor=LIGHT_BORDER,
        zerolinecolor=LIGHT_BORDER,
        title_font=dict(size=13, color=LIGHT_INK),
        tickfont=dict(size=12, color=PALETTE["text_dark"]),
    )
    fig.update_yaxes(
        gridcolor=PALETTE["grid"],
        linecolor=LIGHT_BORDER,
        zerolinecolor=LIGHT_BORDER,
        title_font=dict(size=13, color=LIGHT_INK),
        tickfont=dict(size=12, color=PALETTE["text_dark"]),
    )
    for ann in fig.layout.annotations:
        if ann.font is None or not ann.font.color:
            ann.update(font_color=LIGHT_INK)
        if ann.font is None or not ann.font.size:
            ann.update(font_size=14)
    return fig


def get_light_theme_css() -> str:
    """Return CSS rules enforcing crisp light-mode surfaces and legible typography."""
    return """
    <style>
        .stApp, [data-testid="stAppViewContainer"] {
            background-color: #FFFFFF;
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
        .stMarkdown p, .stMarkdown li, [data-testid="stCaptionContainer"] p {
            color: #1E293B;
            font-size: 0.96rem;
        }
        button[data-baseweb="tab"] p {
            font-size: 0.98rem !important;
            font-weight: 600 !important;
        }
    </style>
    """
