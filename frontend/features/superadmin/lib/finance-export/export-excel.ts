import type ExcelJSType from "exceljs";
import { PAYMENT_LABELS } from "@/features/spg/lib/format-spg";
import {
  REPORT_CHANNEL_LABELS,
  formatDateIdShort,
  type FinanceReportData,
} from "./report-builder";

const MAROON_ARGB = "FF9A1D22";
const CREAM_ARGB = "FFFFFBE6";
const BUTTER_ARGB = "FFFFF4B3";
const SUBTLE_ARGB = "FFF7F5F0";
const WHITE_ARGB = "FFFFFFFF";
const INK_ARGB = "FF1F1C18";
const MUTED_ARGB = "FF525252";
const SUCCESS_ARGB = "FF1F6F4A";
const DANGER_ARGB = "FFB42318";
const DANGER_BG_ARGB = "FFFDF2F2";
const BORDER_ARGB = "FFD6D0C4";

const IDR_NUM_FMT = '"Rp "#,##0;-"Rp "#,##0;"Rp "0';
const PCT_NUM_FMT = "0.0%";
const INT_NUM_FMT = "#,##0";

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Menghasilkan workbook Microsoft Excel (.xlsx) profesional 5 worksheet
 * lengkap dengan styling kop AK Bakery, format mata uang Rupiah, frozen header,
 * auto-filter, dan penandaan audit-safe untuk transaksi Void.
 */
