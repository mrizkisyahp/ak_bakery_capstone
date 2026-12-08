"""Scanner PDF Invoice Transmart (Stage 1 — Bronze / Extracted Layer).

Skrip ini mengekstrak seluruh file PDF invoice digital Transmart di folder
`datasets/ingestion/pdf/` menjadi 1 file CSV terstruktur di
`datasets/ingestion/extracted/raw_transmart_invoices.csv`.

Mendukung 2 template PDF resmi Transmart tanpa memerlukan OCR:
1. `proforma_invoice` (PFI)   — 8 kolom tabel, cabang pada 'Kode Penerima',
                                tanggal invoice pada 'Tanggal PFI'.
2. `draft_invoice` (DRAFT)    — 10 kolom tabel, cabang pada 'Toko Transmart',
                                tanggal invoice pada 'Tanggal Invoice Supplier',
                                nomor & tanggal order di kolom kanan.

Cara menjalankan:
- Mode inkremental (default, hanya scan PDF baru yang belum ada di manifest):
    python data-science/pipelines/extract_transmart_pdf.py
- Mode rebuild penuh (scan ulang seluruh PDF dari awal):
    python data-science/pipelines/extract_transmart_pdf.py --rebuild
"""

from __future__ import annotations

import argparse
from datetime import datetime
import hashlib
from pathlib import Path
import re
import time

import fitz  # PyMuPDF
import pandas as pd


# =============================================================================
# 1. KONFIGURASI PATH & BATAS KOORDINAT TEMPLATE PDF
# =============================================================================

DATA_SCIENCE_DIR = Path(__file__).resolve().parent.parent

DEFAULT_PDF_DIR = DATA_SCIENCE_DIR / "datasets/ingestion/pdf"
DEFAULT_OUTPUT_CSV = DATA_SCIENCE_DIR / "datasets/ingestion/extracted/raw_transmart_invoices.csv"
DEFAULT_MANIFEST_CSV = DATA_SCIENCE_DIR / "datasets/ingestion/pdf/ingestion_manifest.csv"
DEFAULT_FAILED_LOG_CSV = DATA_SCIENCE_DIR / "datasets/ingestion/review/failed_pdfs/failed_pdfs_log.csv"

# Toleransi validasi matematika (Rp 1.00 untuk pembulatan angka desimal pada subtotal)
MATH_TOLERANCE_IDR = 1.0
LINE_SUBTOTAL_TOLERANCE_IDR = 0.05

# Batas koordinat X kolom tabel item untuk masing-masing template (halaman 720 x 842 pt)
TABLE_COLUMNS = {
    "proforma_invoice": {
        "row_no": (15, 45),
        "product_name": (205, 420),
        "qty": (420, 465),
        "unit_price": (465, 540),
        "matched_price": (540, 625),
    },
    "draft_invoice": {
        "row_no": (15, 45),
        "product_name": (200, 358),
        "qty": (358, 405),
        "unit_price": (405, 476),
        "line_subtotal": (476, 555),
    },
}

# Urutan kolom baku sesuai kontrak pipelines/README.md
OUTPUT_COLUMNS = [
    "order_number",
    "supplier_invoice_number",
    "transaction_date",
    "invoice_date",
    "raw_product_name",
    "qty",
    "price",
    "branch_code",
    "line_total",
    "is_metadata_missing",
    "document_name",
    "document_template",
]

MANIFEST_COLUMNS = [
    "file_name",
    "sha256",
    "template",
    "status",
    "row_count",
    "order_number",
    "processed_at",
    "error_message",
]

FAILED_LOG_COLUMNS = [
    "file_name",
    "sha256",
    "template",
    "error_message",
    "checked_at",
]


# =============================================================================
# 2. FUNGSI BANTU DASAR (HASH, KOORDINAT TEKS, TANGGAL, & ANGKA)
# =============================================================================


