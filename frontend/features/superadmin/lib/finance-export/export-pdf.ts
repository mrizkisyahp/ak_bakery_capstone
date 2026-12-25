import { BRAND_LOGO_MARK_SRC } from "@/components/ui/brand-logo";
import { siteConfig } from "@/config/site";
import { PAYMENT_LABELS, formatWibTime } from "@/features/spg/lib/format-spg";
import { formatRupiah } from "@/lib/format";
import {
  ACCOUNTING_EXPENSE_TREATMENT_LABELS,
  REPORT_CHANNEL_LABELS,
  formatDateIdShort,
  resolveExpenseTreatment,
  type FinanceReportData,
} from "./report-builder";

const MAROON: [number, number, number] = [154, 29, 34];
const TEAL: [number, number, number] = [53, 93, 103];
const CREAM: [number, number, number] = [255, 251, 230];
const BUTTER: [number, number, number] = [255, 244, 179];
const SUBTLE: [number, number, number] = [247, 245, 240];
const INK: [number, number, number] = [31, 28, 24];
const MUTED: [number, number, number] = [82, 82, 82];
const SUCCESS: [number, number, number] = [31, 111, 74];
const DANGER: [number, number, number] = [180, 35, 24];
const DANGER_BG: [number, number, number] = [253, 242, 242];
const BORDER: [number, number, number] = [218, 212, 200];

function fmtPct(value: number): string {
  return `${value.toFixed(1).replace(".", ",")}%`;
}

/**
 * Format mata uang standar akuntansi Indonesia: nilai negatif/pengurang ditulis dalam tanda kurung (Rp ...).
 */
function fmtAccountingRp(value: number): string {
  if (value < 0) return `(${formatRupiah(Math.abs(value))})`;
  return formatRupiah(value);
}

/**
 * Menormalkan karakter Unicode non-WinAnsi agar font bawaan jsPDF (Helvetica) selalu
 * merender spasi huruf secara rapi dan tidak keluar dari batas kolom tabel.
 */
function sanitizePdfText(raw: string): string {
  return raw
    .replace(/[\u2212\u2013\u2014\u2015]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u00D7/g, "x")
    .replace(/[\u00B7\u2022]/g, "|")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x0A\x20-\x7E\xA1-\xFF]/g, "");
}

function safeRows(rows: string[][]): string[][] {
  return rows.map((row) => row.map((cell) => sanitizePdfText(cell)));
}

function formatIncomeTimestamp(
  recordedAt: string,
  kind: "SALE" | "NON_SALE",
  timingBasis?: "EXACT" | "DATE_ONLY",
): string {
  if (kind === "SALE" && timingBasis === "DATE_ONLY") {
    return "Rekap harian";
  }
  return formatWibTime(recordedAt);
}

async function loadBrandLogoPngDataUrl(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("logo-load-failed"));
      img.src = BRAND_LOGO_MARK_SRC;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 128, 128);
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/**
 * Menghasilkan Laporan Keuangan PDF A4 berstandar akuntansi UMKM (SAK EMKM):
 * - Kop resmi + identitas entitas, periode buku, mata uang IDR, & kode dokumen
 * - Ringkasan Eksekutif (4 KPI Utama + Rasio Keuangan Kunci)
 * - 1. Laporan Laba Rugi (Income Statement) terpisah dengan kode akun & rincian beban operasional
 * - 2. Laporan Arus Kas (Direct Method — Aktivitas Operasi & Aktivitas Pendanaan)
 * - 3. Rekap Periodik (Harian / Bulanan)
 * - 4. Rincian Pendapatan per Kanal & Metode Pembayaran
 * - 5. Rincian Pengeluaran per Kategori (dengan Klasifikasi Akuntansi baku) & Cakupan Biaya
 * - 6. Buku Besar Pemasukan & 7. Buku Besar Pengeluaran (waktu WIB akurat + status audit)
 * - 8. Catatan atas Laporan Keuangan (CaLK) & Blok Pengesahan 3 Kolom
 */
