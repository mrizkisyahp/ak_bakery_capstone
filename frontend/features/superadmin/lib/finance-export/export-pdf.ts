import { BRAND_LOGO_MARK_SRC } from "@/components/ui/brand-logo";
import { siteConfig } from "@/config/site";
import { PAYMENT_LABELS } from "@/features/spg/lib/format-spg";
import { formatRupiah } from "@/lib/format";
import {
  REPORT_CHANNEL_LABELS,
  formatDateIdShort,
  type FinanceReportData,
} from "./report-builder";

const MAROON: [number, number, number] = [154, 29, 34];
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

function fmtSignedRp(value: number): string {
  if (value < 0) return `-${formatRupiah(Math.abs(value))}`;
  return formatRupiah(value);
}

/**
 * Menormalkan karakter Unicode non-WinAnsi (seperti tanda minus matematika U+2212,
 * em-dash, tanda kutip kurva, atau emoji) agar font bawaan jsPDF (Helvetica) selalu
 * merender spasi huruf secara normal dan tidak keluar dari batas tabel.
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

/**
 * Mengonversi emblem logo AK Bakery (WebP) ke PNG Data URL via canvas
 * agar dapat disematkan dengan tajam ke dalam kop PDF jsPDF.
 */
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
 * Menghasilkan dokumen PDF laporan keuangan A4 profesional bergaya editorial AK Bakery:
 * - Kop resmi + logo AK Bakery + metadata periode & kode dokumen
 * - 4 Kartu KPI Eksekutif
 * - Laporan Laba Rugi & Arus Kas (P&L)
 * - Rekap Periodik (Harian / Bulanan Jan–Des)
 * - Rincian Pemasukan per Kanal & Metode Pembayaran
 * - Rincian Pengeluaran per Kategori & Cakupan Biaya
 * - Buku Besar Pemasukan & Buku Besar Pengeluaran lengkap (auto-paginated + repeating headers)
 * - Catatan Akuntansi, Blok Tanda Tangan Pengesahan, & Nomor Halaman di setiap lembar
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

  function drawSectionHeading(title: string, y: number): number {
    const safeY = ensureSpace(y, 16);
    doc.setFillColor(...MAROON);
    doc.rect(marginX, safeY, 2.2, 5.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text(title, marginX + 4.5, safeY + 4.2);
    return safeY + 8;
  }

  // =========================================================================
  // 1. KOP LAPORAN RESMI AK BAKERY
  // =========================================================================
  doc.setFillColor(...MAROON);
  doc.rect(0, 0, pageWidth, 31, "F");

  let textStartX = marginX;
  if (logoPng) {
    doc.setFillColor(...CREAM);
    doc.circle(marginX + 8.5, 15.5, 8.5, "F");
    doc.addImage(logoPng, "PNG", marginX + 1.2, 8.2, 14.6, 14.6);
    textStartX = marginX + 21;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...CREAM);
  doc.text("ADIS KIRANI BAKERY", textStartX, 12.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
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
  doc.text(sanitizePdfText(report.period.typeLabel.toUpperCase()), textStartX, 24.5);

  // Meta kanan di dalam kop
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...CREAM);
  doc.text(sanitizePdfText(`Kode: ${report.period.reportCode}`), pageWidth - marginX, 12, {
    align: "right",
  });
  doc.text(sanitizePdfText(`Dicetak: ${report.generatedAtWib}`), pageWidth - marginX, 17.5, {
    align: "right",
  });
  doc.text(sanitizePdfText(`Disiapkan: ${report.preparedBy}`), pageWidth - marginX, 23, {
    align: "right",
  });

  // Bar periode di bawah kop
  doc.setFillColor(...CREAM);
  doc.rect(0, 31, pageWidth, 9, "F");
  doc.setDrawColor(...BORDER);
  doc.line(0, 40, pageWidth, 40);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(
    sanitizePdfText(`Periode Laporan: ${report.period.displayLabel}`),
    marginX,
    36.8,
  );
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...MUTED);
  doc.text(
    report.includeVoided
      ? "Lampiran Void: Disertakan (tidak dihitung ke total)"
      : "Filter Status: Hanya Transaksi Aktif (Posted)",
    pageWidth - marginX,
    36.8,
    { align: "right" },
  );

  let y = 45;

  // =========================================================================
  // 2. 4 KARTU KPI EKSEKUTIF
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
      label: "TOTAL PEMASUKAN",
      value: formatRupiah(s.totalIncome),
      sub: `${s.activeSalesCount + s.activeNonSaleCount} trx | ${s.totalItemsSold} item`,
      valueColor: MAROON,
      accentBg: CREAM,
    },
    {
      label: "TOTAL PENGELUARAN",
      value: formatRupiah(s.totalExpense),
      sub: `${s.activeExpenseCount} nota operasional`,
      valueColor: INK,
    },
    {
      label: "ARUS KAS BERSIH",
      value: fmtSignedRp(s.netCashflow),
      sub: "Kas masuk - kas keluar",
      valueColor: s.netCashflow >= 0 ? SUCCESS : DANGER,
    },
    {
      label: "EST. LABA USAHA",
      value: fmtSignedRp(s.operatingProfit),
      sub: `Margin ${fmtPct(s.operatingMarginPct)}`,
      valueColor: s.operatingProfit >= 0 ? SUCCESS : DANGER,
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
    doc.setFontSize(9.6);
    doc.setTextColor(...card.valueColor);
    doc.text(card.value, cx + 2.8, y + 11.8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    doc.text(card.sub, cx + 2.8, y + 16.8);
  });

  y += cardH + 7;

  // =========================================================================
  // 3. TABEL LABA RUGI & ARUS KAS (P&L)
  // =========================================================================
  y = drawSectionHeading("1. Ringkasan Laba Rugi & Arus Kas", y);

  const pnlRowsMeta: Array<{
    cells: [string, string, string, string];
    highlight?: "cream" | "butter" | "subtle";
    amountTone?: "gross" | "operating" | "cashflow";
  }> = [
    {
      cells: [
        "Pendapatan Penjualan (Produk & Snack Box)",
        formatRupiah(s.salesRevenue),
        s.operatingRevenue > 0
          ? fmtPct((s.salesRevenue / s.operatingRevenue) * 100)
          : "-",
        `${s.activeSalesCount} transaksi aktif (${s.totalItemsSold} pcs/box)`,
      ],
    },
    {
      cells: [
        "Pendapatan Lain-Lain (Non-Penjualan)",
        formatRupiah(s.otherRevenue),
        s.operatingRevenue > 0
          ? fmtPct((s.otherRevenue / s.operatingRevenue) * 100)
          : "-",
        "Pemasukan usaha non-penjualan (OTHER_REVENUE)",
      ],
    },
    ...(s.capitalInflow > 0
      ? [
          {
            cells: [
              "Setoran Modal Owner (Non-Usaha)",
              formatRupiah(s.capitalInflow),
              s.totalIncome > 0
                ? fmtPct((s.capitalInflow / s.totalIncome) * 100)
                : "-",
              "Masuk Arus Kas, tidak dihitung sebagai Laba Usaha",
            ] as [string, string, string, string],
          },
        ]
      : []),
    {
      cells: [
        "Total Kas Masuk (Pemasukan Bruto)",
        formatRupiah(s.totalIncome),
        s.totalIncome > 0 ? "100,0%" : "-",
        "Total seluruh pemasukan berstatus Aktif",
      ],
      highlight: "cream",
    },
    {
      cells: [
        "(-) Estimasi HPP (Harga Pokok Penjualan)",
        fmtSignedRp(-s.estimatedHpp),
        s.salesRevenue > 0
          ? fmtPct((s.estimatedHpp / s.salesRevenue) * 100)
          : "-",
        "Estimasi biaya pokok atas item terjual",
      ],
    },
    {
      cells: [
        "Estimasi Laba Kotor (Gross Profit)",
        fmtSignedRp(s.grossProfit),
        fmtPct(s.grossMarginPct),
        "Pendapatan Penjualan dikurangi Estimasi HPP",
      ],
      highlight: "subtle",
      amountTone: "gross",
    },
    {
      cells: [
        "(-) Beban Operasional (OPERATING_EXPENSE)",
        fmtSignedRp(-s.operatingExpense),
        s.operatingRevenue > 0
          ? fmtPct((s.operatingExpense / s.operatingRevenue) * 100)
          : "-",
        "Biaya operasional murni (bebas hitung ganda COGS)",
      ],
    },
    {
      cells: [
        "Estimasi Laba Usaha (Operating Profit)",
        fmtSignedRp(s.operatingProfit),
        fmtPct(s.operatingMarginPct),
        "Laba Kotor + Pendapatan Lain dikurangi Beban Operasional",
      ],
      highlight: "butter",
      amountTone: "operating",
    },
    {
      cells: [
        "Belanja Bahan & Kemasan (COGS_PURCHASE)",
        fmtSignedRp(-s.cogsPurchaseExpense),
        s.totalExpense > 0
          ? fmtPct((s.cogsPurchaseExpense / s.totalExpense) * 100)
          : "-",
        "Dicatat di Arus Kas (sudah diwakili HPP pada Laba Usaha)",
      ],
    },
    ...(s.ownerDrawExpense + s.unclassifiedExpense > 0
      ? [
          {
            cells: [
              "Prive / Kas Kecil & Biaya Non-Operasional",
              fmtSignedRp(-(s.ownerDrawExpense + s.unclassifiedExpense)),
              s.totalExpense > 0
                ? fmtPct(
                    ((s.ownerDrawExpense + s.unclassifiedExpense) /
                      s.totalExpense) *
                      100,
                  )
                : "-",
              "Memengaruhi Arus Kas Bersih, bukan Laba Usaha",
            ] as [string, string, string, string],
          },
        ]
      : []),
    {
      cells: [
        "Total Kas Keluar (Seluruh Pengeluaran)",
        fmtSignedRp(-s.totalExpense),
        s.totalIncome > 0
          ? fmtPct((s.totalExpense / s.totalIncome) * 100)
          : "-",
        `${s.activeExpenseCount} nota pengeluaran berstatus Aktif`,
      ],
      highlight: "subtle",
    },
    {
      cells: [
        "Arus Kas Bersih (Net Cashflow)",
        fmtSignedRp(s.netCashflow),
        s.totalIncome > 0
          ? fmtPct((s.netCashflow / s.totalIncome) * 100)
          : "-",
        "Total Kas Masuk dikurangi Total Kas Keluar",
      ],
      highlight: "cream",
      amountTone: "cashflow",
    },
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: {
      fillColor: MAROON,
      textColor: CREAM,
      fontSize: 8.2,
      fontStyle: "bold",
    },
    bodyStyles: {
      fontSize: 8,
      textColor: INK,
      cellPadding: 2.2,
      overflow: "linebreak",
    },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [["Pos Keuangan", "Nominal (Rp)", "Rasio", "Keterangan"]],
    body: safeRows(pnlRowsMeta.map((r) => r.cells)),
    columnStyles: {
      0: { cellWidth: 62 },
      1: { halign: "right", cellWidth: 32 },
      2: { halign: "right", cellWidth: 16 },
      3: { cellWidth: contentWidth - 110 },
    },
    didParseCell(data) {
      if (data.section !== "body") return;
      const meta = pnlRowsMeta[data.row.index];
      if (!meta) return;
      if (meta.highlight) {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor =
          meta.highlight === "butter"
            ? BUTTER
            : meta.highlight === "cream"
              ? CREAM
              : SUBTLE;
      }
      if (data.column.index === 1 && meta.amountTone) {
        if (meta.amountTone === "gross") {
          data.cell.styles.textColor = s.grossProfit >= 0 ? SUCCESS : DANGER;
        } else if (meta.amountTone === "operating") {
          data.cell.styles.textColor =
            s.operatingProfit >= 0 ? SUCCESS : DANGER;
        } else if (meta.amountTone === "cashflow") {
          data.cell.styles.textColor = s.netCashflow >= 0 ? SUCCESS : DANGER;
        }
      }
    },
  });

  y = getLastTableY(y) + 7;

  // =========================================================================
  // 4. REKAP PERIODIK (HARIAN / BULANAN)
  // =========================================================================
  if (report.periodicSeries.length > 0) {
    y = drawSectionHeading(
      `2. Rekap ${report.periodicGranularity === "MONTHLY" ? "Bulanan" : "Harian"} Periode Laporan`,
      y,
    );

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: "grid",
      headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.8 },
      bodyStyles: { fontSize: 7.8, textColor: INK, cellPadding: 2 },
      footStyles: {
        fillColor: BUTTER,
        textColor: INK,
        fontStyle: "bold",
        fontSize: 8,
      },
      alternateRowStyles: { fillColor: SUBTLE },
      head: [
        [
          report.periodicGranularity === "MONTHLY" ? "Bulan" : "Tanggal",
          "Trx",
          "Pemasukan",
          "Est. HPP",
          "Pengeluaran",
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
          fmtSignedRp(p.netCashflow),
          fmtSignedRp(p.operatingProfit),
        ]),
      ),
      foot: [
        [
          "TOTAL",
          String(report.periodicSeries.reduce((sum, p) => sum + p.txCount, 0)),
          formatRupiah(s.totalIncome),
          formatRupiah(s.estimatedHpp),
          formatRupiah(s.totalExpense),
          fmtSignedRp(s.netCashflow),
          fmtSignedRp(s.operatingProfit),
        ],
      ],
      columnStyles: {
        0: { cellWidth: 32 },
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
  // 5. ANALISIS KANAL, METODE BAYAR, & KATEGORI PENGELUARAN
  // =========================================================================
  y = drawSectionHeading("3. Rincian Pemasukan per Kanal & Metode Pembayaran", y);

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.8 },
    bodyStyles: { fontSize: 7.8, textColor: INK, cellPadding: 2 },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [["Kanal Penjualan", "Trx", "Qty", "Omzet (Rp)", "Est. HPP", "Laba Kotor", "Porsi"]],
    body: safeRows(
      report.byChannel.length > 0
        ? report.byChannel.map((ch) => [
            ch.label,
            String(ch.txCount),
            String(ch.totalQty),
            formatRupiah(ch.revenue),
            formatRupiah(ch.hpp),
            formatRupiah(ch.grossProfit),
            fmtPct(ch.sharePct),
          ])
        : [["Belum ada pemasukan aktif pada periode ini", "-", "-", "Rp 0", "Rp 0", "Rp 0", "0,0%"]],
    ),
    columnStyles: {
      1: { halign: "right", cellWidth: 12 },
      2: { halign: "right", cellWidth: 14 },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right", cellWidth: 16 },
    },
  });

  y = getLastTableY(y) + 4;

  if (report.byPaymentMethod.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: "grid",
      headStyles: { fillColor: [53, 93, 103], textColor: CREAM, fontSize: 7.8 },
      bodyStyles: { fontSize: 7.8, textColor: INK, cellPadding: 2 },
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

  y = drawSectionHeading("4. Rincian Pengeluaran per Kategori & Cakupan Biaya", y);

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.8 },
    bodyStyles: { fontSize: 7.8, textColor: INK, cellPadding: 2 },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [["Kategori Pengeluaran", "Jumlah Nota", "Nominal (Rp)", "Porsi"]],
    body: safeRows(
      report.byExpenseCategory.length > 0
        ? report.byExpenseCategory.map((ec) => [
            ec.category,
            String(ec.txCount),
            formatRupiah(ec.amount),
            fmtPct(ec.sharePct),
          ])
        : [["Belum ada pengeluaran aktif pada periode ini", "-", "Rp 0", "0,0%"]],
    ),
    columnStyles: {
      1: { halign: "right", cellWidth: 28 },
      2: { halign: "right", cellWidth: 42 },
      3: { halign: "right", cellWidth: 22 },
    },
  });

  y = getLastTableY(y) + 4;

  if (report.byExpenseScope.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: "grid",
      headStyles: { fillColor: [53, 93, 103], textColor: CREAM, fontSize: 7.8 },
      bodyStyles: { fontSize: 7.8, textColor: INK, cellPadding: 2 },
      alternateRowStyles: { fillColor: SUBTLE },
      head: [["Cakupan Biaya Operasional", "Jumlah Nota", "Nominal (Rp)", "Porsi"]],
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
    `5. Buku Besar Pemasukan & Penjualan (${report.incomeRows.length} catatan)`,
    y,
  );

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.3 },
    bodyStyles: { fontSize: 7.2, textColor: INK, cellPadding: 1.8, overflow: "linebreak" },
    footStyles: {
      fillColor: BUTTER,
      textColor: INK,
      fontStyle: "bold",
      fontSize: 7.5,
    },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [
      ["No", "Tanggal", "Kanal", "Referensi & Rincian", "Qty", "Bayar", "Nominal (Rp)", "Status"],
    ],
    body: safeRows(
      report.incomeRows.length > 0
        ? report.incomeRows.map((inc, idx) => [
            String(idx + 1),
            `${formatDateIdShort(inc.dateKey)}\n${inc.recordedAt.slice(11, 16)} WIB`,
            REPORT_CHANNEL_LABELS[inc.channel],
            `${inc.referenceLabel}\n${inc.itemsSummary}${inc.voidReason ? `\nAlasan Void: ${inc.voidReason}` : ""}`,
            String(inc.quantity),
            PAYMENT_LABELS[inc.paymentMethod],
            formatRupiah(inc.totalAmount),
            inc.status === "VOID" ? "VOID" : "Aktif",
          ])
        : [["-", "-", "-", "Tidak ada catatan pemasukan pada periode ini", "0", "-", "Rp 0", "-"]],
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
        s.voidIncomeCount > 0 ? `${s.voidIncomeCount} Void` : "",
      ],
    ],
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      1: { cellWidth: 21 },
      2: { cellWidth: 24 },
      3: { cellWidth: "auto" },
      4: { halign: "right", cellWidth: 10 },
      5: { cellWidth: 14 },
      6: { halign: "right", cellWidth: 26 },
      7: { halign: "center", cellWidth: 14 },
    },
    didParseCell(data) {
      if (data.section === "body" && report.incomeRows[data.row.index]?.status === "VOID") {
        data.cell.styles.fillColor = DANGER_BG;
        data.cell.styles.textColor = DANGER;
        data.cell.styles.fontStyle = "italic";
      }
    },
  });

  y = getLastTableY(y) + 7;

  // =========================================================================
  // 7. BUKU BESAR PENGELUARAN OPERASIONAL (DETAIL)
  // =========================================================================
  y = drawSectionHeading(
    `6. Buku Besar Pengeluaran Operasional (${report.expenseRows.length} catatan)`,
    y,
  );

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: CREAM, fontSize: 7.3 },
    bodyStyles: { fontSize: 7.2, textColor: INK, cellPadding: 1.8, overflow: "linebreak" },
    footStyles: {
      fillColor: BUTTER,
      textColor: INK,
      fontStyle: "bold",
      fontSize: 7.5,
    },
    alternateRowStyles: { fillColor: SUBTLE },
    head: [["No", "Tanggal", "Kategori", "Cakupan & Keterangan", "Nominal (Rp)", "Status"]],
    body: safeRows(
      report.expenseRows.length > 0
        ? report.expenseRows.map((exp, idx) => {
            const scopeTag = exp.eventName
              ? `[Event: ${exp.eventName}]`
              : exp.branchName
                ? `[Transmart: ${exp.branchName}]`
                : "[Umum / Central Kitchen]";
            return [
              String(idx + 1),
              `${formatDateIdShort(exp.dateKey)}\n${exp.recordedAt.slice(11, 16)} WIB`,
              exp.category,
              `${scopeTag} ${exp.notes}${exp.voidReason ? `\nAlasan Void: ${exp.voidReason}` : ""}`,
              formatRupiah(exp.amount),
              exp.status === "VOID" ? "VOID" : "Aktif",
            ];
          })
        : [["-", "-", "-", "Tidak ada catatan pengeluaran pada periode ini", "Rp 0", "-"]],
    ),
    foot: [
      [
        "",
        "TOTAL AKTIF",
        "",
        `${s.activeExpenseCount} nota aktif`,
        formatRupiah(s.totalExpense),
        s.voidExpenseCount > 0 ? `${s.voidExpenseCount} Void` : "",
      ],
    ],
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      1: { cellWidth: 22 },
      2: { cellWidth: 32 },
      3: { cellWidth: "auto" },
      4: { halign: "right", cellWidth: 28 },
      5: { halign: "center", cellWidth: 15 },
    },
    didParseCell(data) {
      if (data.section === "body" && report.expenseRows[data.row.index]?.status === "VOID") {
        data.cell.styles.fillColor = DANGER_BG;
        data.cell.styles.textColor = DANGER;
        data.cell.styles.fontStyle = "italic";
      }
    },
  });

  y = getLastTableY(y) + 8;

  // =========================================================================
  // 8. CATATAN AKUNTANSI & BLOK PENGESAHAN
  // =========================================================================
  y = ensureSpace(y, 38);

  doc.setFillColor(...SUBTLE);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(marginX, y, contentWidth, 12.5, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...INK);
  doc.text("Catatan Akuntansi & Audit:", marginX + 3, y + 4.8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...MUTED);
  doc.text(
    "Seluruh nilai pada Ringkasan Laba Rugi dan Arus Kas hanya menghitung transaksi berstatus Aktif (Posted). Transaksi berstatus VOID tetap ditampilkan sebagai jejak audit tanpa memengaruhi omzet, HPP, maupun pengeluaran.",
    marginX + 3,
    y + 9.2,
    { maxWidth: contentWidth - 6 },
  );

  y += 18;
  const sigBoxW = 64;
  const leftSigX = marginX + 6;
  const rightSigX = pageWidth - marginX - sigBoxW - 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text("Disiapkan oleh,", leftSigX, y);
  doc.text("Disetujui oleh,", rightSigX, y);

  doc.setDrawColor(...BORDER);
  doc.line(leftSigX, y + 14, leftSigX + sigBoxW, y + 14);
  doc.line(rightSigX, y + 14, rightSigX + sigBoxW, y + 14);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...INK);
  doc.text(sanitizePdfText(report.preparedBy), leftSigX, y + 18.5);
  doc.text("Owner - Adis Kirani Bakery", rightSigX, y + 18.5);

  // Running footer & nomor halaman di setiap lembar
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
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
