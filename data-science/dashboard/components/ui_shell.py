from __future__ import annotations

import html
import re

import streamlit as st

_BOLD_PATTERN = re.compile(r"\*\*(.+?)\*\*")
_CODE_PATTERN = re.compile(r"`([^`]+?)`")


def _format_inline_markdown_html(text: str) -> str:
    """Escape HTML and convert lightweight inline markdown (**bold**, `code`) safely."""
    escaped = html.escape(str(text))
    escaped = _BOLD_PATTERN.sub(r"<strong>\1</strong>", escaped)
    escaped = _CODE_PATTERN.sub(r"<code>\1</code>", escaped)
    return escaped


def render_sidebar_brand(
    brand_title: str = "AK BAKERY",
    subtitle: str = "Analitik Bisnis",
) -> None:
    """Render the FigCraft-style brand header at the top of the sidebar."""
    safe_title = html.escape(brand_title)
    safe_sub = html.escape(subtitle)
    st.sidebar.markdown(
        f"""
        <div class="ak-brand">
            <span class="ak-brand-seal" aria-hidden="true"></span>
            <div class="ak-brand-text">
                <span class="ak-brand-title">{safe_title}</span>
                <span class="ak-brand-sub">{safe_sub}</span>
            </div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_sidebar_group_label(label: str) -> None:
    """Render a compact uppercase muted sidebar group label."""
    safe_label = html.escape(label)
    st.sidebar.markdown(
        f'<div class="ak-sidebar-group">{safe_label}</div>',
        unsafe_allow_html=True,
    )


def render_sidebar_nav_marker() -> None:
    """Emit a hidden marker so CSS styles the following nav radio as clean sidebar links."""
    st.sidebar.markdown('<div class="ak-nav-marker"></div>', unsafe_allow_html=True)


def render_page_header(
    title: str,
    subtitle: str,
    active_period: str,
    meta_summary: str,
) -> None:
    """Render a FigCraft-minimalist page header with a single calm context bar."""
    st.title(title)
    st.markdown(
        f'<p class="ak-page-subtitle">{html.escape(subtitle)}</p>',
        unsafe_allow_html=True,
    )
    st.markdown(
        f"""
        <div class="ak-context-bar">
            <span class="ak-context-badge">{html.escape(active_period)}</span>
            <span class="ak-context-meta">{html.escape(meta_summary)}</span>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_section_header(title: str, subtitle: str | None = None) -> None:
    """Render a clean card header for non-chart panels (tables or simulators)."""
    safe_title = html.escape(title)
    sub_html = (
        f'<p class="ak-section-subtitle">{html.escape(subtitle)}</p>'
        if subtitle
        else ""
    )
    st.markdown(
        f"""
        <div class="ak-section-header">
            <div class="ak-section-title">{safe_title}</div>
            {sub_html}
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_insight_cards(
    items: list[dict[str, str]],
    section_title: str = "Sorotan Aksi Cepat",
    columns: int | None = None,
) -> None:
    """Render insight items inside a collapsed expander so the main screen stays visual-first."""
    with st.expander(f":material/bolt: {section_title}", expanded=False):
        st.markdown(
            f'<div class="ak-expander-lead">{html.escape(section_title)}</div>',
            unsafe_allow_html=True,
        )
        if not items:
            return

        col_count = columns if columns is not None else (2 if len(items) == 4 else 3)
        col_count = max(1, min(col_count, 3))

        for start_idx in range(0, len(items), col_count):
            row_items = items[start_idx : start_idx + col_count]
            cols = st.columns(col_count)
            for col_idx, item in enumerate(row_items):
                safe_title = html.escape(str(item.get("title", "")))
                badge_val = str(item.get("badge", "")).strip()
                badge_html = (
                    f'<span class="ak-insight-badge">{html.escape(badge_val)}</span>'
                    if badge_val
                    else ""
                )
                body_html = _format_inline_markdown_html(item.get("detail", ""))
                with cols[col_idx]:
                    st.markdown(
                        f"""
                        <div class="ak-insight-item">
                            <div class="ak-insight-head">
                                <span class="ak-insight-title">{safe_title}</span>
                                {badge_html}
                            </div>
                            <p class="ak-insight-body">{body_html}</p>
                        </div>
                        """,
                        unsafe_allow_html=True,
                    )