export async function exportFinanceReportPdf(
  report: FinanceReportData,
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const logoPng = await loadBrandLogoPngDataUrl();

  function getLastTableY(fallback: number): number {
    const withAutoTable = doc as unknown as {
      lastAutoTable?: { finalY?: number };
    };
    return withAutoTable.lastAutoTable?.finalY ?? fallback;
  }

  function ensureSpace(currentY: number, neededHeight: number): number {
    if (currentY + neededHeight > pageHeight - 18) {
      doc.addPage();
      return 18;
    }
    return currentY;
  }

  function drawSectionHeading(title: string, subtitle: string, y: number): number {
    const safeY = ensureSpace(y, 18);
    doc.setFillColor(...MAROON);
    doc.rect(marginX, safeY, 2.2, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.2);
    doc.setTextColor(...INK);
    doc.text(sanitizePdfText(title), marginX + 4.5, safeY + 4.3);

    if (subtitle) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.4);
      doc.setTextColor(...MUTED);
      doc.text(sanitizePdfText(subtitle), marginX + 4.5, safeY + 8.3);
      return safeY + 11;
    }
    return safeY + 8;
  }

  // =========================================================================
  // KOP LAPORAN RESMI ENTITAS
  // =========================================================================
  doc.setFillColor(...MAROON);
  doc.rect(0, 0, pageWidth, 32, "F");

  let textStartX = marginX;
  if (logoPng) {
    doc.setFillColor(...CREAM);
    doc.circle(marginX + 8.5, 16, 8.5, "F");
    doc.addImage(logoPng, "PNG", marginX + 1.2, 8.7, 14.6, 14.6);
    textStartX = marginX + 21;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(...CREAM);
  doc.text("ADIS KIRANI BAKERY", textStartX, 12.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(255, 240, 200);
  doc.text(
    sanitizePdfText(
      `${siteConfig.kitchen.name} | ${siteConfig.kitchen.city}, ${siteConfig.kitchen.province} | ${siteConfig.phoneDisplay}`,
    ),
    textStartX,
    18,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...CREAM);
  doc.text(
    sanitizePdfText(report.period.typeLabel.toUpperCase()),
    textStartX,
    24.8,
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(...CREAM);
  doc.text(
    sanitizePdfText(`No. Dokumen: ${report.period.reportCode}`),
    pageWidth - marginX,
    11.5,
    { align: "right" },
  );
  doc.text(
    sanitizePdfText(`Tanggal Cetak: ${report.generatedAtWib}`),
    pageWidth - marginX,
    16.8,
    { align: "right" },
  );
  doc.text(
    sanitizePdfText(`Mata Uang: Rupiah Indonesia (IDR)`),
    pageWidth - marginX,
    22.1,
    { align: "right" },
  );
  doc.text(
    sanitizePdfText(`Disiapkan oleh: ${report.preparedBy}`),
    pageWidth - marginX,
    27.4,
    { align: "right" },
  );

  // Bar metadata periode
  doc.setFillColor(...CREAM);
  doc.rect(0, 32, pageWidth, 9, "F");
  doc.setDrawColor(...BORDER);
  doc.line(0, 41, pageWidth, 41);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.3);
  doc.setTextColor(...INK);
  doc.text(
    sanitizePdfText(`Periode Pelaporan: ${report.period.displayLabel}`),
    marginX,
    37.7,
  );
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...MUTED);
  doc.text(
    report.includeVoided
      ? "Lampiran Void: Disertakan (dikecualikan dari saldo)"
      : "Cakupan Data: Hanya Transaksi Aktif",
    pageWidth - marginX,
    37.7,
    { align: "right" },
  );

  let y = 46;

  // =========================================================================
  // RINGKASAN EKSEKUTIF (4 KPI UTAMA + STRIP RASIO KEUANGAN KUNCI)
  // =========================================================================
  const s = report.summary;
  const cardGap = 3.5;
  const cardW = (contentWidth - cardGap * 3) / 4;
  const cardH = 20;

  const kpiCards: Array<{
    label: string;
    value: string;
    sub: string;
    valueColor: [number, number, number];
    accentBg?: [number, number, number];
  }> = [
    {
      label: "PENDAPATAN USAHA",
      value: formatRupiah(s.operatingRevenue),
      sub: `${s.activeSalesCount} penjualan | ${s.totalItemsSold} item`,
      valueColor: MAROON,
      accentBg: CREAM,
    },
    {
      label: "LABA KOTOR",
      value: fmtAccountingRp(s.grossProfit),
      sub: `Margin kotor ${fmtPct(s.grossMarginPct)}`,
      valueColor: s.grossProfit >= 0 ? SUCCESS : DANGER,
    },
    {
      label: "LABA USAHA",
      value: fmtAccountingRp(s.operatingProfit),
      sub: `Margin usaha ${fmtPct(s.operatingMarginPct)}`,
      valueColor: s.operatingProfit >= 0 ? SUCCESS : DANGER,
    },
    {
      label: "ARUS KAS BERSIH",
      value: fmtAccountingRp(s.netCashflow),
      sub: `Kas masuk ${formatRupiah(s.totalIncome)}`,
      valueColor: s.netCashflow >= 0 ? SUCCESS : DANGER,
    },
  ];

  kpiCards.forEach((card, idx) => {
    const cx = marginX + idx * (cardW + cardGap);
    doc.setFillColor(...(card.accentBg ?? [255, 255, 255]));
    doc.setDrawColor(...BORDER);
    doc.roundedRect(cx, y, cardW, cardH, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    doc.text(card.label, cx + 2.8, y + 5.2);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.4);
    doc.setTextColor(...card.valueColor);
    doc.text(sanitizePdfText(card.value), cx + 2.8, y + 11.8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(...MUTED);
    doc.text(sanitizePdfText(card.sub), cx + 2.8, y + 16.8);
  });

  y += cardH + 3.5;

  // Strip Rasio Keuangan Utama (Executive Financial Ratios)
  doc.setFillColor(...SUBTLE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(marginX, y, contentWidth, 9.5, 1.5, 1.5, "FD");
  const ratioItems = [
    `Rasio HPP: ${fmtPct(s.cogsRatioPct)}`,
    `Rasio Beban Ops.: ${fmtPct(s.opexRatioPct)}`,
    `Rata-Rata Transaksi (AOV): ${formatRupiah(Math.round(s.averageOrderValue))}`,
    `Total Kas Keluar: ${formatRupiah(s.totalExpense)}`,
  ];
  const ratioStep = contentWidth / ratioItems.length;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.3);
  doc.setTextColor(...INK);
  ratioItems.forEach((text, i) => {
    doc.text(
      sanitizePdfText(text),
      marginX + ratioStep * i + ratioStep / 2,
      y + 6,
      { align: "center" },
    );
  });

  y += 14.5;

  // =========================================================================
  // 1. LAPORAN LABA RUGI (INCOME STATEMENT — STANDAR SAK EMKM)
  // =========================================================================
  y = drawSectionHeading(
    "1. Laporan Laba Rugi (Income Statement)",
    "Disajikan dalam Rupiah (IDR). Nilai dalam tanda kurung menunjukkan pengurang atau rugi.",
    y,
  );

  const operatingExpenseCategories = report.byExpenseCategory.filter(
    (ec) => ec.treatment === "OPERATING_EXPENSE",
  );

  type StatementRowMeta = {
    cells: [string, string, string, string];
    style?: "section" | "subtotal" | "total";
    toneValue?: number;
  };

  const incomeStatementRows: StatementRowMeta[] = [
    {
      cells: ["4000", "PENDAPATAN USAHA", "", ""],
      style: "section",
    },
    {
      cells: [
        "4100",
        "   Pendapatan Penjualan (Produk & Snack Box)",
        formatRupiah(s.salesRevenue),
        s.operatingRevenue > 0
          ? fmtPct((s.salesRevenue / s.operatingRevenue) * 100)
          : "-",
      ],
    },
    {
      cells: [
        "4200",
        "   Pendapatan Usaha Lainnya",
        formatRupiah(s.otherRevenue),
        s.operatingRevenue > 0
          ? fmtPct((s.otherRevenue / s.operatingRevenue) * 100)
          : "-",
      ],
    },
    {
      cells: [
        "",
        "Total Pendapatan Usaha",
        formatRupiah(s.operatingRevenue),
        s.operatingRevenue > 0 ? "100,0%" : "-",
      ],
      style: "subtotal",
    },
    {
      cells: ["5000", "BEBAN POKOK PENJUALAN", "", ""],
      style: "section",
    },
    {
      cells: [
        "5100",
        "   Estimasi Harga Pokok Penjualan (HPP)",
        fmtAccountingRp(-s.estimatedHpp),
        s.salesRevenue > 0 ? fmtPct(s.cogsRatioPct) : "-",
      ],
    },
    {
      cells: [
        "",
        "LABA (RUGI) KOTOR",
        fmtAccountingRp(s.grossProfit),
        fmtPct(s.grossMarginPct),
      ],
      style: "subtotal",
      toneValue: s.grossProfit,
    },
    {
      cells: ["6000", "BEBAN OPERASIONAL", "", ""],
      style: "section",
    },
    ...(operatingExpenseCategories.length > 0
      ? operatingExpenseCategories.map((cat, idx): StatementRowMeta => ({
          cells: [
            `61${String(idx + 1).padStart(2, "0")}`,
            `   ${cat.category} (${cat.txCount} nota)`,
            fmtAccountingRp(-cat.amount),
            s.operatingRevenue > 0
              ? fmtPct((cat.amount / s.operatingRevenue) * 100)
              : "-",
          ],
        }))
      : [
          {
            cells: [
              "6100",
              "   Beban Operasional Periode Berjalan",
              fmtAccountingRp(-s.operatingExpense),
              s.operatingRevenue > 0 ? fmtPct(s.opexRatioPct) : "-",
            ] as [string, string, string, string],
          },
        ]),
    {
      cells: [
        "",
        "Total Beban Operasional",
        fmtAccountingRp(-s.operatingExpense),
        s.operatingRevenue > 0 ? fmtPct(s.opexRatioPct) : "-",
      ],
      style: "subtotal",
    },
    {
      cells: [
        "",
        "ESTIMASI LABA (RUGI) USAHA",
        fmtAccountingRp(s.operatingProfit),
        fmtPct(s.operatingMarginPct),
      ],
      style: "total",
      toneValue: s.operatingProfit,
    },
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: {
      fillColor: MAROON,
      textColor: CREAM,
      fontSize: 8.1,
      fontStyle: "bold",
    },
    bodyStyles: {
      fontSize: 8,
      textColor: INK,
      cellPadding: 2.1,
      overflow: "linebreak",
    },
    head: [["Kode", "Pos Laporan Laba Rugi", "Jumlah (Rp)", "% Pendapatan"]],
    body: safeRows(incomeStatementRows.map((r) => r.cells)),
    columnStyles: {
      0: { cellWidth: 16, halign: "center" },
      1: { cellWidth: contentWidth - 78 },
      2: { cellWidth: 38, halign: "right" },
      3: { cellWidth: 24, halign: "right" },
    },
    didParseCell(data) {
      if (data.section !== "body") return;
      const meta = incomeStatementRows[data.row.index];
      if (!meta) return;
      if (meta.style === "section") {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = SUBTLE;
        data.cell.styles.textColor = MAROON;
      } else if (meta.style === "subtotal") {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = CREAM;
      } else if (meta.style === "total") {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = BUTTER;
        data.cell.styles.fontSize = 8.4;
      }
      if (data.column.index === 2 && meta.toneValue !== undefined) {
        data.cell.styles.textColor = meta.toneValue >= 0 ? SUCCESS : DANGER;
      }
    },
  });

  y = getLastTableY(y) + 7;

  // =========================================================================
  // 2. LAPORAN ARUS KAS (STATEMENT OF CASH FLOWS — METODE LANGSUNG)
  // =========================================================================
  y = drawSectionHeading(
    "2. Laporan Arus Kas (Metode Langsung)",
    "Memisahkan arus kas Aktivitas Operasi dan Aktivitas Pendanaan Pemilik sesuai kaidah pelaporan kas.",
    y,
  );

  const cashflowRows: StatementRowMeta[] = [
    {
      cells: ["I", "ARUS KAS DARI AKTIVITAS OPERASI", "", ""],
      style: "section",
    },
    {
      cells: [
        "",
        "   Penerimaan kas dari penjualan pelanggan",
        formatRupiah(s.salesRevenue),
        `${s.activeSalesCount} transaksi`,
      ],
    },
    ...(s.otherRevenue > 0
      ? [
          {
            cells: [
              "",
              "   Penerimaan kas dari pendapatan usaha lainnya",
              formatRupiah(s.otherRevenue),
              "Pemasukan usaha non-penjualan",
            ] as [string, string, string, string],
          },
        ]
      : []),
    {
      cells: [
        "",
        "   Pembayaran kas untuk pembelian bahan baku & kemasan",
        fmtAccountingRp(-s.cogsPurchaseExpense),
        "Belanja produksi & persediaan",
      ],
    },
    {
      cells: [
        "",
        "   Pembayaran kas untuk beban operasional",
        fmtAccountingRp(-s.operatingExpense),
        "Biaya operasional rutin & event",
      ],
    },
    ...(s.unclassifiedExpense > 0
      ? [
          {
            cells: [
              "",
              "   Pembayaran kas yang belum diklasifikasi",
              fmtAccountingRp(-s.unclassifiedExpense),
              "Perlu peninjauan kategori biaya",
            ] as [string, string, string, string],
          },
        ]
      : []),
    {
      cells: [
        "",
        "Arus Kas Bersih dari Aktivitas Operasi",
        fmtAccountingRp(s.operatingCashflow),
        s.totalIncome > 0
          ? `${fmtPct((s.operatingCashflow / s.totalIncome) * 100)} dari kas masuk`
          : "-",
      ],
      style: "subtotal",
      toneValue: s.operatingCashflow,
    },
    {
      cells: ["II", "ARUS KAS DARI AKTIVITAS PENDANAAN (PEMILIK)", "", ""],
      style: "section",
    },
    {
      cells: [
        "",
        "   Setoran modal pemilik",
        formatRupiah(s.capitalInflow),
        "Penambahan modal tunai/rekening",
      ],
    },
    {
      cells: [
        "",
        "   Penarikan pemilik (prive) & kas kecil",
        fmtAccountingRp(-s.ownerDrawExpense),
        "Pengeluaran non-usaha / prive",
      ],
    },
    {
      cells: [
        "",
        "Arus Kas Bersih dari Aktivitas Pendanaan",
        fmtAccountingRp(s.financingCashflow),
        "Setoran modal dikurangi penarikan",
      ],
      style: "subtotal",
      toneValue: s.financingCashflow,
    },
    {
      cells: [
        "",
        "KENAIKAN / (PENURUNAN) BERSIH KAS & SETARA KAS",
        fmtAccountingRp(s.netCashflow),
        `Masuk ${formatRupiah(s.totalIncome)} | Keluar ${formatRupiah(s.totalExpense)}`,
      ],
      style: "total",
      toneValue: s.netCashflow,
    },
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: {
      fillColor: TEAL,
      textColor: CREAM,
      fontSize: 8.1,
      fontStyle: "bold",
    },
    bodyStyles: {
      fontSize: 8,
      textColor: INK,
      cellPadding: 2.1,
      overflow: "linebreak",
    },
    head: [["Bag.", "Aktivitas Arus Kas", "Jumlah (Rp)", "Keterangan"]],
    body: safeRows(cashflowRows.map((r) => r.cells)),
    columnStyles: {
      0: { cellWidth: 12, halign: "center" },
      1: { cellWidth: contentWidth - 98 },
      2: { cellWidth: 38, halign: "right" },
      3: { cellWidth: 48 },
    },
    didParseCell(data) {
      if (data.section !== "body") return;
      const meta = cashflowRows[data.row.index];
      if (!meta) return;
      if (meta.style === "section") {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = SUBTLE;
        data.cell.styles.textColor = TEAL;
      } else if (meta.style === "subtotal") {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = CREAM;
      } else if (meta.style === "total") {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = BUTTER;
        data.cell.styles.fontSize = 8.3;
      }
      if (data.column.index === 2 && meta.toneValue !== undefined) {
        data.cell.styles.textColor = meta.toneValue >= 0 ? SUCCESS : DANGER;
      }
    },
  });

  y = getLastTableY(y) + 7;

  // =========================================================================
  // 3. REKAP PERIODIK (HARIAN / BULANAN)
  // =========================================================================
  if (report.periodicSeries.length > 0) {
    y = drawSectionHeading(
      `3. Rekap ${report.periodicGranularity === "MONTHLY" ? "Bulanan" : "Harian"} Periode Laporan`,
      "Ringkasan pergerakan pemasukan, estimasi HPP, kas keluar, dan kinerja usaha per periode.",
      y,
    );

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: "grid",
      headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.7 },
      bodyStyles: { fontSize: 7.7, textColor: INK, cellPadding: 2 },
      footStyles: {
        fillColor: BUTTER,
        textColor: INK,
        fontStyle: "bold",
        fontSize: 7.9,
      },
      alternateRowStyles: { fillColor: SUBTLE },
      head: [
        [
          report.periodicGranularity === "MONTHLY" ? "Bulan" : "Tanggal",
          "Trx",
          "Kas Masuk",
          "Est. HPP",
          "Kas Keluar",
          "Arus Kas Bersih",
          "Est. Laba Usaha",
        ],
      ],
      body: safeRows(
        report.periodicSeries.map((p) => [
          p.label,
          String(p.txCount),
          formatRupiah(p.income),
          formatRupiah(p.hpp),
          formatRupiah(p.expense),
          fmtAccountingRp(p.netCashflow),
          fmtAccountingRp(p.operatingProfit),
        ]),
      ),
      foot: [
        [
          "TOTAL",
          String(report.periodicSeries.reduce((sum, p) => sum + p.txCount, 0)),
          formatRupiah(s.totalIncome),
          formatRupiah(s.estimatedHpp),
          formatRupiah(s.totalExpense),
          fmtAccountingRp(s.netCashflow),
          fmtAccountingRp(s.operatingProfit),
        ],
      ],
      columnStyles: {
        0: { cellWidth: 31 },
        1: { halign: "right", cellWidth: 12 },
        2: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
      },
    });

    y = getLastTableY(y) + 7;
  }

  // =========================================================================
  // 4. ANALISIS PENDAPATAN PER KANAL & METODE PEMBAYARAN
  // =========================================================================
  y = drawSectionHeading(
    "4. Rincian Pendapatan per Kanal & Metode Pembayaran",
    "Kontribusi omzet, estimasi margin kotor per kanal penjualan, dan distribusi metode pembayaran.",
    y,
  );

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.7 },
    bodyStyles: { fontSize: 7.7, textColor: INK, cellPadding: 2 },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [
      [
        "Kanal Penjualan",
        "Trx",
        "Qty",
        "Omzet (Rp)",
        "Est. HPP",
        "Laba Kotor",
        "Margin",
        "Porsi",
      ],
    ],
    body: safeRows(
      report.byChannel.length > 0
        ? report.byChannel.map((ch) => [
            ch.label,
            String(ch.txCount),
            String(ch.totalQty),
            formatRupiah(ch.revenue),
            formatRupiah(ch.hpp),
            fmtAccountingRp(ch.grossProfit),
            fmtPct(ch.marginPct),
            fmtPct(ch.sharePct),
          ])
        : [
            [
              "Belum ada pemasukan aktif pada periode ini",
              "-",
              "-",
              "Rp 0",
              "Rp 0",
              "Rp 0",
              "0,0%",
              "0,0%",
            ],
          ],
    ),
    columnStyles: {
      1: { halign: "right", cellWidth: 11 },
      2: { halign: "right", cellWidth: 12 },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right", cellWidth: 15 },
      7: { halign: "right", cellWidth: 14 },
    },
  });

  y = getLastTableY(y) + 4;

  if (report.byPaymentMethod.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: "grid",
      headStyles: { fillColor: TEAL, textColor: CREAM, fontSize: 7.7 },
      bodyStyles: { fontSize: 7.7, textColor: INK, cellPadding: 2 },
      alternateRowStyles: { fillColor: SUBTLE },
      head: [["Metode Pembayaran", "Jumlah Transaksi", "Nominal (Rp)", "Porsi"]],
      body: safeRows(
        report.byPaymentMethod.map((pm) => [
          pm.label,
          String(pm.txCount),
          formatRupiah(pm.amount),
          fmtPct(pm.sharePct),
        ]),
      ),
      columnStyles: {
        1: { halign: "right", cellWidth: 32 },
        2: { halign: "right", cellWidth: 42 },
        3: { halign: "right", cellWidth: 22 },
      },
    });
    y = getLastTableY(y) + 7;
  } else {
    y += 4;
  }

  // =========================================================================
  // 5. ANALISIS PENGELUARAN PER KATEGORI & CAKUPAN BIAYA
  // =========================================================================
  y = drawSectionHeading(
    "5. Rincian Pengeluaran per Kategori & Cakupan Biaya",
    "Setiap kategori dikelompokkan menurut klasifikasi akuntansi standar tanpa kode internal sistem.",
    y,
  );

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.7 },
    bodyStyles: { fontSize: 7.7, textColor: INK, cellPadding: 2 },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [
      [
        "Kategori Pengeluaran",
        "Klasifikasi Akuntansi",
        "Nota",
        "Nominal (Rp)",
        "Porsi",
      ],
    ],
    body: safeRows(
      report.byExpenseCategory.length > 0
        ? report.byExpenseCategory.map((ec) => [
            ec.category,
            ec.treatmentLabel,
            String(ec.txCount),
            formatRupiah(ec.amount),
            fmtPct(ec.sharePct),
          ])
        : [
            [
              "Belum ada pengeluaran aktif pada periode ini",
              "-",
              "-",
              "Rp 0",
              "0,0%",
            ],
          ],
    ),
    columnStyles: {
      1: { cellWidth: 48 },
      2: { halign: "right", cellWidth: 14 },
      3: { halign: "right", cellWidth: 34 },
      4: { halign: "right", cellWidth: 16 },
    },
  });

  y = getLastTableY(y) + 4;

  if (report.byExpenseScope.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: "grid",
      headStyles: { fillColor: TEAL, textColor: CREAM, fontSize: 7.7 },
      bodyStyles: { fontSize: 7.7, textColor: INK, cellPadding: 2 },
      alternateRowStyles: { fillColor: SUBTLE },
      head: [
        ["Cakupan Unit Biaya", "Jumlah Nota", "Nominal (Rp)", "Porsi"],
      ],
      body: safeRows(
        report.byExpenseScope.map((sc) => [
          sc.label,
          String(sc.txCount),
          formatRupiah(sc.amount),
          fmtPct(sc.sharePct),
        ]),
      ),
      columnStyles: {
        1: { halign: "right", cellWidth: 28 },
        2: { halign: "right", cellWidth: 42 },
        3: { halign: "right", cellWidth: 22 },
      },
    });
    y = getLastTableY(y) + 7;
  } else {
    y += 4;
  }

  // =========================================================================
  // 6. BUKU BESAR PEMASUKAN & PENJUALAN (DETAIL)
  // =========================================================================
  y = drawSectionHeading(
    `6. Buku Besar Pemasukan & Penjualan (${report.incomeRows.length} catatan)`,
    "Seluruh waktu dikonversi ke Waktu Indonesia Barat (WIB). Transaksi Void dicetak miring merah.",
    y,
  );

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.2 },
    bodyStyles: {
      fontSize: 7.1,
      textColor: INK,
      cellPadding: 1.8,
      overflow: "linebreak",
    },
    footStyles: {
      fillColor: BUTTER,
      textColor: INK,
      fontStyle: "bold",
      fontSize: 7.4,
    },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [
      [
        "No",
        "Tanggal & Waktu",
        "Kanal",
        "Referensi & Rincian",
        "Qty",
        "Bayar",
        "Nominal (Rp)",
        "Status",
      ],
    ],
    body: safeRows(
      report.incomeRows.length > 0
        ? report.incomeRows.map((inc, idx) => [
            String(idx + 1),
            `${formatDateIdShort(inc.dateKey)}\n${formatIncomeTimestamp(inc.recordedAt, inc.kind, inc.timingBasis)}`,
            REPORT_CHANNEL_LABELS[inc.channel],
            `${inc.referenceLabel}\n${inc.itemsSummary}${inc.voidReason ? `\nAlasan batal: ${inc.voidReason}` : ""}`,
            String(inc.quantity),
            PAYMENT_LABELS[inc.paymentMethod],
            formatRupiah(inc.totalAmount),
            inc.status === "VOID" ? "Batal" : "Aktif",
          ])
        : [
            [
              "-",
              "-",
              "-",
              "Tidak ada catatan pemasukan pada periode ini",
              "0",
              "-",
              "Rp 0",
              "-",
            ],
          ],
    ),
    foot: [
      [
        "",
        "TOTAL AKTIF",
        "",
        `${s.activeSalesCount + s.activeNonSaleCount} transaksi aktif`,
        String(s.totalItemsSold),
        "",
        formatRupiah(s.totalIncome),
        s.voidIncomeCount > 0 ? `${s.voidIncomeCount} Batal` : "",
      ],
    ],
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      1: { cellWidth: 23 },
      2: { cellWidth: 23 },
      3: { cellWidth: "auto" },
      4: { halign: "right", cellWidth: 10 },
      5: { cellWidth: 14 },
      6: { halign: "right", cellWidth: 25 },
      7: { halign: "center", cellWidth: 13 },
    },
    didParseCell(data) {
      if (
        data.section === "body" &&
        report.incomeRows[data.row.index]?.status === "VOID"
      ) {
        data.cell.styles.fillColor = DANGER_BG;
        data.cell.styles.textColor = DANGER;
        data.cell.styles.fontStyle = "italic";
      }
    },
  });

  y = getLastTableY(y) + 7;

  // =========================================================================
  // 7. BUKU BESAR PENGELUARAN (DETAIL)
  // =========================================================================
  y = drawSectionHeading(
    `7. Buku Besar Pengeluaran (${report.expenseRows.length} catatan)`,
    "Mencatat kategori, klasifikasi akuntansi, metode pembayaran, serta unit biaya terkait.",
    y,
  );

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.2 },
    bodyStyles: {
      fontSize: 7.1,
      textColor: INK,
      cellPadding: 1.8,
      overflow: "linebreak",
    },
    footStyles: {
      fillColor: BUTTER,
      textColor: INK,
      fontStyle: "bold",
      fontSize: 7.4,
    },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [
      [
        "No",
        "Tanggal & Waktu",
        "Kategori & Klasifikasi",
        "Cakupan & Keterangan",
        "Bayar",
        "Nominal (Rp)",
        "Status",
      ],
    ],
    body: safeRows(
      report.expenseRows.length > 0
        ? report.expenseRows.map((exp, idx) => {
            const treatmentLabel =
              ACCOUNTING_EXPENSE_TREATMENT_LABELS[resolveExpenseTreatment(exp)];
            const scopeTag = exp.eventName
              ? `[Event: ${exp.eventName}]`
              : exp.branchName
                ? `[Transmart: ${exp.branchName}]`
                : "[Umum / Central Kitchen]";
            return [
              String(idx + 1),
              `${formatDateIdShort(exp.dateKey)}\n${formatWibTime(exp.recordedAt)}`,
              `${exp.category}\n${treatmentLabel}`,
              `${scopeTag} ${exp.notes}${exp.voidReason ? `\nAlasan batal: ${exp.voidReason}` : ""}`,
              exp.paymentMethod ? PAYMENT_LABELS[exp.paymentMethod] : "-",
              formatRupiah(exp.amount),
              exp.status === "VOID" ? "Batal" : "Aktif",
            ];
          })
        : [
            [
              "-",
              "-",
              "-",
              "Tidak ada catatan pengeluaran pada periode ini",
              "-",
              "Rp 0",
              "-",
            ],
          ],
    ),
    foot: [
      [
        "",
        "TOTAL AKTIF",
        "",
        `${s.activeExpenseCount} nota aktif`,
        "",
        formatRupiah(s.totalExpense),
        s.voidExpenseCount > 0 ? `${s.voidExpenseCount} Batal` : "",
      ],
    ],
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      1: { cellWidth: 23 },
      2: { cellWidth: 34 },
      3: { cellWidth: "auto" },
      4: { cellWidth: 14 },
      5: { halign: "right", cellWidth: 25 },
      6: { halign: "center", cellWidth: 13 },
    },
    didParseCell(data) {
      if (
        data.section === "body" &&
        report.expenseRows[data.row.index]?.status === "VOID"
      ) {
        data.cell.styles.fillColor = DANGER_BG;
        data.cell.styles.textColor = DANGER;
        data.cell.styles.fontStyle = "italic";
      }
    },
  });

  y = getLastTableY(y) + 8;

  // =========================================================================
  // 8. CATATAN ATAS LAPORAN KEUANGAN (CaLK) & PENGESAHAN 3 KOLOM
  // =========================================================================
  const notesList = [
    "1. Dasar Penyusunan: Laporan disusun mengacu pada praktik pelaporan keuangan UMKM (SAK EMKM sederhana) dalam mata uang Rupiah Indonesia (IDR) dan zona waktu Waktu Indonesia Barat (WIB).",
    "2. Pemisahan Laba Rugi & Arus Kas: Estimasi Laba Usaha hanya memperhitungkan Pendapatan Usaha, Estimasi HPP item terjual, dan Beban Operasional. Pembelian Bahan Baku & Kemasan, Setoran Modal, serta Prive Pemilik disajikan pada Laporan Arus Kas agar tidak terjadi penghitungan ganda terhadap HPP.",
    "3. Kebijakan Audit Transaksi Batal (Void): Seluruh transaksi berstatus Batal disimpan demi jejak audit permanen dan dikecualikan dari seluruh penghitungan saldo.",
    ...(s.unclassifiedExpense > 0
      ? [
          `4. Perhatian Klasifikasi: Terdapat pengeluaran sebesar ${formatRupiah(s.unclassifiedExpense)} yang belum memiliki klasifikasi akuntansi pada Master Kategori Pengeluaran. Lengkapi klasifikasi agar pemisahan Laba Usaha dan Arus Kas semakin presisi.`,
        ]
      : []),
  ];

  const notesHeight = 8 + notesList.length * 7.8;
  y = ensureSpace(y, notesHeight + 34);

  doc.setFillColor(...SUBTLE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(marginX, y, contentWidth, notesHeight, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.setTextColor(...INK);
  doc.text("Catatan atas Laporan Keuangan (CaLK):", marginX + 3, y + 5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.1);
  doc.setTextColor(...MUTED);
  let noteY = y + 9.2;
  for (const line of notesList) {
    const wrapped = doc.splitTextToSize(sanitizePdfText(line), contentWidth - 6);
    doc.text(wrapped, marginX + 3, noteY);
    noteY += wrapped.length * 3.3 + 1.2;
  }

  y += notesHeight + 9;

  // Blok pengesahan 3 kolom (Disiapkan, Diperiksa, Disetujui)
  const sigBoxW = 50;
  const sigGap = (contentWidth - sigBoxW * 3) / 2;
  const sigPositions = [
    { x: marginX, role: "Disiapkan oleh,", signer: report.preparedBy },
    { x: marginX + sigBoxW + sigGap, role: "Diperiksa oleh,", signer: "Bagian Keuangan / Akuntan" },
    { x: marginX + (sigBoxW + sigGap) * 2, role: "Disetujui oleh,", signer: "Owner - Adis Kirani Bakery" },
  ];

  sigPositions.forEach((sig) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...MUTED);
    doc.text(sig.role, sig.x, y);

    doc.setDrawColor(...BORDER);
    doc.line(sig.x, y + 14, sig.x + sigBoxW, y + 14);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.9);
    doc.setTextColor(...INK);
    doc.text(sanitizePdfText(sig.signer), sig.x, y + 18.2);
  });

  // Running footer & nomor halaman di setiap lembar
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    doc.setTextColor(...MUTED);
    doc.text(
      sanitizePdfText(
        `Adis Kirani Bakery | ${report.period.typeLabel} (${report.period.reportCode})`,
      ),
      marginX,
      pageHeight - 7.5,
    );
    doc.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 7.5,
      { align: "right" },
    );
  }

  doc.save(`${report.period.fileSlug}.pdf`);
}