def compute_sha256(pdf_path: Path) -> str:
    """Hitung hash SHA-256 isi file PDF untuk deteksi duplikat biner."""
    hasher = hashlib.sha256()
    with pdf_path.open("rb") as file_obj:
        for chunk in iter(lambda: file_obj.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def text_in_box(words: list[tuple], x0: float, y0: float, x1: float, y1: float) -> str:
    """Ambil teks di dalam kotak (x0, y0, x1, y1) berdasarkan titik tengah vertikal kata."""
    selected = [
        word
        for word in words
        if word[0] >= x0
        and word[2] <= x1
        and y0 <= ((word[1] + word[3]) / 2.0) <= y1
    ]
    # Urutkan baris atas-ke-bawah, lalu kiri-ke-kanan agar teks 2 baris tersambung rapi
    selected.sort(key=lambda word: (round(word[1], 1), word[0]))
    return " ".join(word[4] for word in selected).strip()


def find_label_y(
    words: list[tuple],
    phrase: str,
    x_min: float = 0,
    x_max: float = 200,
) -> tuple[float, float] | None:
    """Cari posisi vertikal (y_top, y_bottom) baris label tertentu di rentang X yang ditentukan."""
    lines_by_y: dict[float, list[tuple]] = {}
    for word in words:
        if x_min <= word[0] <= x_max:
            y_bucket = round(word[1] / 3.0) * 3.0
            lines_by_y.setdefault(y_bucket, []).append(word)

    for _, line_words in sorted(lines_by_y.items()):
        line_words.sort(key=lambda word: word[0])
        line_text = " ".join(word[4] for word in line_words)
        if phrase in line_text:
            y_top = min(word[1] for word in line_words)
            y_bottom = max(word[3] for word in line_words)
            return y_top, y_bottom
    return None


def value_right_of_label(
    words: list[tuple],
    label: str,
    label_x: tuple[float, float],
    value_x: tuple[float, float],
    y_pad: float = 4.0,
) -> str:
    """Ambil teks nilai yang berada sejajar di sebelah kanan sebuah label header."""
    pos = find_label_y(words, label, x_min=label_x[0], x_max=label_x[1])
    if pos is None:
        return ""
    return text_in_box(words, value_x[0], pos[0] - y_pad, value_x[1], pos[1] + y_pad)


def parse_english_date(raw_text: str) -> str | None:
    """Parse tanggal format Transmart (mis. 'Mon, Jan 19,2026, 17:00') ke ISO YYYY-MM-DD."""
    match = re.search(r"([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})", raw_text)
    if not match:
        return None
    date_str = f"{match.group(1)} {match.group(2)}, {match.group(3)}"
    try:
        return datetime.strptime(date_str, "%b %d, %Y").strftime("%Y-%m-%d")
    except ValueError:
        return None


def parse_decimal_number(raw_text: str) -> float:
    """Ubah string angka berformat koma ribuan + titik desimal (mis. '46,945.95') ke float."""
    cleaned = raw_text.replace(",", "").strip()
    if not re.fullmatch(r"\d+(?:\.\d+)?", cleaned):
        raise ValueError(f"Format angka tidak dikenali: '{raw_text}'")
    return float(cleaned)


# =============================================================================
# 3. DETEKSI TEMPLATE & EKSTRAKSI HEADER
# =============================================================================


def detect_template(first_page_text: str) -> str:
    """Identifikasi jenis template invoice berdasarkan teks halaman pertama."""
    if "Proforma Invoice" in first_page_text:
        return "proforma_invoice"
    if "Tanggal Invoice Supplier" in first_page_text or "Toko Transmart" in first_page_text:
        return "draft_invoice"
    return "unknown"


def extract_header_pfi(page: fitz.Page) -> dict[str, str | None]:
    """Ekstrak 5 metadata header utama dari Template 1 (Proforma Invoice)."""
    words = page.get_text("words")
    cdt = value_right_of_label(words, "CDT", (300, 460), (440, 720))
    if not cdt:
        cdt = value_right_of_label(words, "CDT", (0, 200), (125, 360))

    raw_order = value_right_of_label(words, "Nomor Order", (0, 130), (125, 360))
    raw_branch = value_right_of_label(words, "Kode Penerima", (0, 130), (125, 360))
    raw_tx_date = value_right_of_label(words, "Tanggal Order", (0, 130), (125, 360))
    raw_inv_date = value_right_of_label(words, "Tanggal PFI", (0, 130), (125, 360))

    return {
        "order_number": raw_order.replace(" ", "").strip(),
        "supplier_invoice_number": cdt.replace(" ", "").strip(),
        "transaction_date": parse_english_date(raw_tx_date),
        "invoice_date": parse_english_date(raw_inv_date),
        "branch_code": re.sub(r"\s+", " ", raw_branch).strip(),
    }


def extract_header_draft(page: fitz.Page) -> dict[str, str | None]:
    """Ekstrak 5 metadata header utama dari Template 2 (Invoice DRAFT)."""
    words = page.get_text("words")

    # Template DRAFT membagi header ke kolom kiri (CDT, cabang, tgl invoice) & kanan (order)
    cdt = value_right_of_label(words, "CDT", (0, 165), (160, 370))
    raw_branch = value_right_of_label(words, "Toko Transmart", (0, 165), (160, 370))
    raw_inv_date = value_right_of_label(words, "Tanggal Invoice Supplier", (0, 175), (160, 370))
    raw_order = value_right_of_label(words, "Nomor Order", (350, 495), (480, 720))
    raw_tx_date = value_right_of_label(words, "Tanggal Order", (350, 495), (480, 720))

    return {
        "order_number": raw_order.replace(" ", "").strip(),
        "supplier_invoice_number": cdt.replace(" ", "").strip(),
        "transaction_date": parse_english_date(raw_tx_date),
        "invoice_date": parse_english_date(raw_inv_date),
        "branch_code": re.sub(r"\s+", " ", raw_branch).strip(),
    }


# =============================================================================
# 4. EKSTRAKSI TABEL ITEM & GRAND TOTAL
# =============================================================================


def find_horizontal_rules(page: fitz.Page, min_y: float, max_y: float) -> list[float]:
    """Temukan koordinat Y garis pembatas horizontal antar baris item dari vektor PDF."""
    raw_ys = []
    for drawing in page.get_drawings():
        rect = drawing["rect"]
        is_thin_horizontal = (rect.y1 - rect.y0) <= 2.5 and (rect.x1 - rect.x0) > 200
        if is_thin_horizontal and min_y < rect.y0 <= max_y:
            raw_ys.append(round(rect.y0, 1))

    # Gabungkan garis yang terlalu berdekatan (< 3 pt) agar tidak membentuk baris kosong
    clean_ys: list[float] = []
    for y_pos in sorted(set(raw_ys)):
        if not clean_ys or (y_pos - clean_ys[-1]) > 3.0:
            clean_ys.append(y_pos)
    return clean_ys


def extract_items_from_page(page: fitz.Page, template: str) -> list[dict]:
    """Ekstrak seluruh baris item pada 1 halaman PDF berdasarkan garis pemisah baris."""
    words = page.get_text("words")

    # Baris kedua header tabel selalu memuat 'Nama Sub Code'.
    # Halaman terakhir tanpa tabel (hanya header + TOTAL HARGA) dikembalikan kosong secara aman.
    header_pos = find_label_y(words, "Nama Sub", x_min=180, x_max=360)
    if header_pos is None:
        return []

    table_top = header_pos[1] + 2.0

    # Hentikan pembacaan sebelum blok ringkasan (Sub Total / TOTAL HARGA) bila ada di halaman ini
    stop_pos = find_label_y(words, "Sub Total", x_min=300, x_max=600) or find_label_y(
        words, "TOTAL HARGA", x_min=300, x_max=600
    )
    stop_y = (stop_pos[0] - 2.0) if stop_pos is not None else page.rect.height

    row_bottoms = find_horizontal_rules(page, min_y=table_top, max_y=stop_y + 3.0)
    if not row_bottoms:
        return []

    # Setiap baris berada di antara batas atas [i] dan garis bawah [i + 1]
    y_bounds = [table_top] + row_bottoms
    cols = TABLE_COLUMNS[template]
    items: list[dict] = []

    for idx in range(len(y_bounds) - 1):
        y_top = y_bounds[idx]
        y_bot = y_bounds[idx + 1] + 2.0

        row_no = text_in_box(words, cols["row_no"][0], y_top, cols["row_no"][1], y_bot)
        if not re.fullmatch(r"\d+", row_no):
            continue

        raw_name = text_in_box(words, cols["product_name"][0], y_top, cols["product_name"][1], y_bot)
        qty_str = text_in_box(words, cols["qty"][0], y_top, cols["qty"][1], y_bot)
        price_str = text_in_box(words, cols["unit_price"][0], y_top, cols["unit_price"][1], y_bot)

        qty_raw = parse_decimal_number(qty_str)
        price_raw = parse_decimal_number(price_str)

        item = {
            "row_no": int(row_no),
            "raw_product_name": re.sub(r"\s+", " ", raw_name).strip(),
            "qty_raw": qty_raw,
            "price_raw": price_raw,
            "line_subtotal_raw": None,
        }

        # Template DRAFT mencantumkan subtotal baris ('Harga sebelum pajak') untuk validasi tambahan
        if template == "draft_invoice":
            sub_str = text_in_box(words, cols["line_subtotal"][0], y_top, cols["line_subtotal"][1], y_bot)
            if sub_str:
                item["line_subtotal_raw"] = parse_decimal_number(sub_str)

        items.append(item)

    return items


def extract_grand_total(last_page: fitz.Page) -> float | None:
    """Ambil nilai angka pada baris 'TOTAL HARGA' di halaman terakhir PDF."""
    words = last_page.get_text("words")
    total_pos = find_label_y(words, "TOTAL HARGA", x_min=200, x_max=620)
    if total_pos is None:
        return None
    total_text = text_in_box(words, 450, total_pos[0] - 5.0, 720, total_pos[1] + 5.0)
    match = re.search(r"([\d,]+\.\d{2})", total_text)
    if not match:
        return None
    return parse_decimal_number(match.group(1))


# =============================================================================
# 5. VALIDASI MATEMATIKA & PARSING SATU FILE PDF
# =============================================================================


def validate_invoice(
    header: dict[str, str | None],
    items: list[dict],
    grand_total: float | None,
) -> list[str]:
    """Validasi kelengkapan header, kewajaran item, dan kecocokan TOTAL HARGA memakai float asli."""
    errors: list[str] = []

    # 1. Kelengkapan 5 field header wajib
    for field in [
        "order_number",
        "supplier_invoice_number",
        "transaction_date",
        "invoice_date",
        "branch_code",
    ]:
        if not header.get(field):
            errors.append(f"Header '{field}' kosong atau format tanggal tidak dikenali")

    # Nomor order mendukung format alfanumerik (mis. 4017A4583 mulai akhir Okt 2026)
    order_no = header.get("order_number") or ""
    if order_no and not re.fullmatch(r"[A-Z0-9]+", order_no):
        errors.append(f"Format order_number tidak valid: '{order_no}'")

    # 2. Keberadaan & validitas baris item
    if not items:
        errors.append("Tidak ada baris item yang berhasil diekstrak")
        return errors

    for item in items:
        if not item["raw_product_name"]:
            errors.append(f"Nama produk kosong pada baris No={item['row_no']}")
        if item["qty_raw"] <= 0 or item["qty_raw"] != int(item["qty_raw"]):
            errors.append(f"Qty tidak bulat/positif pada baris No={item['row_no']}: {item['qty_raw']}")
        if item["price_raw"] <= 0:
            errors.append(f"Harga satuan tidak positif pada baris No={item['row_no']}: {item['price_raw']}")

        # Validasi subtotal per baris khusus template DRAFT
        if item["line_subtotal_raw"] is not None:
            expected_sub = item["qty_raw"] * item["price_raw"]
            if abs(expected_sub - item["line_subtotal_raw"]) > LINE_SUBTOTAL_TOLERANCE_IDR:
                errors.append(
                    f"Subtotal baris No={item['row_no']} tidak cocok "
                    f"(hitung={expected_sub:.2f} vs PDF={item['line_subtotal_raw']:.2f})"
                )

    # 3. Rekonsiliasi TOTAL HARGA memakai float presisi asli SEBELUM pembulatan
    if grand_total is None:
        errors.append("Nilai TOTAL HARGA tidak ditemukan pada halaman terakhir")
    else:
        calculated_total = sum(item["qty_raw"] * item["price_raw"] for item in items)
        if abs(calculated_total - grand_total) > MATH_TOLERANCE_IDR:
            errors.append(
                f"Total tidak cocok (hitung={calculated_total:,.2f} vs TOTAL HARGA={grand_total:,.2f})"
            )

    return errors


def parse_single_pdf(pdf_path: Path) -> dict:
    """Ekstrak dan validasi 1 file PDF invoice Transmart secara menyeluruh."""
    doc = None
    try:
        doc = fitz.open(pdf_path)
        if len(doc) == 0:
            return {"status": "FAILED", "template": "unknown", "error": "PDF memiliki 0 halaman"}

        template = detect_template(doc[0].get_text())
        if template == "unknown":
            return {
                "status": "FAILED",
                "template": "unknown",
                "error": "Template PDF tidak dikenali (bukan Proforma Invoice maupun Invoice DRAFT)",
            }

        header = (
            extract_header_pfi(doc[0])
            if template == "proforma_invoice"
            else extract_header_draft(doc[0])
        )

        items: list[dict] = []
        for page in doc:
            items.extend(extract_items_from_page(page, template))

        grand_total = extract_grand_total(doc[-1])
        validation_errors = validate_invoice(header, items, grand_total)
        if validation_errors:
            return {
                "status": "FAILED",
                "template": template,
                "order_number": header.get("order_number") or "",
                "error": "; ".join(validation_errors),
            }

        # Susun baris output dengan pembulatan integer setelah validasi float lulus
        output_rows = []
        for item in items:
            qty_int = int(round(item["qty_raw"]))
            price_int = int(round(item["price_raw"]))
            line_total_int = int(round(item["qty_raw"] * item["price_raw"]))
            output_rows.append(
                {
                    "order_number": header["order_number"],
                    "supplier_invoice_number": header["supplier_invoice_number"],
                    "transaction_date": header["transaction_date"],
                    "invoice_date": header["invoice_date"],
                    "raw_product_name": item["raw_product_name"],
                    "qty": qty_int,
                    "price": price_int,
                    "branch_code": header["branch_code"],
                    "line_total": line_total_int,
                    "is_metadata_missing": False,
                    "document_name": pdf_path.name,
                    "document_template": template,
                }
            )

        return {
            "status": "SUCCESS",
            "template": template,
            "order_number": header["order_number"],
            "rows": output_rows,
        }
    except Exception as err:
        return {
            "status": "FAILED",
            "template": "unknown",
            "order_number": "",
            "error": f"{type(err).__name__}: {err}",
        }
    finally:
        if doc is not None:
            doc.close()


# =============================================================================
# 6. MANAJEMEN MANIFEST & EKSEKUSI BATCH INKREMENTAL
# =============================================================================


def load_manifest(manifest_path: Path) -> pd.DataFrame:
    """Muat ingestion_manifest.csv jika ada, atau kembalikan DataFrame kosong."""
    if manifest_path.exists():
        return pd.read_csv(manifest_path, dtype=str).fillna("")
    return pd.DataFrame(columns=MANIFEST_COLUMNS)


def save_manifest(manifest_df: pd.DataFrame, manifest_path: Path) -> None:
    """Simpan ingestion_manifest.csv dengan urutan kolom baku."""
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_df[MANIFEST_COLUMNS].to_csv(manifest_path, index=False)


def run_extraction(
    pdf_dir: Path = DEFAULT_PDF_DIR,
    output_csv: Path = DEFAULT_OUTPUT_CSV,
    manifest_csv: Path = DEFAULT_MANIFEST_CSV,
    failed_log_csv: Path = DEFAULT_FAILED_LOG_CSV,
    rebuild: bool = False,
) -> dict:
    """Jalankan batch ekstraksi PDF secara inkremental (atau penuh bila rebuild=True)."""
    start_time = time.time()
    now_iso = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    pdf_files = sorted(pdf_dir.glob("*.pdf"))
    if not pdf_files:
        raise FileNotFoundError(f"Tidak ada file *.pdf ditemukan di folder: {pdf_dir}")

    # Siapkan manifest lama (kecuali saat --rebuild penuh)
    if rebuild:
        manifest_df = pd.DataFrame(columns=MANIFEST_COLUMNS)
        processed_hashes: set[str] = set()
    else:
        manifest_df = load_manifest(manifest_csv)
        processed_hashes = set(
            manifest_df.loc[manifest_df["status"] == "SUCCESS", "sha256"].tolist()
        )

    new_rows: list[dict] = []
    new_manifest_entries: list[dict] = []
    failed_entries: list[dict] = []

    skipped_count = 0
    success_count = 0
    template_counts = {"proforma_invoice": 0, "draft_invoice": 0}

    for pdf_path in pdf_files:
        file_hash = compute_sha256(pdf_path)

        # Lewati file yang isi binernya sudah pernah sukses diproses (anti-duplikat file)
        if file_hash in processed_hashes:
            skipped_count += 1
            continue

        result = parse_single_pdf(pdf_path)
        if result["status"] == "SUCCESS":
            success_count += 1
            processed_hashes.add(file_hash)
            template_counts[result["template"]] = template_counts.get(result["template"], 0) + 1
            new_rows.extend(result["rows"])
            new_manifest_entries.append(
                {
                    "file_name": pdf_path.name,
                    "sha256": file_hash,
                    "template": result["template"],
                    "status": "SUCCESS",
                    "row_count": str(len(result["rows"])),
                    "order_number": result["order_number"],
                    "processed_at": now_iso,
                    "error_message": "",
                }
            )
        else:
            failed_entries.append(
                {
                    "file_name": pdf_path.name,
                    "sha256": file_hash,
                    "template": result.get("template", "unknown"),
                    "error_message": result["error"],
                    "checked_at": now_iso,
                }
            )
            new_manifest_entries.append(
                {
                    "file_name": pdf_path.name,
                    "sha256": file_hash,
                    "template": result.get("template", "unknown"),
                    "status": "FAILED",
                    "row_count": "0",
                    "order_number": result.get("order_number", ""),
                    "processed_at": now_iso,
                    "error_message": result["error"],
                }
            )

    # Tulis atau gabungkan hasil ekstraksi ke extracted/raw_transmart_invoices.csv
    output_csv.parent.mkdir(parents=True, exist_ok=True)
    if rebuild:
        df_out = pd.DataFrame(new_rows, columns=OUTPUT_COLUMNS)
        df_out = df_out.sort_values(
            by=["transaction_date", "order_number", "document_name"],
            kind="mergesort",
        ).reset_index(drop=True)
        df_out.to_csv(output_csv, index=False)
        total_output_rows = len(df_out)
    elif new_rows:
        df_new = pd.DataFrame(new_rows, columns=OUTPUT_COLUMNS)
        if output_csv.exists():
            df_existing = pd.read_csv(output_csv, dtype=str)
            # Pastikan kolom baru seperti document_template tetap selaras jika file lama belum punya
            for col in OUTPUT_COLUMNS:
                if col not in df_existing.columns:
                    df_existing[col] = ""
            df_combined = pd.concat([df_existing[OUTPUT_COLUMNS], df_new], ignore_index=True)
        else:
            df_combined = df_new
        df_combined = df_combined.sort_values(
            by=["transaction_date", "order_number", "document_name"],
            kind="mergesort",
        ).reset_index(drop=True)
        df_combined.to_csv(output_csv, index=False)
        total_output_rows = len(df_combined)
    else:
        # Mode inkremental tanpa PDF baru: biarkan file output utuh (idempoten 100%)
        total_output_rows = len(pd.read_csv(output_csv, dtype=str)) if output_csv.exists() else 0

    # Perbarui manifest hanya bila ada entri baru atau mode --rebuild
    if rebuild:
        updated_manifest = pd.DataFrame(new_manifest_entries, columns=MANIFEST_COLUMNS)
        save_manifest(updated_manifest, manifest_csv)
    elif new_manifest_entries:
        df_new_manifest = pd.DataFrame(new_manifest_entries, columns=MANIFEST_COLUMNS)
        updated_manifest = pd.concat([manifest_df, df_new_manifest], ignore_index=True)
        # Jika file yang dulu FAILED sekarang sukses, simpan status terbaru per sha256
        updated_manifest = updated_manifest.drop_duplicates(subset=["sha256"], keep="last")
        save_manifest(updated_manifest, manifest_csv)

    # Kelola log review PDF gagal
    failed_log_csv.parent.mkdir(parents=True, exist_ok=True)
    if failed_entries:
        pd.DataFrame(failed_entries, columns=FAILED_LOG_COLUMNS).to_csv(failed_log_csv, index=False)
    elif rebuild and failed_log_csv.exists():
        failed_log_csv.unlink()

    elapsed = time.time() - start_time
    summary = {
        "mode": "REBUILD" if rebuild else "INCREMENTAL",
        "total_pdfs_found": len(pdf_files),
        "skipped_already_processed": skipped_count,
        "processed_success": success_count,
        "processed_failed": len(failed_entries),
        "pfi_count": template_counts.get("proforma_invoice", 0),
        "draft_count": template_counts.get("draft_invoice", 0),
        "new_rows_extracted": len(new_rows),
        "total_output_rows": total_output_rows,
        "elapsed_seconds": round(elapsed, 2),
    }

    print("=" * 68)
    print(f"RINGKASAN EKSTRAKSI PDF TRANSMART ({summary['mode']})")
    print("=" * 68)
    print(f"Folder PDF           : {pdf_dir}")
    print(f"Total file ditemukan : {summary['total_pdfs_found']} PDF")
    print(f"Dilewati (sudah ada) : {summary['skipped_already_processed']} PDF")
    print(
        f"Berhasil diekstrak   : {summary['processed_success']} PDF "
        f"(PFI: {summary['pfi_count']} | DRAFT: {summary['draft_count']})"
    )
    print(f"Gagal diekstrak      : {summary['processed_failed']} PDF")
    print(f"Baris baru diekstrak : {summary['new_rows_extracted']:,} baris")
    print(f"Total baris output   : {summary['total_output_rows']:,} baris -> {output_csv}")
    print(f"Manifest tersimpan   : {manifest_csv}")
    if failed_entries:
        print(f"Log PDF gagal        : {failed_log_csv}")
    print(f"Durasi eksekusi      : {summary['elapsed_seconds']:.2f} detik")
    print("=" * 68)

    return summary


# =============================================================================
# 7. ENTRY POINT CLI
# =============================================================================


def parse_args() -> argparse.Namespace:
    """Parse argumen command-line untuk menjalankan scanner PDF."""
    parser = argparse.ArgumentParser(
        description="Ekstrak PDF invoice Transmart (PFI & DRAFT) ke raw_transmart_invoices.csv."
    )
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Scan ulang seluruh PDF dari awal dan bangun ulang manifest serta file CSV hasil ekstraksi.",
    )
    parser.add_argument(
        "--pdf-dir",
        type=Path,
        default=DEFAULT_PDF_DIR,
        help=f"Folder sumber file PDF (default: {DEFAULT_PDF_DIR}).",
    )
    parser.add_argument(
        "--output-csv",
        type=Path,
        default=DEFAULT_OUTPUT_CSV,
        help=f"Path file CSV hasil ekstraksi (default: {DEFAULT_OUTPUT_CSV}).",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    run_extraction(
        pdf_dir=args.pdf_dir,
        output_csv=args.output_csv,
        manifest_csv=args.pdf_dir / "ingestion_manifest.csv",
        failed_log_csv=DEFAULT_FAILED_LOG_CSV,
        rebuild=args.rebuild,
    )


if __name__ == "__main__":
    main()
