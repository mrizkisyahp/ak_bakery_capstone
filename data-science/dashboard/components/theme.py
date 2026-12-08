from __future__ import annotations

import math

import plotly.graph_objects as go

from services.transmart_metrics import QUADRANT_LABELS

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
    """Apply consistent typography, margins, white template, and subtle gridlines."""
    fig.update_layout(
        template="plotly_white",
        title=dict(text=title, font=dict(size=15, color=PALETTE["text_dark"]), x=0.0, xanchor="left"),
        font=dict(color=PALETTE["text_dark"], size=12),
        height=height,
        margin=dict(l=20, r=20, t=56, b=36),
        hoverlabel=dict(bgcolor="white", font_size=12, font_color=PALETTE["text_dark"]),
    )
    fig.update_xaxes(gridcolor=PALETTE["grid"], zerolinecolor=PALETTE["grid"])
    fig.update_yaxes(gridcolor=PALETTE["grid"], zerolinecolor=PALETTE["grid"])
    return fig
