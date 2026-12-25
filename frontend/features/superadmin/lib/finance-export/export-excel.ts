import type ExcelJSType from "exceljs";
import { PAYMENT_LABELS, formatWibTime } from "@/features/spg/lib/format-spg";
import {
  ACCOUNTING_EXPENSE_TREATMENT_LABELS,
  REPORT_CHANNEL_LABELS,
  formatDateIdShort,
  resolveExpenseTreatment,
  type FinanceReportData,
} from "./report-builder";

const MAROON_ARGB = "FF9A1D22";
const TEAL_ARGB = "FF355D67";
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

// Format akuntansi standar Indonesia: nilai negatif dalam tanda kurung (Rp ...), nol tampil "Rp -"
const IDR_ACCOUNTING_FMT = '"Rp "#,##0;("Rp "#,##0);"Rp "-';
const PCT_NUM_FMT = "0.0%";
const INT_NUM_FMT = "#,##0";

function formatIncomeTimestamp(
  recordedAt: string,
  kind: "SALE" | "NON_SALE",
  timingBasis?: "EXACT" | "DATE_ONLY",
): string {
  if (kind === "SALE" && timingBasis === "DATE_ONLY") {
    return "Rekap harian";
  }
  return formatWibTime(recordedAt).replace(" WIB", "");
}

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
 * Menghasilkan workbook Microsoft Excel (.xlsx) 6 worksheet berstandar akuntansi UMKM (SAK EMKM):
 * 1. Laporan Laba Rugi (dengan kode akun, rincian beban operasional, formula dinamis, & double underline)
 * 2. Laporan Arus Kas (Metode Langsung: Aktivitas Operasi & Pendanaan + Rasio Kunci + CaLK)
 * 3. Rekap Periodik (Harian / Bulanan dengan formula SUM)
 * 4. Analisis Kanal & Biaya (dengan Klasifikasi Akuntansi Bahasa Indonesia baku, tanpa enum sistem)
 * 5. Buku Besar Pemasukan (WIB akurat + formula SUMIF audit-safe mengecualikan Void)
 * 6. Buku Besar Pengeluaran (Klasifikasi Akuntansi + Metode Bayar + formula SUMIF audit-safe)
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
  wb.creator = `${report.preparedBy} — Adis Kirani Bakery`;
  wb.created = new Date();
  wb.subject = report.period.typeLabel;
  wb.title = `${report.period.typeLabel} — ${report.period.displayLabel}`;

  const thinBorder = {
    top: { style: "thin" as const, color: { argb: BORDER_ARGB } },
    left: { style: "thin" as const, color: { argb: BORDER_ARGB } },
    bottom: { style: "thin" as const, color: { argb: BORDER_ARGB } },
    right: { style: "thin" as const, color: { argb: BORDER_ARGB } },
  };

  const doubleBottomBorder = {
    top: { style: "thin" as const, color: { argb: INK_ARGB } },
    left: { style: "thin" as const, color: { argb: BORDER_ARGB } },
    bottom: { style: "double" as const, color: { argb: INK_ARGB } },
    right: { style: "thin" as const, color: { argb: BORDER_ARGB } },
  };

  function addBrandHeader(
    ws: import("exceljs").Worksheet,
    sheetTitle: string,
    colSpan: number,
  ) {
    ws.mergeCells(1, 1, 1, colSpan);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = `ADIS KIRANI BAKERY — ${sheetTitle.toUpperCase()}`;
    titleCell.font = {
      name: "Calibri",
      size: 13,
      bold: true,
      color: { argb: CREAM_ARGB },
    };
    titleCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: MAROON_ARGB },
    };
    titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 28;

    ws.mergeCells(2, 1, 2, colSpan);
    const metaCell = ws.getCell(2, 1);
    metaCell.value = `Periode: ${report.period.displayLabel}  |  Mata Uang: IDR (Rupiah)  |  No. Dokumen: ${report.period.reportCode}  |  Disiapkan: ${report.preparedBy}  |  Dicetak: ${report.generatedAtWib}`;
    metaCell.font = {
      name: "Calibri",
      size: 9.5,
      italic: true,
      color: { argb: MUTED_ARGB },
    };
    metaCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: CREAM_ARGB },
    };
    metaCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 20;

    ws.addRow([]);
  }

  function styleTableHeader(
    row: import("exceljs").Row,
    headerBgArgb = MAROON_ARGB,
  ) {
    row.height = 23;
    row.eachCell((cell) => {
      cell.font = {
        name: "Calibri",
        size: 10,
        bold: true,
        color: { argb: CREAM_ARGB },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: headerBgArgb },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: "center",
        wrapText: true,
      };
      cell.border = thinBorder;
    });
  }

  function styleSubHeading(
    ws: import("exceljs").Worksheet,
    text: string,
    colSpan: number,
    textArgb = MAROON_ARGB,
  ) {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, colSpan);
    row.height = 22;
    const cell = row.getCell(1);
    cell.font = {
      name: "Calibri",
      size: 10.5,
      bold: true,
      color: { argb: textArgb },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: BUTTER_ARGB },
    };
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
      doubleBottom?: boolean;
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
      cell.border = opts?.doubleBottom ? doubleBottomBorder : thinBorder;
      cell.alignment = {
        ...cell.alignment,
        vertical: "middle",
      };
    });
  }

  const s = report.summary;
  const operatingExpenseCategories = report.byExpenseCategory.filter(
    (ec) => ec.treatment === "OPERATING_EXPENSE",
  );

  // =========================================================================
  // SHEET 1: LAPORAN LABA RUGI (INCOME STATEMENT — STANDAR SAK EMKM)
  // =========================================================================
  const wsPnl = wb.addWorksheet("Laporan Laba Rugi", {
    pageSetup: {
      paperSize: 9,
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
    },
  });
  wsPnl.columns = [
    { width: 10 },
    { width: 42 },
    { width: 22 },
    { width: 16 },
    { width: 34 },
  ];
  addBrandHeader(wsPnl, `Laporan Laba Rugi — ${report.period.typeLabel}`, 5);

  styleSubHeading(
    wsPnl,
    "LAPORAN LABA RUGI (INCOME STATEMENT — DALAM RUPIAH)",
    5,
  );
  styleTableHeader(
    wsPnl.addRow([
      "Kode",
      "Pos Laporan Laba Rugi",
      "Jumlah (Rp)",
      "% Pendapatan",
      "Catatan",
    ]),
  );

  // 4000 Pendapatan Usaha
  const rRevSec = wsPnl.addRow(["4000", "PENDAPATAN USAHA", "", "", ""]);
  styleDataRow(rRevSec, {
    bold: true,
    fillArgb: SUBTLE_ARGB,
    textArgb: MAROON_ARGB,
  });
  rRevSec.getCell(1).alignment = { horizontal: "center", vertical: "middle" };

  const rSales = wsPnl.addRow([
    "4100",
    "   Pendapatan Penjualan (Produk & Snack Box)",
    s.salesRevenue,
    s.operatingRevenue > 0 ? s.salesRevenue / s.operatingRevenue : 0,
    `${s.activeSalesCount} transaksi aktif (${s.totalItemsSold} item terjual)`,
  ]);
  styleDataRow(rSales);

  const rOther = wsPnl.addRow([
    "4200",
    "   Pendapatan Usaha Lainnya",
    s.otherRevenue,
    s.operatingRevenue > 0 ? s.otherRevenue / s.operatingRevenue : 0,
    "Pemasukan usaha di luar penjualan produk",
  ]);
  styleDataRow(rOther, { zebra: true });

  const totalRevRowNum = rOther.number + 1;
  const rTotalRev = wsPnl.addRow([
    "",
    "Total Pendapatan Usaha",
    {
      formula: `SUM(C${rSales.number}:C${rOther.number})`,
      result: s.operatingRevenue,
    },
    s.operatingRevenue > 0 ? 1 : 0,
    "Dasar rasio persentase Laba Rugi",
  ]);
  styleDataRow(rTotalRev, { bold: true, fillArgb: CREAM_ARGB });

  // 5000 Beban Pokok Penjualan
  const rHppSec = wsPnl.addRow(["5000", "BEBAN POKOK PENJUALAN", "", "", ""]);
  styleDataRow(rHppSec, {
    bold: true,
    fillArgb: SUBTLE_ARGB,
    textArgb: MAROON_ARGB,
  });
  rHppSec.getCell(1).alignment = { horizontal: "center", vertical: "middle" };

  const rHpp = wsPnl.addRow([
    "5100",
    "   Estimasi Harga Pokok Penjualan (HPP)",
    -s.estimatedHpp,
    s.salesRevenue > 0 ? s.estimatedHpp / s.salesRevenue : 0,
    "Estimasi biaya pokok atas item terjual",
  ]);
  styleDataRow(rHpp);

  const rGross = wsPnl.addRow([
    "",
    "LABA (RUGI) KOTOR",
    {
      formula: `C${rSales.number}+C${rHpp.number}`,
      result: s.grossProfit,
    },
    {
      formula: `IF(C${rSales.number}=0,0,C${rHpp.number + 1}/C${rSales.number})`,
      result: s.salesRevenue > 0 ? s.grossMarginPct / 100 : 0,
    },
    "Pendapatan Penjualan dikurangi Estimasi HPP",
  ]);
  styleDataRow(rGross, {
    bold: true,
    fillArgb: CREAM_ARGB,
    textArgb: s.grossProfit >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
  });

  // 6000 Beban Operasional (dirinci per kategori operasional)
  const rOpexSec = wsPnl.addRow(["6000", "BEBAN OPERASIONAL", "", "", ""]);
  styleDataRow(rOpexSec, {
    bold: true,
    fillArgb: SUBTLE_ARGB,
    textArgb: MAROON_ARGB,
  });
  rOpexSec.getCell(1).alignment = { horizontal: "center", vertical: "middle" };

  const opexStartRow = rOpexSec.number + 1;
  let opexEndRow = opexStartRow;
  if (operatingExpenseCategories.length > 0) {
    operatingExpenseCategories.forEach((cat, idx) => {
      const r = wsPnl.addRow([
        `61${String(idx + 1).padStart(2, "0")}`,
        `   ${cat.category}`,
        -cat.amount,
        s.operatingRevenue > 0 ? cat.amount / s.operatingRevenue : 0,
        `${cat.txCount} nota operasional aktif`,
      ]);
      styleDataRow(r, { zebra: idx % 2 === 1 });
      opexEndRow = r.number;
    });
  } else {
    const r = wsPnl.addRow([
      "6100",
      "   Beban Operasional Periode Berjalan",
      -s.operatingExpense,
      s.operatingRevenue > 0 ? s.operatingExpense / s.operatingRevenue : 0,
      "Total biaya operasional terklasifikasi",
    ]);
    styleDataRow(r);
    opexEndRow = r.number;
  }

  const totalOpexRowNum = opexEndRow + 1;
  const rTotalOpex = wsPnl.addRow([
    "",
    "Total Beban Operasional",
    {
      formula: `SUM(C${opexStartRow}:C${opexEndRow})`,
      result: -s.operatingExpense,
    },
    {
      formula: `IF(C${totalRevRowNum}=0,0,ABS(C${totalOpexRowNum})/C${totalRevRowNum})`,
      result: s.operatingRevenue > 0 ? s.opexRatioPct / 100 : 0,
    },
    "Tidak termasuk pembelian bahan baku & prive",
  ]);
  styleDataRow(rTotalOpex, { bold: true, fillArgb: CREAM_ARGB });

  const opProfitRowNum = totalOpexRowNum + 1;
  const rOpProfit = wsPnl.addRow([
    "",
    "ESTIMASI LABA (RUGI) USAHA",
    {
      formula: `C${rGross.number}+C${rOther.number}+C${totalOpexRowNum}`,
      result: s.operatingProfit,
    },
    {
      formula: `IF(C${totalRevRowNum}=0,0,C${opProfitRowNum}/C${totalRevRowNum})`,
      result: s.operatingRevenue > 0 ? s.operatingMarginPct / 100 : 0,
    },
    "Laba Kotor + Pendapatan Lain dikurangi Beban Operasional",
  ]);
  styleDataRow(rOpProfit, {
    bold: true,
    fillArgb: BUTTER_ARGB,
    textArgb: s.operatingProfit >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
    doubleBottom: true,
  });

  // Format numerik seragam pada seluruh baris data Sheet 1
  for (let rn = rSales.number; rn <= opProfitRowNum; rn += 1) {
    const row = wsPnl.getRow(rn);
    if (row.getCell(1).value) {
      row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    }
    if (row.getCell(3).value !== "") {
      row.getCell(3).numFmt = IDR_ACCOUNTING_FMT;
      row.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    }
    if (row.getCell(4).value !== "") {
      row.getCell(4).numFmt = PCT_NUM_FMT;
      row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    }
  }

  wsPnl.addRow([]);
  styleSubHeading(wsPnl, "INDIKATOR & RASIO KEUANGAN UTAMA", 5, TEAL_ARGB);
  styleTableHeader(
    wsPnl.addRow(["No", "Indikator Kinerja", "Nilai", "Satuan", "Interpretasi"]),
    TEAL_ARGB,
  );
  const ratioData: Array<[string, string, number, string, string, string]> = [
    ["1", "Margin Laba Kotor (Gross Margin)", s.grossMarginPct / 100, "%", "Efisiensi harga jual vs HPP produk", PCT_NUM_FMT],
    ["2", "Rasio Beban Pokok (COGS Ratio)", s.cogsRatioPct / 100, "%", "Proporsi HPP terhadap pendapatan penjualan", PCT_NUM_FMT],
    ["3", "Rasio Beban Operasional (OpEx Ratio)", s.opexRatioPct / 100, "%", "Proporsi biaya operasional terhadap pendapatan", PCT_NUM_FMT],
    ["4", "Margin Laba Usaha (Operating Margin)", s.operatingMarginPct / 100, "%", "Profitabilitas murni sebelum pajak", PCT_NUM_FMT],
    ["5", "Rata-Rata Nilai Transaksi (AOV)", Math.round(s.averageOrderValue), "IDR", "Omzet penjualan dibagi jumlah transaksi aktif", IDR_ACCOUNTING_FMT],
  ];
  ratioData.forEach((item, idx) => {
    const r = wsPnl.addRow([item[0], item[1], item[2], item[3], item[4]]);
    styleDataRow(r, { zebra: idx % 2 === 1 });
    r.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    r.getCell(3).numFmt = item[5];
    r.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    r.getCell(4).alignment = { horizontal: "center", vertical: "middle" };
  });

  // =========================================================================
  // SHEET 2: LAPORAN ARUS KAS (METODE LANGSUNG) & CaLK
  // =========================================================================
  const wsCf = wb.addWorksheet("Laporan Arus Kas", {
    pageSetup: {
      paperSize: 9,
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
    },
  });
  wsCf.columns = [
    { width: 8 },
    { width: 46 },
    { width: 22 },
    { width: 34 },
  ];
  addBrandHeader(wsCf, "Laporan Arus Kas (Metode Langsung)", 4);

  styleSubHeading(
    wsCf,
    "LAPORAN ARUS KAS — METODE LANGSUNG (DALAM RUPIAH)",
    4,
    TEAL_ARGB,
  );
  styleTableHeader(
    wsCf.addRow(["Bag.", "Aktivitas Arus Kas", "Jumlah (Rp)", "Keterangan"]),
    TEAL_ARGB,
  );

  // I. Aktivitas Operasi
  const cfOpSec = wsCf.addRow(["I", "ARUS KAS DARI AKTIVITAS OPERASI", "", ""]);
  styleDataRow(cfOpSec, {
    bold: true,
    fillArgb: SUBTLE_ARGB,
    textArgb: TEAL_ARGB,
  });
  cfOpSec.getCell(1).alignment = { horizontal: "center", vertical: "middle" };

  const cfOpStart = cfOpSec.number + 1;
  const cfRowsOp: Array<[string, number, string]> = [
    ["   Penerimaan kas dari penjualan pelanggan", s.salesRevenue, `${s.activeSalesCount} transaksi penjualan aktif`],
    ["   Penerimaan kas dari pendapatan usaha lainnya", s.otherRevenue, "Pemasukan usaha non-penjualan"],
    ["   Pembayaran kas untuk pembelian bahan baku & kemasan", -s.cogsPurchaseExpense, "Belanja bahan baku, tepung, & kemasan"],
    ["   Pembayaran kas untuk beban operasional", -s.operatingExpense, "Sewa booth, operasional SPG, & biaya rutin"],
    ...(s.unclassifiedExpense > 0
      ? [
          [
            "   Pembayaran kas yang belum diklasifikasi",
            -s.unclassifiedExpense,
            "Perlu dilengkapi klasifikasinya di Master Referensi",
          ] as [string, number, string],
        ]
      : []),
  ];
  let cfOpEnd = cfOpStart;
  cfRowsOp.forEach((item, idx) => {
    const r = wsCf.addRow(["", item[0], item[1], item[2]]);
    styleDataRow(r, { zebra: idx % 2 === 1 });
    r.getCell(3).numFmt = IDR_ACCOUNTING_FMT;
    r.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    cfOpEnd = r.number;
  });

  const cfOpNetRow = wsCf.addRow([
    "",
    "Arus Kas Bersih dari Aktivitas Operasi",
    {
      formula: `SUM(C${cfOpStart}:C${cfOpEnd})`,
      result: s.operatingCashflow,
    },
    "Kelebihan / (defisit) kas operasional",
  ]);
  styleDataRow(cfOpNetRow, {
    bold: true,
    fillArgb: CREAM_ARGB,
    textArgb: s.operatingCashflow >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
  });
  cfOpNetRow.getCell(3).numFmt = IDR_ACCOUNTING_FMT;
  cfOpNetRow.getCell(3).alignment = { horizontal: "right", vertical: "middle" };

  // II. Aktivitas Pendanaan
  const cfFinSec = wsCf.addRow([
    "II",
    "ARUS KAS DARI AKTIVITAS PENDANAAN (PEMILIK)",
    "",
    "",
  ]);
  styleDataRow(cfFinSec, {
    bold: true,
    fillArgb: SUBTLE_ARGB,
    textArgb: TEAL_ARGB,
  });
  cfFinSec.getCell(1).alignment = { horizontal: "center", vertical: "middle" };

  const cfCapRow = wsCf.addRow([
    "",
    "   Setoran modal pemilik",
    s.capitalInflow,
    "Penambahan kas modal usaha",
  ]);
  styleDataRow(cfCapRow);
  cfCapRow.getCell(3).numFmt = IDR_ACCOUNTING_FMT;
  cfCapRow.getCell(3).alignment = { horizontal: "right", vertical: "middle" };

  const cfDrawRow = wsCf.addRow([
    "",
    "   Penarikan pemilik (prive) & kas kecil",
    -s.ownerDrawExpense,
    "Pengeluaran non-usaha / prive",
  ]);
  styleDataRow(cfDrawRow, { zebra: true });
  cfDrawRow.getCell(3).numFmt = IDR_ACCOUNTING_FMT;
  cfDrawRow.getCell(3).alignment = { horizontal: "right", vertical: "middle" };

  const cfFinNetRow = wsCf.addRow([
    "",
    "Arus Kas Bersih dari Aktivitas Pendanaan",
    {
      formula: `SUM(C${cfCapRow.number}:C${cfDrawRow.number})`,
      result: s.financingCashflow,
    },
    "Setoran modal dikurangi penarikan",
  ]);
  styleDataRow(cfFinNetRow, {
    bold: true,
    fillArgb: CREAM_ARGB,
    textArgb: s.financingCashflow >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
  });
  cfFinNetRow.getCell(3).numFmt = IDR_ACCOUNTING_FMT;
  cfFinNetRow.getCell(3).alignment = { horizontal: "right", vertical: "middle" };

  const cfNetTotal = wsCf.addRow([
    "",
    "KENAIKAN / (PENURUNAN) BERSIH KAS & SETARA KAS",
    {
      formula: `C${cfOpNetRow.number}+C${cfFinNetRow.number}`,
      result: s.netCashflow,
    },
    `Total Kas Masuk ${s.totalIncome.toLocaleString("id-ID")} | Keluar ${s.totalExpense.toLocaleString("id-ID")}`,
  ]);
  styleDataRow(cfNetTotal, {
    bold: true,
    fillArgb: BUTTER_ARGB,
    textArgb: s.netCashflow >= 0 ? SUCCESS_ARGB : DANGER_ARGB,
    doubleBottom: true,
  });
  cfNetTotal.getCell(3).numFmt = IDR_ACCOUNTING_FMT;
  cfNetTotal.getCell(3).alignment = { horizontal: "right", vertical: "middle" };

  // Ringkasan Audit & Catatan atas Laporan Keuangan
  wsCf.addRow([]);
  styleSubHeading(wsCf, "RINGKASAN VOLUME & JEJAK AUDIT TRANSAKSI BATAL (VOID)", 4);
  styleTableHeader(wsCf.addRow(["No", "Indikator Audit", "Jumlah / Nilai", "Keterangan"]));
  const auditRows: Array<[string, string, number, string, string]> = [
    ["1", "Transaksi Penjualan Aktif", s.activeSalesCount, "Seluruh kanal aktif", INT_NUM_FMT],
    ["2", "Total Volume Produk / Box Terjual", s.totalItemsSold, "Akumulasi kuantitas pcs / paket", INT_NUM_FMT],
    ["3", "Nota Pengeluaran Aktif", s.activeExpenseCount, "Seluruh pengeluaran berstatus Aktif", INT_NUM_FMT],
    ["4", "Pemasukan Dibatalkan (Void)", s.voidIncomeAmount, `${s.voidIncomeCount} transaksi dikecualikan dari saldo`, IDR_ACCOUNTING_FMT],
    ["5", "Pengeluaran Dibatalkan (Void)", s.voidExpenseAmount, `${s.voidExpenseCount} nota dikecualikan dari saldo`, IDR_ACCOUNTING_FMT],
  ];
  auditRows.forEach((item, idx) => {
    const r = wsCf.addRow([item[0], item[1], item[2], item[3]]);
    styleDataRow(r, { zebra: idx % 2 === 1 });
    r.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    r.getCell(3).numFmt = item[4];
    r.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
  });

  wsCf.addRow([]);
  const calkNote = wsCf.addRow([
    "Catatan atas Laporan Keuangan (CaLK): Laporan disusun dalam Rupiah (IDR) dan zona waktu WIB. Pembelian bahan baku, setoran modal, dan prive dicatat pada Laporan Arus Kas agar tidak terjadi penghitungan ganda terhadap HPP pada Laporan Laba Rugi. Transaksi berstatus Batal (Void) dikecualikan dari seluruh perhitungan saldo.",
  ]);
  wsCf.mergeCells(calkNote.number, 1, calkNote.number, 4);
  calkNote.height = 34;
  calkNote.getCell(1).font = {
    name: "Calibri",
    size: 9,
    italic: true,
    color: { argb: MUTED_ARGB },
  };
  calkNote.getCell(1).alignment = { wrapText: true, vertical: "middle" };

  // =========================================================================
  // SHEET 3: REKAP PERIODIK (HARIAN / BULANAN) — DENGAN FORMULA SUM
  // =========================================================================
  const wsPeriodic = wb.addWorksheet("Rekap Periodik", {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
    },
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
  styleTableHeader(
    wsPeriodic.addRow([
      report.periodicGranularity === "MONTHLY" ? "Bulan" : "Tanggal",
      "Jml Transaksi",
      "Kas Masuk (Rp)",
      "Est. HPP (Rp)",
      "Kas Keluar (Rp)",
      "Arus Kas Bersih (Rp)",
      "Est. Laba Usaha (Rp)",
    ]),
  );

  const perStartRow = 5;
  report.periodicSeries.forEach((p, idx) => {
    const row = wsPeriodic.addRow([
      p.label,
      p.txCount,
      p.income,
      p.hpp,
      p.expense,
      { formula: `C${perStartRow + idx}-E${perStartRow + idx}`, result: p.netCashflow },
      p.operatingProfit,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    for (let c = 3; c <= 7; c += 1) {
      row.getCell(c).numFmt = IDR_ACCOUNTING_FMT;
      row.getCell(c).alignment = { horizontal: "right", vertical: "middle" };
    }
  });

  const perEndRow = perStartRow + Math.max(0, report.periodicSeries.length - 1);
  const perTotal = wsPeriodic.addRow([
    "TOTAL PERIODE",
    report.periodicSeries.length > 0
      ? {
          formula: `SUM(B${perStartRow}:B${perEndRow})`,
          result: report.periodicSeries.reduce((sum, p) => sum + p.txCount, 0),
        }
      : 0,
    report.periodicSeries.length > 0
      ? { formula: `SUM(C${perStartRow}:C${perEndRow})`, result: s.totalIncome }
      : s.totalIncome,
    report.periodicSeries.length > 0
      ? { formula: `SUM(D${perStartRow}:D${perEndRow})`, result: s.estimatedHpp }
      : s.estimatedHpp,
    report.periodicSeries.length > 0
      ? { formula: `SUM(E${perStartRow}:E${perEndRow})`, result: s.totalExpense }
      : s.totalExpense,
    report.periodicSeries.length > 0
      ? { formula: `SUM(F${perStartRow}:F${perEndRow})`, result: s.netCashflow }
      : s.netCashflow,
    report.periodicSeries.length > 0
      ? { formula: `SUM(G${perStartRow}:G${perEndRow})`, result: s.operatingProfit }
      : s.operatingProfit,
  ]);
  styleDataRow(perTotal, {
    bold: true,
    fillArgb: BUTTER_ARGB,
    doubleBottom: true,
  });
  perTotal.getCell(2).numFmt = INT_NUM_FMT;
  perTotal.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
  for (let c = 3; c <= 7; c += 1) {
    perTotal.getCell(c).numFmt = IDR_ACCOUNTING_FMT;
    perTotal.getCell(c).alignment = { horizontal: "right", vertical: "middle" };
  }

  // =========================================================================
  // SHEET 4: ANALISIS KANAL, METODE BAYAR, & KLASIFIKASI BIAYA
  // =========================================================================
  const wsAnalysis = wb.addWorksheet("Analisis Kanal & Biaya", {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
    },
  });
  wsAnalysis.columns = [
    { width: 28 },
    { width: 30 },
    { width: 13 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 14 },
  ];
  addBrandHeader(wsAnalysis, "Analisis Kanal, Pembayaran, & Pengeluaran", 7);

  styleSubHeading(wsAnalysis, "1. Pendapatan per Kanal Penjualan", 7);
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
  const chStart = wsAnalysis.lastRow!.number + 1;
  report.byChannel.forEach((ch, idx) => {
    const rn = chStart + idx;
    const row = wsAnalysis.addRow([
      ch.label,
      ch.txCount,
      ch.totalQty,
      ch.revenue,
      ch.hpp,
      { formula: `D${rn}-E${rn}`, result: ch.grossProfit },
      ch.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(2).numFmt = INT_NUM_FMT;
    row.getCell(3).numFmt = INT_NUM_FMT;
    row.getCell(4).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(5).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(6).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(7).numFmt = PCT_NUM_FMT;
    for (let c = 2; c <= 7; c += 1) {
      row.getCell(c).alignment = { horizontal: "right", vertical: "middle" };
    }
  });
  if (report.byChannel.length > 0) {
    const chEnd = chStart + report.byChannel.length - 1;
    const chTotal = wsAnalysis.addRow([
      "TOTAL KANAL",
      {
        formula: `SUM(B${chStart}:B${chEnd})`,
        result: report.byChannel.reduce((acc, x) => acc + x.txCount, 0),
      },
      {
        formula: `SUM(C${chStart}:C${chEnd})`,
        result: report.byChannel.reduce((acc, x) => acc + x.totalQty, 0),
      },
      {
        formula: `SUM(D${chStart}:D${chEnd})`,
        result: report.byChannel.reduce((acc, x) => acc + x.revenue, 0),
      },
      {
        formula: `SUM(E${chStart}:E${chEnd})`,
        result: report.byChannel.reduce((acc, x) => acc + x.hpp, 0),
      },
      {
        formula: `SUM(F${chStart}:F${chEnd})`,
        result: report.byChannel.reduce((acc, x) => acc + x.grossProfit, 0),
      },
      1,
    ]);
    styleDataRow(chTotal, {
      bold: true,
      fillArgb: BUTTER_ARGB,
      doubleBottom: true,
    });
    chTotal.getCell(2).numFmt = INT_NUM_FMT;
    chTotal.getCell(3).numFmt = INT_NUM_FMT;
    chTotal.getCell(4).numFmt = IDR_ACCOUNTING_FMT;
    chTotal.getCell(5).numFmt = IDR_ACCOUNTING_FMT;
    chTotal.getCell(6).numFmt = IDR_ACCOUNTING_FMT;
    chTotal.getCell(7).numFmt = PCT_NUM_FMT;
    for (let c = 2; c <= 7; c += 1) {
      chTotal.getCell(c).alignment = { horizontal: "right", vertical: "middle" };
    }
  }

  wsAnalysis.addRow([]);
  styleSubHeading(wsAnalysis, "2. Pemasukan per Metode Pembayaran", 7, TEAL_ARGB);
  styleTableHeader(
    wsAnalysis.addRow([
      "Metode Pembayaran",
      "Keterangan",
      "Transaksi",
      "Nominal (Rp)",
      "",
      "",
      "Porsi",
    ]),
    TEAL_ARGB,
  );
  report.byPaymentMethod.forEach((pm, idx) => {
    const row = wsAnalysis.addRow([
      pm.label,
      "Pemasukan aktif terverifikasi",
      pm.txCount,
      pm.amount,
      "",
      "",
      pm.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(3).numFmt = INT_NUM_FMT;
    row.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(4).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).numFmt = PCT_NUM_FMT;
    row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  });

  wsAnalysis.addRow([]);
  styleSubHeading(
    wsAnalysis,
    "3. Pengeluaran per Kategori & Klasifikasi Akuntansi",
    7,
  );
  styleTableHeader(
    wsAnalysis.addRow([
      "Kategori Pengeluaran",
      "Klasifikasi Akuntansi",
      "Jml Nota",
      "Nominal (Rp)",
      "",
      "",
      "Porsi",
    ]),
  );
  const ecStart = wsAnalysis.lastRow!.number + 1;
  report.byExpenseCategory.forEach((ec, idx) => {
    const row = wsAnalysis.addRow([
      ec.category,
      ec.treatmentLabel,
      ec.txCount,
      ec.amount,
      "",
      "",
      ec.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(3).numFmt = INT_NUM_FMT;
    row.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(4).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).numFmt = PCT_NUM_FMT;
    row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  });
  if (report.byExpenseCategory.length > 0) {
    const ecEnd = ecStart + report.byExpenseCategory.length - 1;
    const ecTotal = wsAnalysis.addRow([
      "TOTAL PENGELUARAN",
      "",
      {
        formula: `SUM(C${ecStart}:C${ecEnd})`,
        result: report.byExpenseCategory.reduce((acc, x) => acc + x.txCount, 0),
      },
      {
        formula: `SUM(D${ecStart}:D${ecEnd})`,
        result: s.totalExpense,
      },
      "",
      "",
      1,
    ]);
    styleDataRow(ecTotal, {
      bold: true,
      fillArgb: BUTTER_ARGB,
      doubleBottom: true,
    });
    ecTotal.getCell(3).numFmt = INT_NUM_FMT;
    ecTotal.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    ecTotal.getCell(4).numFmt = IDR_ACCOUNTING_FMT;
    ecTotal.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    ecTotal.getCell(7).numFmt = PCT_NUM_FMT;
    ecTotal.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  }

  wsAnalysis.addRow([]);
  styleSubHeading(wsAnalysis, "4. Pengeluaran per Unit / Cakupan Biaya", 7, TEAL_ARGB);
  styleTableHeader(
    wsAnalysis.addRow([
      "Unit / Cakupan Biaya",
      "Keterangan",
      "Jml Nota",
      "Nominal (Rp)",
      "",
      "",
      "Porsi",
    ]),
    TEAL_ARGB,
  );
  report.byExpenseScope.forEach((sc, idx) => {
    const row = wsAnalysis.addRow([
      sc.label,
      "Akumulasi biaya aktif",
      sc.txCount,
      sc.amount,
      "",
      "",
      sc.sharePct / 100,
    ]);
    styleDataRow(row, { zebra: idx % 2 === 1 });
    row.getCell(3).numFmt = INT_NUM_FMT;
    row.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(4).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).numFmt = PCT_NUM_FMT;
    row.getCell(7).alignment = { horizontal: "right", vertical: "middle" };
  });

  // =========================================================================
  // SHEET 5: BUKU BESAR PEMASUKAN & PENJUALAN (FORMULA SUMIF AUDIT-SAFE)
  // =========================================================================
  const wsIncome = wb.addWorksheet("Buku Besar Pemasukan", {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
    },
    views: [{ state: "frozen", ySplit: 4 }],
  });
  wsIncome.columns = [
    { width: 6 },
    { width: 15 },
    { width: 13 },
    { width: 15 },
    { width: 18 },
    { width: 26 },
    { width: 36 },
    { width: 9 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 12 },
    { width: 24 },
  ];
  addBrandHeader(wsIncome, "Buku Besar Pemasukan & Penjualan", 14);
  styleTableHeader(
    wsIncome.addRow([
      "No",
      "Tanggal",
      "Waktu WIB",
      "Jenis",
      "Kanal",
      "Referensi / Cabang / Event",
      "Rincian Item",
      "Qty",
      "Metode",
      "Est. HPP (Rp)",
      "Nominal (Rp)",
      "Dicatat Oleh",
      "Status",
      "Catatan Pembatalan",
    ]),
  );
  wsIncome.autoFilter = { from: "A4", to: "N4" };

  const incStartRow = 5;
  report.incomeRows.forEach((inc, idx) => {
    const isVoid = inc.status === "VOID";
    const row = wsIncome.addRow([
      idx + 1,
      formatDateIdShort(inc.dateKey),
      formatIncomeTimestamp(inc.recordedAt, inc.kind, inc.timingBasis),
      inc.kind === "SALE" ? "Penjualan" : "Non-Penjualan",
      REPORT_CHANNEL_LABELS[inc.channel],
      inc.referenceLabel,
      inc.itemsSummary,
      inc.quantity,
      PAYMENT_LABELS[inc.paymentMethod],
      inc.estimatedHppTotal,
      inc.totalAmount,
      inc.recordedBy,
      isVoid ? "Batal" : "Aktif",
      isVoid ? (inc.voidReason ?? "Dibatalkan") : "",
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
    row.getCell(10).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(10).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(11).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(11).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(13).alignment = { horizontal: "center", vertical: "middle" };
  });

  const incEndRow = incStartRow + Math.max(0, report.incomeRows.length - 1);
  const incTotal = wsIncome.addRow([
    "",
    "TOTAL AKTIF",
    "",
    "",
    "",
    `${s.activeSalesCount + s.activeNonSaleCount} transaksi aktif`,
    "",
    report.incomeRows.length > 0
      ? {
          formula: `SUMIF(M${incStartRow}:M${incEndRow},"Aktif",H${incStartRow}:H${incEndRow})`,
          result: s.totalItemsSold,
        }
      : s.totalItemsSold,
    "",
    report.incomeRows.length > 0
      ? {
          formula: `SUMIF(M${incStartRow}:M${incEndRow},"Aktif",J${incStartRow}:J${incEndRow})`,
          result: s.estimatedHpp,
        }
      : s.estimatedHpp,
    report.incomeRows.length > 0
      ? {
          formula: `SUMIF(M${incStartRow}:M${incEndRow},"Aktif",K${incStartRow}:K${incEndRow})`,
          result: s.totalIncome,
        }
      : s.totalIncome,
    "",
    "Aktif",
    s.voidIncomeCount > 0 ? `${s.voidIncomeCount} Batal dikecualikan` : "",
  ]);
  styleDataRow(incTotal, {
    bold: true,
    fillArgb: BUTTER_ARGB,
    doubleBottom: true,
  });
  incTotal.getCell(8).numFmt = INT_NUM_FMT;
  incTotal.getCell(8).alignment = { horizontal: "right", vertical: "middle" };
  incTotal.getCell(10).numFmt = IDR_ACCOUNTING_FMT;
  incTotal.getCell(10).alignment = { horizontal: "right", vertical: "middle" };
  incTotal.getCell(11).numFmt = IDR_ACCOUNTING_FMT;
  incTotal.getCell(11).alignment = { horizontal: "right", vertical: "middle" };
  incTotal.getCell(13).alignment = { horizontal: "center", vertical: "middle" };

  // =========================================================================
  // SHEET 6: BUKU BESAR PENGELUARAN (KLASIFIKASI BAKU + FORMULA SUMIF)
  // =========================================================================
  const wsExpense = wb.addWorksheet("Buku Besar Pengeluaran", {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
    },
    views: [{ state: "frozen", ySplit: 4 }],
  });
  wsExpense.columns = [
    { width: 6 },
    { width: 15 },
    { width: 11 },
    { width: 22 },
    { width: 28 },
    { width: 24 },
    { width: 38 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
    { width: 12 },
    { width: 24 },
  ];
  addBrandHeader(wsExpense, "Buku Besar Pengeluaran", 12);
  styleTableHeader(
    wsExpense.addRow([
      "No",
      "Tanggal",
      "Waktu WIB",
      "Kategori",
      "Klasifikasi Akuntansi",
      "Unit / Cakupan Biaya",
      "Keterangan",
      "Metode",
      "Nominal (Rp)",
      "Dicatat Oleh",
      "Status",
      "Catatan Pembatalan",
    ]),
  );
  wsExpense.autoFilter = { from: "A4", to: "L4" };

  const expStartRow = 5;
  report.expenseRows.forEach((exp, idx) => {
    const isVoid = exp.status === "VOID";
    const treatmentLabel =
      ACCOUNTING_EXPENSE_TREATMENT_LABELS[resolveExpenseTreatment(exp)];
    const scopeLabel = exp.eventName
      ? `Event: ${exp.eventName}`
      : exp.branchName
        ? `Transmart: ${exp.branchName}`
        : "Umum (Central Kitchen)";
    const row = wsExpense.addRow([
      idx + 1,
      formatDateIdShort(exp.dateKey),
      formatWibTime(exp.recordedAt).replace(" WIB", ""),
      exp.category,
      treatmentLabel,
      scopeLabel,
      exp.notes,
      exp.paymentMethod ? PAYMENT_LABELS[exp.paymentMethod] : "-",
      exp.amount,
      exp.recordedBy,
      isVoid ? "Batal" : "Aktif",
      isVoid ? (exp.voidReason ?? "Dibatalkan") : "",
    ]);
    styleDataRow(row, {
      zebra: idx % 2 === 1,
      fillArgb: isVoid ? DANGER_BG_ARGB : undefined,
      textArgb: isVoid ? DANGER_ARGB : undefined,
      italic: isVoid,
    });
    row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(9).numFmt = IDR_ACCOUNTING_FMT;
    row.getCell(9).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(11).alignment = { horizontal: "center", vertical: "middle" };
  });

  const expEndRow = expStartRow + Math.max(0, report.expenseRows.length - 1);
  const expTotal = wsExpense.addRow([
    "",
    "TOTAL AKTIF",
    "",
    "",
    "",
    `${s.activeExpenseCount} nota aktif`,
    "",
    "",
    report.expenseRows.length > 0
      ? {
          formula: `SUMIF(K${expStartRow}:K${expEndRow},"Aktif",I${expStartRow}:I${expEndRow})`,
          result: s.totalExpense,
        }
      : s.totalExpense,
    "",
    "Aktif",
    s.voidExpenseCount > 0 ? `${s.voidExpenseCount} Batal dikecualikan` : "",
  ]);
  styleDataRow(expTotal, {
    bold: true,
    fillArgb: BUTTER_ARGB,
    doubleBottom: true,
  });
  expTotal.getCell(9).numFmt = IDR_ACCOUNTING_FMT;
  expTotal.getCell(9).alignment = { horizontal: "right", vertical: "middle" };
  expTotal.getCell(11).alignment = { horizontal: "center", vertical: "middle" };

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, `${report.period.fileSlug}.xlsx`);
}