export async function exportFinanceReportExcel(
  report: FinanceReportData,
): Promise<void> {
  const mod = (await import(
    // @ts-expect-error Bundle browser murni ExcelJS tanpa dependensi Node.js (rimraf/archiver)
    "exceljs/dist/exceljs.bare.min.js"
  )) as { default?: typeof ExcelJSType } & Partial<typeof ExcelJSType>;

  const ExcelJS = mod.default?.Workbook
    ? mod.default
    : mod.Workbook
      ? (mod as typeof ExcelJSType)
      : (globalThis as unknown as { ExcelJS?: typeof ExcelJSType }).ExcelJS;

  if (!ExcelJS?.Workbook) {
    throw new Error("Gagal memuat modul ekspor Excel di browser.");
  }

  const wb = new ExcelJS.Workbook();

  wb.creator = `${report.preparedBy} — AK Bakery`;
  wb.created = new Date();
  wb.subject = report.period.typeLabel;
  wb.title = `${report.period.typeLabel} — ${report.period.displayLabel}`;

  const thinBorder = {
    top: { style: "thin" as const, color: { argb: BORDER_ARGB } },
    left: { style: "thin" as const, color: { argb: BORDER_ARGB } },
    bottom: { style: "thin" as const, color: { argb: BORDER_ARGB } },
    right: { style: "thin" as const, color: { argb: BORDER_ARGB } },
  };

  function addBrandHeader(
    ws: import("exceljs").Worksheet,
    sheetTitle: string,
    colSpan: number,
  ) {
    ws.mergeCells(1, 1, 1, colSpan);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = `ADIS KIRANI BAKERY (AK BAKERY) — ${sheetTitle.toUpperCase()}`;
    titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: CREAM_ARGB } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MAROON_ARGB } };
    titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 28;

    ws.mergeCells(2, 1, 2, colSpan);
    const metaCell = ws.getCell(2, 1);
    metaCell.value = `Periode: ${report.period.displayLabel}  |  Kode: ${report.period.reportCode}  |  Disiapkan: ${report.preparedBy}  |  Dicetak: ${report.generatedAtWib}`;
    metaCell.font = { name: "Calibri", size: 9.5, italic: true, color: { argb: MUTED_ARGB } };
    metaCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CREAM_ARGB } };
    metaCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 20;

    ws.addRow([]);
  }

  function styleTableHeader(row: import("exceljs").Row) {
    row.height = 23;
    row.eachCell((cell) => {
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: CREAM_ARGB } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MAROON_ARGB } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = thinBorder;
    });
  }

  function styleSubHeading(
    ws: import("exceljs").Worksheet,
    text: string,
    colSpan: number,
  ) {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, colSpan);
    row.height = 22;
    const cell = row.getCell(1);
    cell.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: MAROON_ARGB } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BUTTER_ARGB } };
    cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    cell.border = thinBorder;
  }

  function styleDataRow(
    row: import("exceljs").Row,
    opts?: {
      zebra?: boolean;
      bold?: boolean;
      fillArgb?: string;
      textArgb?: string;
      italic?: boolean;
    },
  ) {
    row.height = 20;
    const fillArgb =
      opts?.fillArgb ?? (opts?.zebra ? SUBTLE_ARGB : WHITE_ARGB);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = {
        name: "Calibri",
        size: 10,
        bold: opts?.bold ?? false,
        italic: opts?.italic ?? false,
        color: { argb: opts?.textArgb ?? INK_ARGB },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: fillArgb },
      };
      cell.border = thinBorder;
      cell.alignment = {
        ...cell.alignment,
        vertical: "middle",
      };
    });
  }

  // =========================================================================
  // SHEET 1: RINGKASAN LABA RUGI & ARUS KAS
  // =========================================================================
  const wsSummary = wb.addWorksheet("Ringkasan Laba Rugi", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1 },
  });
  wsSummary.columns = [
    { width: 38 },
    { width: 22 },
    { width: 16 },
    { width: 34 },
  ];
  addBrandHeader(wsSummary, report.period.typeLabel, 4);

  styleSubHeading(wsSummary, "A. Ringkasan Laba Rugi & Arus Kas (Transaksi Aktif / Posted)", 4);
  const pnlHead = wsSummary.addRow(["Pos Keuangan", "Nominal (Rp)", "Rasio / Margin", "Keterangan"]);
  styleTableHeader(pnlHead);

  const s = report.summary;
  const pnlLines: Array<{
    label: string;
    amount: number;
    pct: number | null;
    note: string;
    bold?: boolean;
    fill?: string;
    color?: string;
  }> = [
    {
      label: "Pendapatan Penjualan (Produk & Snack Box)",
      amount: s.salesRevenue,
      pct: s.operatingRevenue > 0 ? s.salesRevenue / s.operatingRevenue : null,
      note: `${s.activeSalesCount} transaksi aktif (${s.totalItemsSold} item terjual)`,
    },
    {
      label: "Pendapatan Lain-Lain (Non-Penjualan)",
      amount: s.otherRevenue,
      pct: s.operatingRevenue > 0 ? s.otherRevenue / s.operatingRevenue : null,
      note: "Pemasukan operasional non-penjualan (OTHER_REVENUE)",
    },
    ...(s.capitalInflow > 0
      ? [
          {
            label: "Setoran Modal Owner (Kas Masuk Non-Usaha)",
            amount: s.capitalInflow,
            pct: s.totalIncome > 0 ? s.capitalInflow / s.totalIncome : null,
            note: "Masuk Arus Kas Bersih, tidak dihitung sebagai Laba Usaha (CAPITAL)",
          },
        ]
      : []),
    {
      label: "Total Kas Masuk (Pemasukan Bruto)",
      amount: s.totalIncome,
      pct: s.totalIncome > 0 ? 1 : null,
      note: "Akumulasi seluruh kas masuk berstatus Aktif",
      bold: true,
      fill: CREAM_ARGB,
    },
    {
      label: "(-) Estimasi HPP (Harga Pokok Penjualan)",
      amount: -s.estimatedHpp,
      pct: s.salesRevenue > 0 ? s.estimatedHpp / s.salesRevenue : null,
      note: "Estimasi biaya pokok atas item terjual",
    },
    {
      label: "Estimasi Laba Kotor (Gross Profit)",
      amount: s.grossProfit,
      pct: s.salesRevenue > 0 ? s.grossMarginPct / 100 : null,
      note: "Pendapatan Penjualan dikurangi Estimasi HPP",
      bold: true,
      fill: SUBTLE_ARGB,
      color: s.grossProfit >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
    },
    {
      label: "(-) Beban Operasional (OPERATING_EXPENSE)",
      amount: -s.operatingExpense,
      pct: s.operatingRevenue > 0 ? s.operatingExpense / s.operatingRevenue : null,
      note: "Biaya operasional (bebas hitung ganda belanja bahan baku/COGS)",
    },
    {
      label: "Estimasi Laba Usaha (Operating Profit)",
      amount: s.operatingProfit,
      pct: s.operatingRevenue > 0 ? s.operatingMarginPct / 100 : null,
      note: "Laba Kotor + Pendapatan Lain dikurangi Beban Operasional",
      bold: true,
      fill: BUTTER_ARGB,
      color: s.operatingProfit >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
    },
    {
      label: "Belanja Bahan / Kemasan (COGS_PURCHASE)",
      amount: -s.cogsPurchaseExpense,
      pct: s.totalExpense > 0 ? s.cogsPurchaseExpense / s.totalExpense : null,
      note: "Tercermin di Arus Kas (sudah diwakili HPP pada Laba Usaha)",
    },
    ...(s.ownerDrawExpense + s.unclassifiedExpense > 0
      ? [
          {
            label: "Prive / Kas Kecil & Biaya Lain Non-Operasional",
            amount: -(s.ownerDrawExpense + s.unclassifiedExpense),
            pct:
              s.totalExpense > 0
                ? (s.ownerDrawExpense + s.unclassifiedExpense) / s.totalExpense
                : null,
            note: "OWNER_DRAW_OR_PETTY_CASH / UNCLASSIFIED (memengaruhi Arus Kas)",
          },
        ]
      : []),
    {
      label: "Total Kas Keluar (Seluruh Pengeluaran Aktif)",
      amount: -s.totalExpense,
      pct: s.totalIncome > 0 ? s.totalExpense / s.totalIncome : null,
      note: `${s.activeExpenseCount} nota pengeluaran berstatus Aktif`,
      bold: true,
      fill: SUBTLE_ARGB,
    },
    {
      label: "Arus Kas Bersih (Net Cashflow)",
      amount: s.netCashflow,
      pct: s.totalIncome > 0 ? s.netCashflow / s.totalIncome : null,
      note: "Total Kas Masuk dikurangi Total Kas Keluar",
      bold: true,
      fill: CREAM_ARGB,
      color: s.netCashflow >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
    },
  ];

  pnlLines.forEach((line, idx) => {
    const row = wsSummary.addRow([line.label, line.amount, line.pct, line.note]);
    styleDataRow(row, {
      zebra: idx % 2 === 1,
      bold: line.bold,
      fillArgb: line.fill,
      textArgb: line.color,
    });
    row.getCell(2).numFmt = IDR_NUM_FMT;
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    if (line.pct !== null) {
      row.getCell(3).numFmt = PCT_NUM_FMT;
      row.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    } else {
      row.getCell(3).value = "–";
      row.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
    }
  });

  wsSummary.addRow([]);
  styleSubHeading(wsSummary, "B. Ringkasan Volume & Catatan Audit (Void)", 4);
  const auditHead = wsSummary.addRow(["Indikator", "Jumlah", "Nilai Nominal", "Catatan"]);
  styleTableHeader(auditHead);

  const auditRows: Array<[string, number, number | null, string]> = [
    ["Transaksi Penjualan Aktif", s.activeSalesCount, s.salesRevenue, "Tercatat dari seluruh kanal aktif"],
    ["Total Volume Produk / Box Terjual", s.totalItemsSold, null, "Total kuantitas pcs / paket box"],
    ["Nota Pengeluaran Operasional Aktif", s.activeExpenseCount, s.totalExpense, "Seluruh biaya operasional berstatus Posted"],
    ["Transaksi Pemasukan Dibatalkan (Void)", s.voidIncomeCount, s.voidIncomeAmount, "Tidak dihitung ke dalam omzet & arus kas"],
    ["Nota Pengeluaran Dibatalkan (Void)", s.voidExpenseCount, s.voidExpenseAmount, "Tidak dihitung ke dalam total biaya"],
  ];

  auditRows.forEach((item, idx) => {
    const row = wsSummary.addRow([item[0], item[1], item[2] ?? "–", item[3]]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    if (typeof item[2] === "number") {
      row.getCell(3).numFmt = IDR_NUM_FMT;
      row.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    } else {
      row.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
    }
  });

  wsSummary.addRow([]);
  const noteRow = wsSummary.addRow([
    "Catatan: Laporan ini dihasilkan otomatis oleh sistem keuangan AK Bakery. Transaksi berstatus VOID disimpan demi jejak audit dan dikecualikan dari seluruh perhitungan laba rugi dan arus kas.",
  ]);
  wsSummary.mergeCells(noteRow.number, 1, noteRow.number, 4);
  noteRow.getCell(1).font = { name: "Calibri", size: 9, italic: true, color: { argb: MUTED_ARGB } };

  // =========================================================================
  // SHEET 2: REKAP PERIODIK (HARIAN / BULANAN)
  // =========================================================================
  const wsPeriodic = wb.addWorksheet("Rekap Periodik", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1 },
    views: [{ state: "frozen", ySplit: 4 }],
  });
  wsPeriodic.columns = [
    { width: 22 },
    { width: 14 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 22 },
  ];
  addBrandHeader(
    wsPeriodic,
    `Rekap ${report.periodicGranularity === "MONTHLY" ? "Bulanan" : "Harian"}`,
    7,
  );
  const perHead = wsPeriodic.addRow([
    report.periodicGranularity === "MONTHLY" ? "Bulan" : "Tanggal",
    "Jml Transaksi",
    "Pemasukan (Rp)",
    "Est. HPP (Rp)",
    "Pengeluaran (Rp)",
    "Arus Kas Bersih (Rp)",
    "Est. Laba Usaha (Rp)",
  ]);
  styleTableHeader(perHead);

  report.periodicSeries.forEach((p, idx) => {
    const row = wsPeriodic.addRow([
      p.label,
      p.txCount,
      p.income,
      p.hpp,
      p.expense,
      p.netCashflow,
      p.operatingProfit,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    for (let c = 3; c <= 7; c += 1) {
      row.getCell(c).numFmt = IDR_NUM_FMT;
      row.getCell(c).alignment = { horizontal: "right", vertical: "middle" };
    }
  });

  const perTotal = wsPeriodic.addRow([
    "TOTAL PERIODE",
    report.periodicSeries.reduce((sum, p) => sum + p.txCount, 0),
    s.totalIncome,
    s.estimatedHpp,
    s.totalExpense,
    s.netCashflow,
    s.operatingProfit,
  ]);
  styleDataRow(perTotal, { bold: true, fillArgb: BUTTER_ARGB });
  perTotal.getCell(2).numFmt = INT_NUM_FMT;
  perTotal.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
  for (let c = 3; c <= 7; c += 1) {
    perTotal.getCell(c).numFmt = IDR_NUM_FMT;
    perTotal.getCell(c).alignment = { horizontal: "right", vertical: "middle" };
  }

  // =========================================================================
  // SHEET 3: ANALISIS KANAL, METODE BAYAR, & BIAYA
  // =========================================================================
  const wsAnalysis = wb.addWorksheet("Analisis Kanal & Biaya", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1 },
  });
  wsAnalysis.columns = [
    { width: 28 },
    { width: 14 },
    { width: 14 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 14 },
  ];
  addBrandHeader(wsAnalysis, "Analisis Kanal, Pembayaran, & Pengeluaran", 7);

  styleSubHeading(wsAnalysis, "1. Pemasukan per Kanal Penjualan", 7);
  styleTableHeader(
    wsAnalysis.addRow([
      "Kanal Penjualan",
      "Transaksi",
      "Total Qty",
      "Omzet (Rp)",
      "Est. HPP (Rp)",
      "Est. Laba Kotor (Rp)",
      "Porsi Omzet",
    ]),
  );
  report.byChannel.forEach((ch, idx) => {
    const row = wsAnalysis.addRow([
      ch.label,
      ch.txCount,
      ch.totalQty,
      ch.revenue,
      ch.hpp,
      ch.grossProfit,
      ch.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(3).numFmt = INT_NUM_FMT;
    row.getCell(4).numFmt = IDR_NUM_FMT;
    row.getCell(5).numFmt = IDR_NUM_FMT;
    row.getCell(6).numFmt = IDR_NUM_FMT;
    row.getCell(7).numFmt = PCT_NUM_FMT;
    for (let c = 2; c <= 7; c += 1) {
      row.getCell(c).alignment = { horizontal: "right", vertical: "middle" };
    }
  });

  wsAnalysis.addRow([]);
  styleSubHeading(wsAnalysis, "2. Pemasukan per Metode Pembayaran", 7);
  styleTableHeader(
    wsAnalysis.addRow(["Metode Pembayaran", "Transaksi", "", "Nominal (Rp)", "", "", "Porsi"]),
  );
  report.byPaymentMethod.forEach((pm, idx) => {
    const row = wsAnalysis.addRow([
      pm.label,
      pm.txCount,
      "",
      pm.amount,
      "",
      "",
      pm.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(4).numFmt = IDR_NUM_FMT;
    row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).numFmt = PCT_NUM_FMT;
    row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  });

  wsAnalysis.addRow([]);
  styleSubHeading(wsAnalysis, "3. Pengeluaran per Kategori Biaya", 7);
  styleTableHeader(
    wsAnalysis.addRow(["Kategori Pengeluaran", "Jml Nota", "", "Nominal (Rp)", "", "", "Porsi"]),
  );
  report.byExpenseCategory.forEach((ec, idx) => {
    const row = wsAnalysis.addRow([
      ec.category,
      ec.txCount,
      "",
      ec.amount,
      "",
      "",
      ec.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(4).numFmt = IDR_NUM_FMT;
    row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).numFmt = PCT_NUM_FMT;
    row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  });

  wsAnalysis.addRow([]);
  styleSubHeading(wsAnalysis, "4. Pengeluaran per Cakupan Biaya", 7);
  styleTableHeader(
    wsAnalysis.addRow(["Cakupan Biaya", "Jml Nota", "", "Nominal (Rp)", "", "", "Porsi"]),
  );
  report.byExpenseScope.forEach((sc, idx) => {
    const row = wsAnalysis.addRow([
      sc.label,
      sc.txCount,
      "",
      sc.amount,
      "",
      "",
      sc.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(4).numFmt = IDR_NUM_FMT;
    row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).numFmt = PCT_NUM_FMT;
    row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  });

  // =========================================================================
  // SHEET 4: BUKU BESAR PEMASUKAN & PENJUALAN
  // =========================================================================
  const wsIncome = wb.addWorksheet("Buku Besar Pemasukan", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1 },
    views: [{ state: "frozen", ySplit: 4 }],
  });
  wsIncome.columns = [
    { width: 6 },
    { width: 16 },
    { width: 10 },
    { width: 15 },
    { width: 20 },
    { width: 28 },
    { width: 38 },
    { width: 9 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 22 },
  ];
  addBrandHeader(wsIncome, "Buku Besar Pemasukan & Penjualan", 13);
  const incHead = wsIncome.addRow([
    "No",
    "Tanggal",
    "Jam WIB",
    "Jenis",
    "Kanal",
    "Referensi / Cabang / Event",
    "Rincian Item",
    "Qty",
    "Metode",
    "Est. HPP (Rp)",
    "Nominal (Rp)",
    "Dicatat Oleh",
    "Status / Alasan Void",
  ]);
  styleTableHeader(incHead);
  wsIncome.autoFilter = { from: "A4", to: "M4" };

  report.incomeRows.forEach((inc, idx) => {
    const isVoid = inc.status === "VOID";
    const row = wsIncome.addRow([
      idx + 1,
      formatDateIdShort(inc.dateKey),
      inc.recordedAt.slice(11, 16),
      inc.kind === "SALE" ? "Penjualan" : "Non-Penjualan",
      REPORT_CHANNEL_LABELS[inc.channel],
      inc.referenceLabel,
      inc.itemsSummary,
      inc.quantity,
      PAYMENT_LABELS[inc.paymentMethod],
      inc.estimatedHppTotal,
      inc.totalAmount,
      inc.recordedBy,
      isVoid ? `VOID: ${inc.voidReason ?? "Dibatalkan"}` : "Aktif",
    ]);
    styleDataRow(row, {
      zebra: idx % 2 === 1,
      fillArgb: isVoid ? DANGER_BG_ARGB : undefined,
      textArgb: isVoid ? DANGER_ARGB : undefined,
      italic: isVoid,
    });
    row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(8).numFmt = INT_NUM_FMT;
    row.getCell(8).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(10).numFmt = IDR_NUM_FMT;
    row.getCell(10).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(11).numFmt = IDR_NUM_FMT;
    row.getCell(11).alignment = { horizontal: "right", vertical: "middle" };
  });

  const incTotal = wsIncome.addRow([
    "",
    "TOTAL AKTIF",
    "",
    "",
    "",
    `${s.activeSalesCount + s.activeNonSaleCount} transaksi aktif`,
    "",
    s.totalItemsSold,
    "",
    s.estimatedHpp,
    s.totalIncome,
    "",
    s.voidIncomeCount > 0 ? `${s.voidIncomeCount} Void dikecualikan` : "",
  ]);
  styleDataRow(incTotal, { bold: true, fillArgb: BUTTER_ARGB });
  incTotal.getCell(8).numFmt = INT_NUM_FMT;
  incTotal.getCell(8).alignment = { horizontal: "right", vertical: "middle" };
  incTotal.getCell(10).numFmt = IDR_NUM_FMT;
  incTotal.getCell(10).alignment = { horizontal: "right", vertical: "middle" };
  incTotal.getCell(11).numFmt = IDR_NUM_FMT;
  incTotal.getCell(11).alignment = { horizontal: "right", vertical: "middle" };

  // =========================================================================
  // SHEET 5: BUKU BESAR PENGELUARAN OPERASIONAL
  // =========================================================================
  const wsExpense = wb.addWorksheet("Buku Besar Pengeluaran", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1 },
    views: [{ state: "frozen", ySplit: 4 }],
  });
  wsExpense.columns = [
    { width: 6 },
    { width: 16 },
    { width: 10 },
    { width: 22 },
    { width: 26 },
    { width: 42 },
    { width: 18 },
    { width: 18 },
    { width: 24 },
  ];
  addBrandHeader(wsExpense, "Buku Besar Pengeluaran Operasional", 9);
  const expHead = wsExpense.addRow([
    "No",
    "Tanggal",
    "Jam WIB",
    "Kategori",
    "Cakupan Biaya",
    "Keterangan",
    "Nominal (Rp)",
    "Dicatat Oleh",
    "Status / Alasan Void",
  ]);
  styleTableHeader(expHead);
  wsExpense.autoFilter = { from: "A4", to: "I4" };

  report.expenseRows.forEach((exp, idx) => {
    const isVoid = exp.status === "VOID";
    const scopeLabel = exp.eventName
      ? `Event: ${exp.eventName}`
      : exp.branchName
        ? `Transmart: ${exp.branchName}`
        : "Umum (Central Kitchen)";
    const row = wsExpense.addRow([
      idx + 1,
      formatDateIdShort(exp.dateKey),
      exp.recordedAt.slice(11, 16),
      exp.category,
      scopeLabel,
      exp.notes,
      exp.amount,
      exp.recordedBy,
      isVoid ? `VOID: ${exp.voidReason ?? "Dibatalkan"}` : "Aktif",
    ]);
    styleDataRow(row, {
      zebra: idx % 2 === 1,
      fillArgb: isVoid ? DANGER_BG_ARGB : undefined,
      textArgb: isVoid ? DANGER_ARGB : undefined,
      italic: isVoid,
    });
    row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(7).numFmt = IDR_NUM_FMT;
    row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  });

  const expTotal = wsExpense.addRow([
    "",
    "TOTAL AKTIF",
    "",
    "",
    `${s.activeExpenseCount} nota aktif`,
    "",
    s.totalExpense,
    "",
    s.voidExpenseCount > 0 ? `${s.voidExpenseCount} Void dikecualikan` : "",
  ]);
  styleDataRow(expTotal, { bold: true, fillArgb: BUTTER_ARGB });
  expTotal.getCell(7).numFmt = IDR_NUM_FMT;
  expTotal.getCell(7).alignment = { horizontal: "right", vertical: "middle" };

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, `${report.period.fileSlug}.xlsx`);
}
