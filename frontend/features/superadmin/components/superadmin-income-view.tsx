"use client";

import {
  ArrowUpRight,
  Ban,
  CalendarDays,
  Download,
  Info,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Store,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/searchable-select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Tooltip } from "@/components/ui/tooltip";
import {
  formatEventDateRangeShort,
  formatWibTime,
} from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import {
  INCOME_CLASS_LABELS,
  PAYMENT_METHOD_LABELS as PAYMENT_LABELS,
  SALES_CHANNEL_LABELS as CHANNEL_LABEL_MAP,
  enumEntries,
} from "@/lib/domain-labels";
import { env } from "@/lib/env";
import { formatRupiah } from "@/lib/format";
import {
  fetchSuperadminIncomesPage,
  fetchSuperadminSalesPage,
  type NonSaleIncomePageSummary,
  type SalesPageSummary,
  type ServerPaginationMeta,
} from "../api";
import { useSuperadminStore } from "../context/superadmin-store";
import {
  formatPhoneId,
  formatThousandsId,
  parseFormattedNumber,
  stripNonDigits,
} from "../lib/input-formatters";
import {
  validateNonNegativeInt,
  validatePositiveInt,
  validateRequiredText,
} from "../lib/validators";
import type {
  ActionFeedback,
  IncomeClass,
  IncomeSaleLineItem,
  PaymentMethod,
  SalesChannel,
  SuperadminIncome,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";
import {
  DateRangeFilterBar,
  INITIAL_DATE_RANGE,
  type DateRangeFilterState,
} from "./date-range-filter-bar";
import { FinanceExportModal } from "./finance-export-modal";

const MAX_SALE_ITEMS = 30;

const CHANNEL_OPTIONS = enumEntries(CHANNEL_LABEL_MAP).map(([value, label]) => ({
  value,
  label,
}));

const EMPTY_SALES_SUMMARY: SalesPageSummary = {
  totalTransactions: 0,
  postedTransactions: 0,
  voidTransactions: 0,
  totalRevenue: 0,
  totalHpp: 0,
  totalGrossMargin: 0,
};

const EMPTY_NON_SALE_SUMMARY: NonSaleIncomePageSummary = {
  totalTransactions: 0,
  postedTransactions: 0,
  voidTransactions: 0,
  totalPostedAmount: 0,
  totalOtherRevenue: 0,
  totalCapital: 0,
};

interface SaleItemDraft {
  id: string;
  source: "CATALOG" | "SNACKBOX" | "CUSTOM";
  refId: string;
  name: string;
  customDetails: string;
  quantity: string;
  unitPrice: string; // formatted with dot thousands
  unitHpp: string; // formatted with dot thousands
}

export function SuperadminIncomeView() {
  const isApiMode = env.dataSource === "api";
  const {
    todayKey,
    availableTransactionYears,
    incomes,
    incomeCategories,
    salesChannelRecords,
    products,
    snackBoxes,
    snackItems,
    events,
    consignmentBranches,
    createIncome,
    updateIncome,
    voidIncome,
  } = useSuperadminStore();

  const [ledgerTab, setLedgerTab] = useState<"SALE" | "NON_SALE">("SALE");
  const [channelFilter, setChannelFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [incomeClassFilter, setIncomeClassFilter] = useState<"all" | IncomeClass>(
    "all",
  );
  const [paymentFilter, setPaymentFilter] = useState<"all" | PaymentMethod>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateRange, setDateRange] =
    useState<DateRangeFilterState>(INITIAL_DATE_RANGE);

  // State real-time server-side pagination (mode API)
  const [serverPage, setServerPage] = useState(1);
  const [serverLimit, setServerLimit] = useState(20);
  const [serverSearchInput, setServerSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [serverSortCol, setServerSortCol] = useState<"dateKey" | "amount">(
    "dateKey",
  );
  const [serverSortDir, setServerSortDir] = useState<"asc" | "desc">("desc");
  const [serverRows, setServerRows] = useState<SuperadminIncome[]>([]);
  const [serverPagination, setServerPagination] = useState<ServerPaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [salesSummary, setSalesSummary] =
    useState<SalesPageSummary>(EMPTY_SALES_SUMMARY);
  const [nonSaleSummary, setNonSaleSummary] = useState<NonSaleIncomePageSummary>(
    EMPTY_NON_SALE_SUMMARY,
  );
  const [serverLoading, setServerLoading] = useState(isApiMode);
  const [serverError, setServerError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!isApiMode) return;
    const handle = window.setTimeout(() => {
      setDebouncedSearch(serverSearchInput.trim());
    }, 300);
    return () => window.clearTimeout(handle);
  }, [isApiMode, serverSearchInput]);

  const reloadServerPage = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!isApiMode) return;
    let cancelled = false;

    async function load() {
      setServerLoading(true);
      setServerError(null);
      try {
        const statusParam =
          statusFilter === "POSTED" || statusFilter === "VOID"
            ? statusFilter
            : undefined;
        const paymentParam = paymentFilter !== "all" ? paymentFilter : undefined;

        const fromParam = dateRange.fromDate || undefined;
        const toParam = dateRange.toDate || undefined;

        if (ledgerTab === "SALE") {
          const res = await fetchSuperadminSalesPage({
            page: serverPage,
            limit: serverLimit,
            search: debouncedSearch || undefined,
            status: statusParam,
            channelId: channelFilter !== "all" ? channelFilter : undefined,
            paymentMethod: paymentParam,
            fromDate: fromParam,
            toDate: toParam,
            sortBy:
              serverSortCol === "amount" ? "total_amount" : "transaction_date",
            sortOrder: serverSortDir,
          });
          if (cancelled) return;
          setServerRows(res.items);
          setSalesSummary(res.summary);
          setServerPagination(res.pagination);
        } else {
          const res = await fetchSuperadminIncomesPage({
            page: serverPage,
            limit: serverLimit,
            search: debouncedSearch || undefined,
            status: statusParam,
            categoryId: categoryFilter !== "all" ? categoryFilter : undefined,
            incomeClass:
              incomeClassFilter !== "all" ? incomeClassFilter : undefined,
            paymentMethod: paymentParam,
            fromDate: fromParam,
            toDate: toParam,
            sortBy: serverSortCol === "amount" ? "amount" : "transaction_date",
            sortOrder: serverSortDir,
          });
          if (cancelled) return;
          setServerRows(res.items);
          setNonSaleSummary(res.summary);
          setServerPagination(res.pagination);
        }
      } catch (error) {
        if (cancelled) return;
        setServerError(
          error instanceof Error
            ? error.message
            : "Gagal memuat daftar pemasukan dari server.",
        );
      } finally {
        if (!cancelled) setServerLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    isApiMode,
    ledgerTab,
    serverPage,
    serverLimit,
    debouncedSearch,
    statusFilter,
    channelFilter,
    categoryFilter,
    incomeClassFilter,
    paymentFilter,
    dateRange.fromDate,
    dateRange.toDate,
    serverSortCol,
    serverSortDir,
    reloadTick,
  ]);

  const activeIncomeCategories = useMemo(
    () => incomeCategories.filter((c) => c.isActive),
    [incomeCategories],
  );

  const activeBranches = useMemo(
    () => consignmentBranches.filter((b) => b.isActive),
    [consignmentBranches],
  );

  const eventPeriodOptions = useMemo(() => {
    const list: Array<{
      periodId: string;
      eventId: string;
      eventName: string;
      location: string;
      dateRange: string;
      startsAt: string;
    }> = [];
    for (const evt of events) {
      for (const period of evt.periods) {
        list.push({
          periodId: period.id,
          eventId: evt.id,
          eventName: evt.name,
          location: period.location,
          dateRange: formatEventDateRangeShort(period.startsAt, period.endsAt),
          startsAt: period.startsAt,
        });
      }
    }
    return list.sort(
      (a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime(),
    );
  }, [events]);

  const itemCounterRef = useRef(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const makeInitialItem = (): SaleItemDraft => {
    const firstProd = products[0];
    itemCounterRef.current += 1;
    return {
      id: `draft-${itemCounterRef.current}`,
      source: firstProd ? "CATALOG" : "CUSTOM",
      refId: firstProd?.id ?? "",
      name: firstProd?.name ?? "",
      customDetails: "",
      quantity: "1",
      unitPrice: firstProd ? formatThousandsId(firstProd.unitPrice) : "",
      unitHpp: firstProd ? formatThousandsId(firstProd.hpp) : "0",
    };
  };

  const [form, setForm] = useState({
    dateKey: todayKey,
    transactionTime: "",
    kind: "SALE" as "SALE" | "NON_SALE",
    categoryId: "",
    channel: "WHATSAPP" as SalesChannel,
    branchId: "",
    periodId: "",
    referenceLabel: "",
    paymentMethod: "TRANSFER" as PaymentMethod,
    // Khusus NON_SALE
    nonSaleSummary: "",
    nonSaleAmount: "",
  });

  // Modal Koreksi (Edit) Pemasukan / Penjualan
  const [editingIncome, setEditingIncome] = useState<SuperadminIncome | null>(
    null,
  );
  const [editForm, setEditForm] = useState({
    dateKey: todayKey,
    paymentMethod: "TRANSFER" as PaymentMethod,
    categoryId: "",
    amount: "",
    description: "",
    customerName: "",
    customerWhatsapp: "",
    branchId: "",
    reason: "",
  });
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});

  const [saleItems, setSaleItems] = useState<SaleItemDraft[]>(() => {
    const firstProd = products[0];
    return [
      {
        id: "draft-1",
        source: firstProd ? "CATALOG" : "CUSTOM",
        refId: firstProd?.id ?? "",
        name: firstProd?.name ?? "",
        customDetails: "",
        quantity: "1",
        unitPrice: firstProd ? formatThousandsId(firstProd.unitPrice) : "",
        unitHpp: firstProd ? formatThousandsId(firstProd.hpp) : "0",
      },
    ];
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const filtered = useMemo(() => {
    if (isApiMode) return serverRows;
    return incomes.filter((inc) => {
      if (inc.kind !== ledgerTab) return false;
      if (
        ledgerTab === "SALE" &&
        channelFilter !== "all" &&
        inc.channel !== channelFilter
      ) {
        return false;
      }
      if (
        ledgerTab === "NON_SALE" &&
        categoryFilter !== "all" &&
        inc.categoryId !== categoryFilter
      ) {
        return false;
      }
      if (
        ledgerTab === "NON_SALE" &&
        incomeClassFilter !== "all" &&
        inc.incomeClass !== incomeClassFilter
      ) {
        return false;
      }
      if (paymentFilter !== "all" && inc.paymentMethod !== paymentFilter) {
        return false;
      }
      if (statusFilter !== "all" && inc.status !== statusFilter) return false;
      if (dateRange.fromDate && inc.dateKey < dateRange.fromDate) return false;
      if (dateRange.toDate && inc.dateKey > dateRange.toDate) return false;
      return true;
    });
  }, [
    isApiMode,
    serverRows,
    incomes,
    ledgerTab,
    channelFilter,
    categoryFilter,
    incomeClassFilter,
    paymentFilter,
    statusFilter,
    dateRange.fromDate,
    dateRange.toDate,
  ]);

  const stats = useMemo(() => {
    if (isApiMode) {
      if (ledgerTab === "SALE") {
        return {
          primaryAmount: salesSummary.totalRevenue,
          secondaryAmount: salesSummary.totalGrossMargin,
          postedCount: salesSummary.postedTransactions,
          voidCount: salesSummary.voidTransactions,
          capitalAmount: 0,
        };
      }
      return {
        primaryAmount: nonSaleSummary.totalPostedAmount,
        secondaryAmount: nonSaleSummary.totalOtherRevenue,
        postedCount: nonSaleSummary.postedTransactions,
        voidCount: nonSaleSummary.voidTransactions,
        capitalAmount: nonSaleSummary.totalCapital,
      };
    }

    const scoped = incomes.filter((i) => {
      if (i.kind !== ledgerTab) return false;
      if (dateRange.fromDate && i.dateKey < dateRange.fromDate) return false;
      if (dateRange.toDate && i.dateKey > dateRange.toDate) return false;
      return true;
    });
    const posted = scoped.filter((i) => i.status === "POSTED");
    const voided = scoped.filter((i) => i.status === "VOID");
    const totalAmount = posted.reduce((s, i) => s + i.totalAmount, 0);
    const totalHpp = posted.reduce((s, i) => s + i.estimatedHppTotal, 0);
    const otherRev = posted
      .filter((i) => i.incomeClass !== "CAPITAL")
      .reduce((s, i) => s + i.totalAmount, 0);
    const capital = posted
      .filter((i) => i.incomeClass === "CAPITAL")
      .reduce((s, i) => s + i.totalAmount, 0);

    return {
      primaryAmount: totalAmount,
      secondaryAmount:
        ledgerTab === "SALE" ? totalAmount - totalHpp : otherRev,
      postedCount: posted.length,
      voidCount: voided.length,
      capitalAmount: capital,
    };
  }, [
    isApiMode,
    ledgerTab,
    salesSummary,
    nonSaleSummary,
    incomes,
    dateRange.fromDate,
    dateRange.toDate,
  ]);

  // Hitungan live untuk ringkasan multi-item di modal
  const liveTotals = useMemo(() => {
    if (form.kind === "NON_SALE") {
      const total = parseFormattedNumber(form.nonSaleAmount);
      return {
        totalQty: 1,
        totalAmount: total,
        totalHpp: 0,
        estMargin: total,
      };
    }

    let totalQty = 0;
    let totalAmount = 0;
    let totalHpp = 0;
    for (const item of saleItems) {
      const qty = parseFormattedNumber(item.quantity);
      const price = parseFormattedNumber(item.unitPrice);
      const hpp = parseFormattedNumber(item.unitHpp);
      totalQty += qty;
      totalAmount += qty * price;
      totalHpp += qty * hpp;
    }
    return {
      totalQty,
      totalAmount,
      totalHpp,
      estMargin: totalAmount - totalHpp,
    };
  }, [form.kind, form.nonSaleAmount, saleItems]);

  function resetAllFormFields() {
    setForm({
      dateKey: todayKey,
      transactionTime: "",
      kind: "SALE",
      categoryId: activeIncomeCategories[0]?.id ?? "",
      channel: "WHATSAPP",
      branchId: "",
      periodId: "",
      referenceLabel: "",
      paymentMethod: "TRANSFER",
      nonSaleSummary: "",
      nonSaleAmount: "",
    });
    setSaleItems([makeInitialItem()]);
    setErrors({});
  }

  function openEditModal(inc: SuperadminIncome) {
    setEditingIncome(inc);
    setEditForm({
      dateKey: inc.dateKey,
      paymentMethod: inc.paymentMethod,
      categoryId: inc.categoryId ?? activeIncomeCategories[0]?.id ?? "",
      amount: formatThousandsId(String(inc.totalAmount)),
      description: inc.itemsSummary,
      customerName: inc.customerName ?? "",
      customerWhatsapp: inc.customerWhatsapp
        ? formatPhoneId(inc.customerWhatsapp)
        : "",
      branchId: inc.branchId ?? "",
      reason: "",
    });
    setEditErrors({});
  }

  function handleEditSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingIncome) return;
    const errs: Record<string, string> = {};
    if (!editForm.dateKey) errs.dateKey = "Tanggal transaksi wajib diisi.";
    const reasonErr = validateRequiredText(
      editForm.reason,
      "Alasan koreksi",
      5,
      240,
    );
    if (reasonErr) errs.reason = reasonErr;

    let parsedAmount: number | undefined;
    if (editingIncome.kind === "NON_SALE") {
      const amtRes = validatePositiveInt(
        stripNonDigits(editForm.amount),
        "Nominal pemasukan",
        1_000_000_000,
      );
      if (amtRes.error || amtRes.value === null) {
        errs.amount = amtRes.error ?? "Nominal tidak valid.";
      } else {
        parsedAmount = amtRes.value;
      }
      const descErr = validateRequiredText(
        editForm.description,
        "Keterangan pemasukan",
        3,
        240,
      );
      if (descErr) errs.description = descErr;
    } else if (editingIncome.channel === "TRANSMART" && !editForm.branchId) {
      errs.branchId = "Pilih cabang Transmart terlebih dahulu.";
    }

    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      return;
    }

    const target = editingIncome;
    const chosenBranch =
      target.channel === "TRANSMART"
        ? consignmentBranches.find((b) => b.id === editForm.branchId) ?? null
        : null;
    const chosenCategory =
      target.kind === "NON_SALE"
        ? incomeCategories.find((c) => c.id === editForm.categoryId) ?? null
        : null;

    const payload =
      target.kind === "NON_SALE"
        ? {
            dateKey: editForm.dateKey,
            paymentMethod: editForm.paymentMethod,
            categoryId: chosenCategory?.id || undefined,
            amount: parsedAmount,
            description: editForm.description.trim(),
            reason: editForm.reason.trim(),
          }
        : {
            dateKey: editForm.dateKey,
            paymentMethod: editForm.paymentMethod,
            customerName: editForm.customerName.trim() || null,
            customerWhatsapp: editForm.customerWhatsapp.trim() || null,
            branchId:
              target.channel === "TRANSMART"
                ? (chosenBranch?.id ?? null)
                : undefined,
            branchName:
              target.channel === "TRANSMART"
                ? (chosenBranch?.name ?? null)
                : undefined,
            reason: editForm.reason.trim(),
          };

    const changes = [
      { field: "Tanggal", before: target.dateKey, after: payload.dateKey },
      {
        field: "Metode bayar",
        before: PAYMENT_LABELS[target.paymentMethod],
        after: PAYMENT_LABELS[payload.paymentMethod],
      },
      ...(target.kind === "NON_SALE" && parsedAmount !== undefined
        ? [
            {
              field: "Nominal",
              before: formatRupiah(target.totalAmount),
              after: formatRupiah(parsedAmount),
            },
            ...(chosenCategory
              ? [
                  {
                    field: "Kategori",
                    before: target.referenceLabel,
                    after: chosenCategory.name,
                  },
                ]
              : []),
          ]
        : [
            ...(chosenBranch
              ? [
                  {
                    field: "Cabang Transmart",
                    before: target.branchName ?? "–",
                    after: chosenBranch.name,
                  },
                ]
              : []),
            ...(editForm.customerName.trim()
              ? [
                  {
                    field: "Nama pembeli",
                    before: target.customerName ?? "–",
                    after: editForm.customerName.trim(),
                  },
                ]
              : []),
          ]),
      { field: "Alasan koreksi", before: null, after: payload.reason },
    ];

    setEditingIncome(null);
    setConfirmConfig({
      title: `Simpan koreksi ${target.kind === "NON_SALE" ? "pemasukan" : "penjualan"}?`,
      description:
        "Koreksi akan memperbarui catatan aktif dan tersimpan di jejak audit dengan alasan yang Anda tuliskan.",
      confirmLabel: "Simpan Koreksi",
      onBack: () => setEditingIncome(target),
      changes,
      onConfirm: async () => {
        const res = await updateIncome(target.id, payload, target);
        setFeedback(res);
        if (res.ok && isApiMode) reloadServerPage();
      },
    });
  }

  function handleAddItem() {
    setSaleItems((prev) =>
      prev.length >= MAX_SALE_ITEMS ? prev : [...prev, makeInitialItem()],
    );
  }

  function handleRemoveItem(id: string) {
    setSaleItems((prev) => (prev.length > 1 ? prev.filter((i) => i.id !== id) : prev));
  }

  function handleItemSourceChange(
    id: string,
    nextSource: "CATALOG" | "SNACKBOX" | "CUSTOM",
  ) {
    setSaleItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (nextSource === "CATALOG") {
          const p = products[0];
          return {
            ...item,
            source: "CATALOG",
            refId: p?.id ?? "",
            name: p?.name ?? "",
            customDetails: "",
            unitPrice: p ? formatThousandsId(p.unitPrice) : "",
            unitHpp: p ? formatThousandsId(p.hpp) : "0",
          };
        }
        if (nextSource === "SNACKBOX") {
          const box = snackBoxes[0];
          const estHpp = box
            ? Math.round(box.pricePerPiece * 0.55) + box.packagingCost
            : 0;
          return {
            ...item,
            source: "SNACKBOX",
            refId: box?.id ?? "",
            name: box?.name ?? "",
            customDetails: box ? box.contents.join(", ") : "",
            unitPrice: box ? formatThousandsId(box.pricePerPiece) : "",
            unitHpp: box ? formatThousandsId(estHpp) : "0",
          };
        }
        return {
          ...item,
          source: "CUSTOM",
          refId: "",
          name: "",
          customDetails: "",
          unitPrice: "",
          unitHpp: "0",
        };
      }),
    );
  }

  function handleSelectCatalogRef(id: string, refId: string) {
    setSaleItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (item.source === "CATALOG") {
          const p = products.find((x) => x.id === refId);
          if (!p) return item;
          return {
            ...item,
            refId: p.id,
            name: p.name,
            unitPrice: formatThousandsId(p.unitPrice),
            unitHpp: formatThousandsId(p.hpp),
          };
        }
        if (item.source === "SNACKBOX") {
          const box = snackBoxes.find((x) => x.id === refId);
          if (!box) return item;
          const estHpp = Math.round(box.pricePerPiece * 0.55) + box.packagingCost;
          return {
            ...item,
            refId: box.id,
            name: box.name,
            customDetails: box.contents.join(", "),
            unitPrice: formatThousandsId(box.pricePerPiece),
            unitHpp: formatThousandsId(estHpp),
          };
        }
        return item;
      }),
    );
  }

  function handleAppendCustomComponent(itemId: string, label: string) {
    setSaleItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const current = item.customDetails
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (current.some((c) => c.toLowerCase() === label.toLowerCase())) {
          return item;
        }
        return {
          ...item,
          customDetails: [...current, label].join(", "),
        };
      }),
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};

    if (!form.dateKey) errs.dateKey = "Tanggal transaksi wajib diisi.";
    if (form.kind === "SALE" && form.transactionTime.trim()) {
      const candidateMs = new Date(
        `${form.dateKey}T${form.transactionTime.trim()}:00+07:00`,
      ).getTime();
      if (Number.isNaN(candidateMs)) {
        errs.transactionTime = "Format jam transaksi tidak valid.";
      } else if (candidateMs > Date.now() + 60_000) {
        errs.transactionTime =
          "Jam transaksi tidak boleh melebihi waktu saat ini (WIB).";
      }
    }

    const selectedBranch =
      form.channel === "TRANSMART"
        ? activeBranches.find((b) => b.id === form.branchId) ?? null
        : null;
    const selectedEventPeriod =
      form.channel === "EVENT"
        ? eventPeriodOptions.find((ep) => ep.periodId === form.periodId) ?? null
        : null;

    if (form.channel === "TRANSMART" && !selectedBranch) {
      errs.branchId = "Pilih cabang Transmart terlebih dahulu.";
    }
    if (form.channel === "EVENT" && !selectedEventPeriod) {
      errs.periodId = "Pilih event dan periode terlebih dahulu.";
    }

    const extraNote = form.referenceLabel.trim();
    if (form.channel !== "TRANSMART" && form.channel !== "EVENT") {
      const refErr = validateRequiredText(
        form.referenceLabel,
        "Referensi / Pembeli / Instansi",
        3,
        120,
      );
      if (refErr) errs.referenceLabel = refErr;
    }

    const resolvedReferenceLabel =
      form.channel === "TRANSMART" && selectedBranch
        ? extraNote
          ? `${selectedBranch.name} · ${extraNote}`
          : selectedBranch.name
        : form.channel === "EVENT" && selectedEventPeriod
          ? extraNote
            ? `${selectedEventPeriod.eventName} · ${extraNote}`
            : selectedEventPeriod.eventName
          : extraNote;

    if (form.kind === "NON_SALE") {
      const sumErr = validateRequiredText(
        form.nonSaleSummary,
        "Keterangan pemasukan",
        3,
        220,
      );
      if (sumErr) errs.nonSaleSummary = sumErr;

      const amtRes = validatePositiveInt(
        stripNonDigits(form.nonSaleAmount),
        "Nominal pemasukan",
        1_000_000_000,
      );
      if (amtRes.error) errs.nonSaleAmount = amtRes.error;

      if (Object.keys(errs).length > 0 || amtRes.value === null) {
        setErrors(errs);
        return;
      }

      const resolvedCategoryId =
        form.categoryId || activeIncomeCategories[0]?.id || null;
      const resolvedCategory = activeIncomeCategories.find(
        (c) => c.id === resolvedCategoryId,
      );

      const payload = {
        dateKey: form.dateKey,
        kind: "NON_SALE" as const,
        categoryId: resolvedCategoryId,
        channel: form.channel,
        branchId: selectedBranch?.id ?? null,
        branchName: selectedBranch?.name ?? null,
        periodId: selectedEventPeriod?.periodId ?? null,
        eventName: selectedEventPeriod?.eventName ?? null,
        referenceLabel:
          resolvedCategory && !extraNote
            ? resolvedCategory.name
            : resolvedReferenceLabel || resolvedCategory?.name || "Pemasukan Lain",
        itemsSummary: form.nonSaleSummary.trim(),
        quantity: 1,
        totalAmount: amtRes.value,
        estimatedHppTotal: 0,
        paymentMethod: form.paymentMethod,
      };

      setModalOpen(false);
      setConfirmConfig({
        title: "Konfirmasi Catatan Pemasukan",
        description:
          "Periksa kembali rincian pemasukan non-penjualan sebelum disimpan.",
        confirmLabel: "Catat Penjualan",
        onBack: () => setModalOpen(true),
        customContent: (
          <div className="rounded-control border border-ink/15 bg-surface-subtle p-4">
            <div className="flex items-center justify-between border-b border-dashed border-ink/25 pb-2.5">
              <span className="type-meta font-bold text-ink">
                RINGKASAN PEMASUKAN
              </span>
              <span className="type-meta tabular-nums text-muted">
                {payload.dateKey} · {CHANNEL_LABEL_MAP[payload.channel]}
              </span>
            </div>
            <div className="mt-3 space-y-1.5 type-secondary text-ink">
              <p>
                <span className="text-muted">Referensi:</span>{" "}
                <strong>{payload.referenceLabel}</strong>
              </p>
              <p>
                <span className="text-muted">Keterangan:</span>{" "}
                {payload.itemsSummary}
              </p>
              <p>
                <span className="text-muted">Metode bayar:</span>{" "}
                {PAYMENT_LABELS[payload.paymentMethod]}
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-dashed border-ink/25 pt-2.5">
              <span className="type-secondary font-bold text-ink">
                Total Nominal
              </span>
              <span className="text-lg font-bold tabular-nums text-primary">
                {formatRupiah(payload.totalAmount)}
              </span>
            </div>
          </div>
        ),
        onConfirm: async () => {
          const res = await createIncome(payload);
          setFeedback(res);
          resetAllFormFields();
          if (res.ok && isApiMode) {
            setLedgerTab("NON_SALE");
            setServerPage(1);
            reloadServerPage();
          }
        },
      });
      return;
    }

    // Validasi multi-item penjualan
    const parsedItems: IncomeSaleLineItem[] = [];
    saleItems.forEach((item, idx) => {
      const prefix = `item-${idx}`;
      const nameErr = validateRequiredText(
        item.name,
        `Nama item #${idx + 1}`,
        2,
        120,
      );
      if (nameErr) errs[`${prefix}-name`] = nameErr;

      const qtyRes = validatePositiveInt(
        stripNonDigits(item.quantity),
        `Jumlah item #${idx + 1}`,
        100_000,
      );
      if (qtyRes.error) errs[`${prefix}-qty`] = qtyRes.error;

      const priceRes = validatePositiveInt(
        stripNonDigits(item.unitPrice),
        `Harga satuan item #${idx + 1}`,
        100_000_000,
      );
      if (priceRes.error) errs[`${prefix}-price`] = priceRes.error;

      const hppRes = validateNonNegativeInt(
        stripNonDigits(item.unitHpp || "0"),
        `Estimasi HPP item #${idx + 1}`,
      );
      if (hppRes.error) errs[`${prefix}-hpp`] = hppRes.error;

      if (
        !nameErr &&
        qtyRes.value !== null &&
        priceRes.value !== null &&
        hppRes.value !== null
      ) {
        parsedItems.push({
          id: item.id,
          source: item.source,
          name: item.name.trim(),
          customDetails: item.customDetails.trim() || undefined,
          quantity: qtyRes.value,
          unitPrice: priceRes.value,
          unitHpp: hppRes.value,
        });
      }
    });

    if (Object.keys(errs).length > 0 || parsedItems.length === 0) {
      setErrors(errs);
      return;
    }

    const totalQty = parsedItems.reduce((s, i) => s + i.quantity, 0);
    const totalAmount = parsedItems.reduce(
      (s, i) => s + i.quantity * i.unitPrice,
      0,
    );
    const totalHpp = parsedItems.reduce(
      (s, i) => s + i.quantity * i.unitHpp,
      0,
    );
    const itemsSummary = parsedItems
      .map((i) =>
        i.customDetails
          ? `${i.name} (${i.quantity}x · isi: ${i.customDetails})`
          : `${i.name} (${i.quantity}x)`,
      )
      .join(", ");

    const payload = {
      dateKey: form.dateKey,
      transactionTime: form.transactionTime.trim() || undefined,
      kind: "SALE" as const,
      channel: form.channel,
      branchId: selectedBranch?.id ?? null,
      branchName: selectedBranch?.name ?? null,
      periodId: selectedEventPeriod?.periodId ?? null,
      eventName: selectedEventPeriod?.eventName ?? null,
      referenceLabel: resolvedReferenceLabel,
      itemsSummary,
      lineItems: parsedItems,
      quantity: totalQty,
      totalAmount,
      estimatedHppTotal: totalHpp,
      paymentMethod: form.paymentMethod,
    };

    // Tutup modal sementara lalu tampilkan Struk Penjualan; jika klik Kembali -> buka lagi modal dengan data utuh!
    setModalOpen(false);
    setConfirmConfig({
      title: "Struk Ringkasan Penjualan",
      description:
        "Periksa daftar item, jumlah, harga satuan, dan total bayar sebelum mencatat transaksi.",
      confirmLabel: "Simpan & Catat Penjualan",
      onBack: () => setModalOpen(true),
      customContent: (
        <div className="rounded-control border border-ink/20 bg-surface-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-ink/25 pb-2.5">
            <div>
              <p className="type-secondary font-bold text-ink">
                {payload.referenceLabel}
              </p>
              <p className="type-meta text-muted">
                {CHANNEL_LABEL_MAP[payload.channel]} ·{" "}
                {PAYMENT_LABELS[payload.paymentMethod]}
              </p>
              {selectedBranch && (
                <p className="mt-0.5 type-meta font-bold text-primary">
                  Cabang: {selectedBranch.name}
                  {selectedBranch.city ? ` (${selectedBranch.city})` : ""}
                </p>
              )}
              {selectedEventPeriod && (
                <p className="mt-0.5 type-meta font-bold text-primary">
                  Event: {selectedEventPeriod.eventName} ·{" "}
                  {selectedEventPeriod.dateRange}
                </p>
              )}
            </div>
            <span className="type-meta font-bold tabular-nums text-ink">
              {payload.dateKey}
              {payload.transactionTime ? ` · ${payload.transactionTime} WIB` : ""}
            </span>
          </div>

          <ul className="mt-3 divide-y divide-ink/10">
            {parsedItems.map((item) => (
              <li key={item.id} className="py-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="type-secondary font-bold text-ink">
                      {item.name}
                    </p>
                    {item.customDetails && (
                      <p className="type-meta text-muted">
                        Isian: {item.customDetails}
                      </p>
                    )}
                    <p className="type-meta tabular-nums text-muted">
                      {item.quantity} × {formatRupiah(item.unitPrice)}
                    </p>
                  </div>
                  <span className="shrink-0 type-secondary font-bold tabular-nums text-ink">
                    {formatRupiah(item.quantity * item.unitPrice)}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-3 space-y-1.5 border-t border-dashed border-ink/25 pt-3">
            <div className="flex items-center justify-between type-meta text-muted">
              <span>Total item</span>
              <span className="font-bold tabular-nums text-ink">
                {totalQty} pcs/box ({parsedItems.length} baris item)
              </span>
            </div>
            <div className="flex items-center justify-between type-meta text-muted">
              <span>Total estimasi HPP</span>
              <span className="tabular-nums">{formatRupiah(totalHpp)}</span>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="type-label text-ink">Total Harga</span>
              <span className="text-lg font-bold tabular-nums text-primary">
                {formatRupiah(totalAmount)}
              </span>
            </div>
          </div>
        </div>
      ),
      onConfirm: async () => {
        const res = await createIncome(payload);
        setFeedback(res);
        resetAllFormFields();
        if (res.ok && isApiMode) {
          setLedgerTab("SALE");
          setServerPage(1);
          reloadServerPage();
        }
      },
    });
  }

  function requestVoid(inc: SuperadminIncome) {
    setConfirmConfig({
      title: `Batalkan (Void) pemasukan ${formatRupiah(inc.totalAmount)}?`,
      description:
        "Catatan tidak dihapus permanen melainkan ditandai Void agar jejak audit keuangan tetap utuh dan tidak dihitung ke dalam omzet.",
      confirmLabel: "Batalkan (Void)",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Alasan pembatalan (Void)",
      reasonPlaceholder:
        "Contoh: Nominal salah ketik atau transaksi tercatat ganda…",
      changes: [
        {
          field: "Referensi",
          before: inc.referenceLabel,
          after: inc.referenceLabel,
        },
        {
          field: "Status catatan",
          before: "Aktif (Posted)",
          after: "Dibatalkan (Void)",
        },
      ],
      onConfirm: async (reason) => {
        const res = await voidIncome(inc.id, reason ?? "", inc);
        setFeedback(res);
        if (res.ok && isApiMode) reloadServerPage();
      },
    });
  }

  const columns: DataTableColumn<SuperadminIncome>[] = [
    {
      id: "dateKey",
      header: "Tanggal",
      initialWidth: 115,
      serverSortable: true,
      sortValue: (i) => i.recordedAt,
      cell: (i) => {
        const isDateOnly = i.kind === "SALE" && i.timingBasis === "DATE_ONLY";
        const timeLabel = isDateOnly
          ? "Rekap harian"
          : formatWibTime(i.recordedAt);
        return (
          <div className="tabular-nums">
            <p className="font-bold text-ink">{i.dateKey}</p>
            <p className="type-meta text-muted">{timeLabel}</p>
          </div>
        );
      },
    },
    {
      id: "channel",
      header: "Kanal & Referensi",
      initialWidth: 300,
      minWidth: 210,
      sortValue: (i) => `${i.channel}-${i.referenceLabel}`,
      cell: (i) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-surface-subtle px-2 py-0.5 type-meta font-bold text-ink">
              {CHANNEL_LABEL_MAP[i.channel]}
            </span>
            {i.kind === "NON_SALE" && (
              <span className="rounded-full bg-surface-warm px-2 py-0.5 type-meta font-bold text-ink">
                Non-Penjualan
              </span>
            )}
          </div>
          <p className="mt-1 font-bold text-ink">{i.referenceLabel}</p>
          <p className="type-meta text-muted">{i.itemsSummary}</p>
          {i.voidReason && (
            <p className="mt-1 type-meta font-bold text-danger">
              Alasan Void: {i.voidReason}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "qty",
      header: "Qty",
      align: "right",
      initialWidth: 80,
      sortValue: (i) => i.quantity,
      cell: (i) => <span>{i.quantity}</span>,
    },
    {
      id: "amount",
      header: "Nominal",
      align: "right",
      initialWidth: 150,
      serverSortable: true,
      sortValue: (i) => i.totalAmount,
      cell: (i) => (
        <div>
          <p
            className={cn(
              "font-bold",
              i.status === "VOID" ? "text-muted line-through" : "text-ink",
            )}
          >
            {formatRupiah(i.totalAmount)}
          </p>
          <p className="type-meta text-muted">
            {PAYMENT_LABELS[i.paymentMethod]} · {i.recordedBy}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 115,
      sortValue: (i) => i.status,
      cell: (i) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            i.status === "POSTED"
              ? "bg-secondary text-cream"
              : "border border-danger/40 bg-surface-card text-danger",
          )}
        >
          {i.status === "POSTED" ? "Aktif" : "Void"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 190,
      cell: (i) =>
        i.status === "POSTED" ? (
          <div className="inline-flex items-center justify-end gap-1.5 md:flex-nowrap">
            <Tooltip label="Koreksi metadata / nominal transaksi">
              <button
                type="button"
                onClick={() => openEditModal(i)}
                aria-label={`Koreksi transaksi ${i.referenceLabel}`}
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-control border border-ink/30 bg-surface-card px-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle md:h-8 md:min-h-8"
              >
                <Pencil aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Koreksi</span>
              </button>
            </Tooltip>
            <Tooltip label="Batalkan (Void) transaksi ini">
              <button
                type="button"
                onClick={() => requestVoid(i)}
                aria-label={`Batalkan (Void) ${i.referenceLabel}`}
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-control border border-danger/40 bg-surface-card px-2.5 type-meta font-bold text-danger transition-colors duration-150 hover:bg-danger hover:text-cream md:h-8 md:min-h-8"
              >
                <Ban aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Void</span>
              </button>
            </Tooltip>
          </div>
        ) : (
          <span className="type-meta text-muted">–</span>
        ),
    },
  ];

  // Opsi ter-memoisasi untuk SearchableSelect pada form pencatatan penjualan
  const productSelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: `${p.categoryLabel} · HPP ${formatRupiah(p.hpp)}`,
        badge: formatRupiah(p.unitPrice),
      })),
    [products],
  );

  const snackBoxSelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      snackBoxes.map((b) => ({
        value: b.id,
        label: b.name,
        sublabel: b.contents.slice(0, 3).join(", "),
        badge: `${formatRupiah(b.pricePerPiece)}/box`,
      })),
    [snackBoxes],
  );

  const branchSelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      activeBranches.map((b) => ({
        value: b.id,
        label: b.name,
        sublabel: b.city || b.partnerName || undefined,
      })),
    [activeBranches],
  );

  const allBranchSelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      consignmentBranches.map((b) => ({
        value: b.id,
        label: b.name,
        sublabel: b.city || b.partnerName || undefined,
      })),
    [consignmentBranches],
  );

  const eventPeriodSelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      eventPeriodOptions.map((ep) => ({
        value: ep.periodId,
        label: `${ep.eventName} · ${ep.dateRange}`,
        sublabel: ep.location,
      })),
    [eventPeriodOptions],
  );

  const incomeCategorySelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      activeIncomeCategories.map((cat) => ({
        value: cat.id,
        label: cat.name,
        sublabel:
          cat.incomeClass === "CAPITAL"
            ? "Modal / Investasi"
            : "Pendapatan Lain",
      })),
    [activeIncomeCategories],
  );

  // Pilihan cepat komponen isian Snack Box / Custom: prioritas isian khusus snack box, lalu produk terlaris
  const quickCustomChips = useMemo(() => {
    const bestSellers = products
      .filter((p) => p.isBestSeller && p.isAvailable)
      .map((p) => p.name);
    const fallbackProducts = products
      .filter((p) => p.isAvailable)
      .slice(0, 4)
      .map((p) => p.name);
    const names = [
      ...snackItems.map((s) => s.name),
      ...(bestSellers.length > 0 ? bestSellers : fallbackProducts),
    ];
    return [...new Set(names)].slice(0, 8);
  }, [snackItems, products]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Pemasukan &amp; Penjualan</h1>
          <p className="mt-1 hidden type-secondary text-muted sm:block">
            Rekap penjualan lintas kanal dan pemasukan non-penjualan AK Bakery.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-secondary/40 bg-surface-card px-3 type-secondary font-bold text-secondary transition-colors duration-150 hover:bg-secondary hover:text-cream sm:px-4"
          >
            <Download aria-hidden="true" className="size-4 shrink-0" />
            <span>Ekspor Laporan</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setForm((prev) => ({
                ...prev,
                categoryId: prev.categoryId || activeIncomeCategories[0]?.id || "",
              }));
              setErrors({});
              setModalOpen(true);
            }}
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control bg-primary px-3 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover sm:px-4"
          >
            <Plus aria-hidden="true" className="size-4 shrink-0" />
            <span>Catat Penjualan</span>
          </button>
        </div>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {/* Pengalih jenis catatan agar pagination & KPI data.summary 100% akurat per endpoint */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Jenis buku pemasukan"
          tone="accent"
          value={ledgerTab}
          onChange={(next) => {
            setLedgerTab(next);
            setServerPage(1);
            setChannelFilter("all");
            setCategoryFilter("all");
            setIncomeClassFilter("all");
            setPaymentFilter("all");
            setStatusFilter("all");
          }}
          options={[
            { value: "SALE", label: "Penjualan Produk & Snack Box" },
            { value: "NON_SALE", label: "Pemasukan Non-Penjualan" },
          ]}
        />

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/superadmin/referensi?tab=cabang"
            className="inline-flex items-center gap-1 type-meta font-bold text-primary underline-offset-4 transition-colors duration-150 hover:text-primary-hover hover:underline"
          >
            <span>Atur Kategori &amp; Cabang</span>
            <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
          </Link>

          {isApiMode && (
            <button
              type="button"
              disabled={serverLoading}
              onClick={reloadServerPage}
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:opacity-60"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn(
                  "size-3.5 text-primary",
                  serverLoading && "animate-spin",
                )}
              />
              Segarkan
            </button>
          )}
        </div>
      </div>

      <DateRangeFilterBar
        value={dateRange}
        todayKey={todayKey}
        availableYears={availableTransactionYears}
        onChange={(next) => {
          setDateRange(next);
          setServerPage(1);
        }}
      />

      {serverError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-danger/35 bg-danger/5 px-4 py-3"
        >
          <p className="type-secondary font-bold text-danger">{serverError}</p>
          <button
            type="button"
            onClick={reloadServerPage}
            className="hit-target rounded-control border border-danger/40 bg-surface-card px-3 type-meta font-bold text-danger hover:bg-danger hover:text-cream"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* KPI 1 baris pada tablet/desktop; pada mobile kartu utama 1 baris penuh agar nominal Rupiah tidak terpotong */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:gap-4">
        <div className="col-span-2 min-w-0 rounded-panel bg-primary p-3.5 text-cream sm:col-span-1 md:p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-cream/90">
            <Wallet aria-hidden="true" className="size-4 shrink-0 text-cream" />
            <span
              title={ledgerTab === "SALE" ? "Omzet Aktif" : "Total Pemasukan Lain"}
              className="min-w-0 max-w-full truncate"
            >
              {ledgerTab === "SALE" ? "Omzet Aktif" : "Total Pemasukan Lain"}
            </span>
          </p>
          <p className="mt-1.5 text-xl font-bold leading-tight tabular-nums md:text-2xl">
            {formatRupiah(stats.primaryAmount)}
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <TrendingUp
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
            <span
              title={ledgerTab === "SALE" ? "Est. Laba Kotor" : "Pendapatan Lainnya"}
              className="min-w-0 max-w-full truncate"
            >
              {ledgerTab === "SALE" ? "Est. Laba Kotor" : "Pendapatan Lainnya"}
            </span>
          </p>
          <p className="mt-1.5 text-base font-bold leading-tight tabular-nums text-success md:text-2xl">
            {formatRupiah(stats.secondaryAmount)}
          </p>
          {ledgerTab === "NON_SALE" && stats.capitalAmount > 0 && (
            <p className="type-meta tabular-nums text-muted">
              Modal: {formatRupiah(stats.capitalAmount)}
            </p>
          )}
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Receipt aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span title="Transaksi" className="min-w-0 max-w-full truncate">
              Transaksi
            </span>
          </p>
          <p className="mt-1.5 text-base font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {stats.postedCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Aktif
            </span>
          </p>
          <p className="type-meta tabular-nums text-muted">
            {stats.voidCount} Void
          </p>
        </div>
      </div>

      <p className="hidden items-center gap-1.5 type-meta text-muted sm:flex">
        <Info aria-hidden="true" className="size-4 shrink-0" />
        <span>
          Transaksi audit-safe: catatan salah tidak dihapus permanen melainkan
          ditandai Void dengan alasan wajib.
        </span>
      </p>

      <SuperadminDataTable
        rows={filtered}
        getRowId={(i) => i.id}
        columns={columns}
        defaultSortColumnId="dateKey"
        defaultSortDirection="desc"
        defaultPageSize={20}
        caption="Tabel pemasukan dan penjualan AK Bakery"
        searchPlaceholder={
          ledgerTab === "SALE"
            ? "Cari cabang, event, pelanggan, atau nama produk…"
            : "Cari kategori atau keterangan pemasukan…"
        }
        searchFilter={(i, q) =>
          i.referenceLabel.toLowerCase().includes(q) ||
          i.itemsSummary.toLowerCase().includes(q) ||
          i.recordedBy.toLowerCase().includes(q)
        }
        server={
          isApiMode
            ? {
                page: serverPagination.page,
                pageSize: serverLimit,
                totalItems: serverPagination.total,
                totalPages: serverPagination.totalPages,
                search: serverSearchInput,
                sortColId: serverSortCol,
                sortDir: serverSortDir,
                loading: serverLoading,
                onPageChange: (nextPage) => setServerPage(nextPage),
                onPageSizeChange: (nextSize) => {
                  setServerLimit(nextSize);
                  setServerPage(1);
                },
                onSearchChange: (nextQuery) => {
                  setServerSearchInput(nextQuery);
                  setServerPage(1);
                },
                onSortChange: (colId, dir) => {
                  if (colId === "dateKey" || colId === "amount") {
                    setServerSortCol(colId);
                    setServerSortDir(dir);
                    setServerPage(1);
                  }
                },
              }
            : undefined
        }
        hasActiveExternalFilters={
          channelFilter !== "all" ||
          categoryFilter !== "all" ||
          incomeClassFilter !== "all" ||
          paymentFilter !== "all" ||
          statusFilter !== "all" ||
          dateRange.preset !== "ALL"
        }
        onResetExternalFilters={() => {
          setChannelFilter("all");
          setCategoryFilter("all");
          setIncomeClassFilter("all");
          setPaymentFilter("all");
          setStatusFilter("all");
          setDateRange(INITIAL_DATE_RANGE);
          setServerPage(1);
        }}
        rowHighlight={(i) => (i.status === "VOID" ? "danger" : "default")}
        filterControls={
          <>
            {ledgerTab === "SALE" ? (
              <select
                aria-label="Filter kanal penjualan"
                value={channelFilter}
                onChange={(e) => {
                  setChannelFilter(e.target.value);
                  setServerPage(1);
                }}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
              >
                <option value="all">Semua kanal</option>
                {isApiMode && salesChannelRecords.length > 0
                  ? salesChannelRecords.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))
                  : CHANNEL_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
              </select>
            ) : (
              <>
                <select
                  aria-label="Filter kategori pemasukan"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setServerPage(1);
                  }}
                  className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
                >
                  <option value="all">Semua kategori</option>
                  {incomeCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter klasifikasi pemasukan"
                  value={incomeClassFilter}
                  onChange={(e) => {
                    setIncomeClassFilter(
                      e.target.value as "all" | IncomeClass,
                    );
                    setServerPage(1);
                  }}
                  className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
                >
                  <option value="all">Semua klasifikasi</option>
                  {enumEntries(INCOME_CLASS_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </>
            )}

            <select
              aria-label="Filter metode pembayaran"
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value as "all" | PaymentMethod);
                setServerPage(1);
              }}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua metode</option>
              {enumEntries(PAYMENT_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter status transaksi"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setServerPage(1);
              }}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua status</option>
              <option value="POSTED">Aktif</option>
              <option value="VOID">Dibatalkan (Void)</option>
            </select>
          </>
        }
      />

      {/* Modal Catat Penjualan / Pemasukan — ukuran lega untuk laptop, mendukung multi-item katalog & custom */}
      <FormModalDialog
        open={modalOpen}
        title="Catat Penjualan / Pemasukan"
        subtitle="Tambahkan beberapa item sekaligus — baik dari katalog produk, paket snack box, maupun pesanan custom (hampers, roti loyang, snack box custom)."
        maxWidthClass="w-[min(56rem,calc(100vw-2rem))]"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          {/* Header transaksi — dikelompokkan 2 baris: (1) Konteks transaksi, (2) Waktu transaksi */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Jenis pemasukan
                </label>
                <select
                  value={form.kind}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      kind: e.target.value as "SALE" | "NON_SALE",
                    }))
                  }
                  className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                >
                  <option value="SALE">Penjualan Produk / Snack Box</option>
                  <option value="NON_SALE">Non-Penjualan (DP / Lainnya)</option>
                </select>
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Kanal
                </label>
                <select
                  value={form.channel}
                  onChange={(e) => {
                    const nextChannel = e.target.value as SalesChannel;
                    setForm((f) => ({
                      ...f,
                      channel: nextChannel,
                      branchId: nextChannel === "TRANSMART" ? f.branchId : "",
                      periodId: nextChannel === "EVENT" ? f.periodId : "",
                    }));
                    setErrors((err) => ({
                      ...err,
                      branchId: "",
                      periodId: "",
                      referenceLabel: "",
                    }));
                  }}
                  className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                >
                  {CHANNEL_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Metode pembayaran
                </label>
                <select
                  value={form.paymentMethod}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      paymentMethod: e.target.value as PaymentMethod,
                    }))
                  }
                  className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                >
                  {enumEntries(PAYMENT_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              className={cn(
                "grid grid-cols-1 gap-3",
                form.kind === "SALE" ? "sm:grid-cols-2" : "sm:max-w-xs",
              )}
            >
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Tanggal transaksi <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  value={form.dateKey}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, dateKey: e.target.value }));
                    setErrors((err) => ({
                      ...err,
                      dateKey: "",
                      transactionTime: "",
                    }));
                  }}
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink transition-colors duration-150 focus:border-primary",
                    errors.dateKey ? "border-danger" : "border-ink/25",
                  )}
                />
                {errors.dateKey && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {errors.dateKey}
                  </p>
                )}
              </div>

              {form.kind === "SALE" && (
                <div>
                  <label className="block type-secondary font-bold text-ink">
                    Jam transaksi (WIB){" "}
                    <span className="type-meta font-normal text-muted">
                      (opsional)
                    </span>
                  </label>
                  <input
                    type="time"
                    value={form.transactionTime}
                    onChange={(e) => {
                      setForm((f) => ({
                        ...f,
                        transactionTime: e.target.value,
                      }));
                      setErrors((err) => ({ ...err, transactionTime: "" }));
                    }}
                    className={cn(
                      "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink transition-colors duration-150 focus:border-primary",
                      errors.transactionTime ? "border-danger" : "border-ink/25",
                    )}
                  />
                  {errors.transactionTime ? (
                    <p role="alert" className="mt-1 type-meta text-danger">
                      {errors.transactionTime}
                    </p>
                  ) : (
                    <p className="mt-1 type-meta text-muted">
                      Kosongkan untuk rekap tanggal saja; bila diisi otomatis
                      dikonversi ke UTC standar server.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Pemilihan kondisional berdasarkan kanal: Cabang Transmart / Event & Periode */}
          {form.channel === "TRANSMART" && (
            <div className="grid grid-cols-1 gap-4 rounded-panel border border-primary/25 bg-surface-warm/40 p-4 md:grid-cols-2">
              <div>
                <label className="flex items-center gap-1.5 type-secondary font-bold text-ink">
                  <Store aria-hidden="true" className="size-4 text-primary" />
                  <span>
                    Cabang Transmart <span className="text-danger">*</span>
                  </span>
                </label>
                <SearchableSelect
                  value={form.branchId}
                  onChange={(next) => {
                    setForm((f) => ({ ...f, branchId: next }));
                    setErrors((err) => ({ ...err, branchId: "" }));
                  }}
                  options={branchSelectOptions}
                  placeholder="Pilih cabang Transmart…"
                  searchPlaceholder="Cari nama atau kota cabang…"
                  emptyText="Cabang Transmart tidak ditemukan."
                  className="mt-1"
                  buttonClassName={
                    errors.branchId ? "border-danger" : "border-ink/25"
                  }
                />
                {errors.branchId ? (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {errors.branchId}
                  </p>
                ) : (
                  <p className="mt-1 type-meta text-muted">
                    Data penjualan otomatis terhubung ke cabang konsinyasi
                    terpilih.
                  </p>
                )}
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Catatan / No. Faktur (opsional)
                </label>
                <input
                  type="text"
                  value={form.referenceLabel}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, referenceLabel: e.target.value }))
                  }
                  placeholder="Contoh: Setoran mingguan / Faktur #TM-014"
                  className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                />
              </div>
            </div>
          )}

          {form.channel === "EVENT" && (
            <div className="grid grid-cols-1 gap-4 rounded-panel border border-primary/25 bg-surface-warm/40 p-4 md:grid-cols-2">
              <div>
                <label className="flex items-center gap-1.5 type-secondary font-bold text-ink">
                  <CalendarDays
                    aria-hidden="true"
                    className="size-4 text-primary"
                  />
                  <span>
                    Event &amp; Periode <span className="text-danger">*</span>
                  </span>
                </label>
                <SearchableSelect
                  value={form.periodId}
                  onChange={(next) => {
                    setForm((f) => ({ ...f, periodId: next }));
                    setErrors((err) => ({ ...err, periodId: "" }));
                  }}
                  options={eventPeriodSelectOptions}
                  placeholder="Pilih event & periode…"
                  searchPlaceholder="Cari nama event, tanggal, atau lokasi…"
                  emptyText="Event atau periode tidak ditemukan."
                  className="mt-1"
                  buttonClassName={
                    errors.periodId ? "border-danger" : "border-ink/25"
                  }
                />
                {errors.periodId ? (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {errors.periodId}
                  </p>
                ) : (
                  <p className="mt-1 type-meta text-muted">
                    Digunakan untuk pencatatan susulan (backfill) penjualan
                    booth event.
                  </p>
                )}
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Catatan / Alasan pencatatan (opsional)
                </label>
                <input
                  type="text"
                  value={form.referenceLabel}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, referenceLabel: e.target.value }))
                  }
                  placeholder="Contoh: Rekap manual booth / nama SPG bertugas"
                  className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                />
              </div>
            </div>
          )}

          {form.channel !== "TRANSMART" && form.channel !== "EVENT" && (
            <div>
              <label className="block type-secondary font-bold text-ink">
                Referensi / Pembeli / Instansi{" "}
                <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={form.referenceLabel}
                onChange={(e) => {
                  setForm((f) => ({ ...f, referenceLabel: e.target.value }));
                  setErrors((err) => ({ ...err, referenceLabel: "" }));
                }}
                placeholder={
                  form.channel === "WHATSAPP"
                    ? "Contoh: Ibu Rina (Kemenperin) · Pesanan 100 Box"
                    : `Contoh: Rekap harian ${CHANNEL_LABEL_MAP[form.channel]} Depok`
                }
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary",
                  errors.referenceLabel ? "border-danger" : "border-ink/25",
                )}
              />
              {errors.referenceLabel && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.referenceLabel}
                </p>
              )}
            </div>
          )}

          {form.kind === "NON_SALE" ? (
            <div className="space-y-4 rounded-panel border border-ink/15 bg-surface-subtle p-4">
              {activeIncomeCategories.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="block type-secondary font-bold text-ink">
                      Kategori pemasukan
                    </label>
                    <Link
                      href="/superadmin/referensi?tab=pemasukan"
                      className="type-meta font-bold text-primary hover:underline"
                    >
                      Kelola kategori →
                    </Link>
                  </div>
                  <SearchableSelect
                    value={form.categoryId || activeIncomeCategories[0]?.id || ""}
                    onChange={(next) =>
                      setForm((f) => ({ ...f, categoryId: next }))
                    }
                    options={incomeCategorySelectOptions}
                    placeholder="Pilih kategori pemasukan…"
                    searchPlaceholder="Cari kategori pemasukan…"
                    className="mt-1"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label className="block type-secondary font-bold text-ink">
                    Keterangan pemasukan <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.nonSaleSummary}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, nonSaleSummary: e.target.value }));
                      setErrors((err) => ({ ...err, nonSaleSummary: "" }));
                    }}
                    placeholder="Contoh: Uang muka 50% pesanan 200 box seminar UI"
                    className={cn(
                      "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                      errors.nonSaleSummary ? "border-danger" : "border-ink/50",
                    )}
                  />
                  {errors.nonSaleSummary && (
                    <p role="alert" className="mt-1 type-meta text-danger">
                      {errors.nonSaleSummary}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block type-secondary font-bold text-ink">
                    Nominal (Rp) <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={form.nonSaleAmount}
                    onChange={(e) => {
                      setForm((f) => ({
                        ...f,
                        nonSaleAmount: formatThousandsId(e.target.value),
                      }));
                      setErrors((err) => ({ ...err, nonSaleAmount: "" }));
                    }}
                    placeholder="1.800.000"
                    className={cn(
                      "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                      errors.nonSaleAmount ? "border-danger" : "border-ink/50",
                    )}
                  />
                  {errors.nonSaleAmount && (
                    <p role="alert" className="mt-1 type-meta text-danger">
                      {errors.nonSaleAmount}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="type-label text-ink tabular-nums">
                    Daftar Item Terjual ({saleItems.length} / {MAX_SALE_ITEMS}{" "}
                    baris)
                  </h3>
                  <p className="type-meta text-muted">
                    Pilih produk dari katalog, paket snack box, atau ketik item
                    custom. Maksimal {MAX_SALE_ITEMS} baris per transaksi agar
                    pencatatan tetap cepat dan mudah dicek.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saleItems.length >= MAX_SALE_ITEMS}
                  onClick={handleAddItem}
                  className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary bg-surface-card px-3.5 type-secondary font-bold text-primary transition-colors duration-150 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus aria-hidden="true" className="size-4" />
                  {saleItems.length >= MAX_SALE_ITEMS
                    ? `Maksimal ${MAX_SALE_ITEMS} Item`
                    : "Tambah Item"}
                </button>
              </div>

              {saleItems.length >= MAX_SALE_ITEMS && (
                <p
                  role="status"
                  className="rounded-control border border-warning bg-surface-warm/70 px-3 py-2 type-meta text-ink"
                >
                  Batas {MAX_SALE_ITEMS} jenis item per transaksi tercapai.
                  Untuk rekap lebih dari {MAX_SALE_ITEMS} item, pisahkan menjadi
                  2 catatan transaksi agar mudah diaudit.
                </p>
              )}

              <div className="max-h-[46vh] space-y-3 overflow-y-auto overscroll-contain pr-1">
                {saleItems.map((item, idx) => {
                  const qtyNum = parseFormattedNumber(item.quantity);
                  const priceNum = parseFormattedNumber(item.unitPrice);
                  const hppNum = parseFormattedNumber(item.unitHpp);
                  const rowSubtotal = qtyNum * priceNum;
                  const rowHpp = qtyNum * hppNum;
                  const rowMargin = rowSubtotal - rowHpp;
                  const prefix = `item-${idx}`;

                  const masterProd =
                    item.source === "CATALOG"
                      ? products.find((p) => p.id === item.refId)
                      : undefined;
                  const masterBox =
                    item.source === "SNACKBOX"
                      ? snackBoxes.find((b) => b.id === item.refId)
                      : undefined;
                  const masterPrice =
                    masterProd?.unitPrice ?? masterBox?.pricePerPiece ?? null;
                  const masterHpp =
                    masterProd?.hpp ??
                    (masterBox
                      ? Math.round(masterBox.pricePerPiece * 0.55) +
                        masterBox.packagingCost
                      : null);
                  const isPriceOverridden =
                    masterPrice !== null &&
                    item.unitPrice.trim() !== "" &&
                    priceNum !== masterPrice;
                  const isHppOverridden =
                    masterHpp !== null &&
                    item.unitHpp.trim() !== "" &&
                    hppNum !== masterHpp;

                  return (
                    <div
                      key={item.id}
                      className="rounded-panel border border-ink/15 bg-surface-subtle p-4"
                    >
                      {/* Header Ringkas Item */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/12 pb-2.5">
                        <div className="flex items-center gap-2">
                          <span className="inline-grid size-6 place-items-center rounded-full bg-primary/15 type-meta font-bold tabular-nums text-primary">
                            {idx + 1}
                          </span>
                          <span className="type-secondary font-bold text-ink">
                            Baris Item #{idx + 1}
                          </span>
                        </div>
                        {saleItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            aria-label={`Hapus item #${idx + 1}`}
                            className="hit-target inline-flex items-center gap-1 rounded-control border border-danger/35 bg-surface-card px-3 type-meta font-bold text-danger hover:bg-danger hover:text-cream"
                          >
                            <Trash2 aria-hidden="true" className="size-3.5" />
                            Hapus
                          </button>
                        )}
                      </div>

                      {/* Baris 1: Identitas Produk / Paket / Custom */}
                      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-12">
                        <div className="md:col-span-4">
                          <label className="block type-meta font-bold text-ink">
                            Sumber item
                          </label>
                          <select
                            value={item.source}
                            onChange={(e) =>
                              handleItemSourceChange(
                                item.id,
                                e.target.value as
                                  | "CATALOG"
                                  | "SNACKBOX"
                                  | "CUSTOM",
                              )
                            }
                            className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-2.5 type-secondary text-ink"
                          >
                            <option value="CATALOG">Dari Katalog Produk</option>
                            <option value="SNACKBOX">
                              Dari Paket Snack Box
                            </option>
                            <option value="CUSTOM">
                              Item Custom / Lainnya
                            </option>
                          </select>
                        </div>

                        <div className="md:col-span-8">
                          <label className="block type-meta font-bold text-ink">
                            {item.source === "CATALOG"
                              ? "Pilih produk katalog"
                              : item.source === "SNACKBOX"
                                ? "Pilih paket snack box"
                                : "Nama item custom"}{" "}
                            <span className="text-danger">*</span>
                          </label>

                          {item.source === "CATALOG" ? (
                            <SearchableSelect
                              value={item.refId}
                              onChange={(next) =>
                                handleSelectCatalogRef(item.id, next)
                              }
                              options={productSelectOptions}
                              placeholder="Pilih produk katalog…"
                              searchPlaceholder="Cari nama atau kategori produk…"
                              emptyText="Produk tidak ditemukan."
                              className="mt-1"
                            />
                          ) : item.source === "SNACKBOX" ? (
                            <SearchableSelect
                              value={item.refId}
                              onChange={(next) =>
                                handleSelectCatalogRef(item.id, next)
                              }
                              options={snackBoxSelectOptions}
                              placeholder="Pilih paket snack box…"
                              searchPlaceholder="Cari paket atau isi snack box…"
                              emptyText="Paket snack box tidak ditemukan."
                              className="mt-1"
                            />
                          ) : (
                            <input
                              type="text"
                              value={item.name}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSaleItems((prev) =>
                                  prev.map((x) =>
                                    x.id === item.id ? { ...x, name: val } : x,
                                  ),
                                );
                                setErrors((err) => ({
                                  ...err,
                                  [`${prefix}-name`]: "",
                                }));
                              }}
                              placeholder="Contoh: Snack Box Custom Rapat / Hampers Lebaran / Roti Loyang"
                              className={cn(
                                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-secondary text-ink",
                                errors[`${prefix}-name`]
                                  ? "border-danger"
                                  : "border-ink/50",
                              )}
                            />
                          )}
                          {errors[`${prefix}-name`] && (
                            <p
                              role="alert"
                              className="mt-1 type-meta text-danger"
                            >
                              {errors[`${prefix}-name`]}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Baris 2: Kuantitas, Harga Satuan & Estimasi HPP */}
                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-ink/10 pt-3 md:grid-cols-12">
                        <div className="md:col-span-3">
                          <label className="block type-meta font-bold text-ink">
                            Jumlah (pcs/box){" "}
                            <span className="text-danger">*</span>
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={item.quantity}
                            onChange={(e) => {
                              const val = formatThousandsId(e.target.value);
                              setSaleItems((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? { ...x, quantity: val }
                                    : x,
                                ),
                              );
                              setErrors((err) => ({
                                ...err,
                                [`${prefix}-qty`]: "",
                              }));
                            }}
                            placeholder="100"
                            className={cn(
                              "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-secondary tabular-nums text-ink",
                              errors[`${prefix}-qty`]
                                ? "border-danger"
                                : "border-ink/50",
                            )}
                          />
                          {errors[`${prefix}-qty`] && (
                            <p
                              role="alert"
                              className="mt-1 type-meta text-danger"
                            >
                              {errors[`${prefix}-qty`]}
                            </p>
                          )}
                        </div>

                        <div className="md:col-span-5">
                          <label className="block type-meta font-bold text-ink">
                            Harga satuan (Rp){" "}
                            <span className="text-danger">*</span>
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={item.unitPrice}
                            onChange={(e) => {
                              const val = formatThousandsId(e.target.value);
                              setSaleItems((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? { ...x, unitPrice: val }
                                    : x,
                                ),
                              );
                              setErrors((err) => ({
                                ...err,
                                [`${prefix}-price`]: "",
                              }));
                            }}
                            placeholder="20.000"
                            className={cn(
                              "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-secondary tabular-nums text-ink",
                              errors[`${prefix}-price`]
                                ? "border-danger"
                                : isPriceOverridden
                                  ? "border-warning bg-surface-warm/30"
                                  : "border-ink/50",
                            )}
                          />
                          {errors[`${prefix}-price`] ? (
                            <p
                              role="alert"
                              className="mt-1 type-meta text-danger"
                            >
                              {errors[`${prefix}-price`]}
                            </p>
                          ) : isPriceOverridden && masterPrice !== null ? (
                            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 type-meta text-ink">
                              <span className="font-bold text-primary">
                                Override master ({formatRupiah(masterPrice)})
                              </span>
                              <span className="text-muted">
                                · tercatat di Audit Log
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSaleItems((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id
                                        ? {
                                            ...x,
                                            unitPrice:
                                              formatThousandsId(masterPrice),
                                          }
                                        : x,
                                    ),
                                  )
                                }
                                className="font-bold text-primary underline underline-offset-2 hover:text-primary-hover"
                              >
                                Reset
                              </button>
                            </p>
                          ) : form.channel === "EVENT" ? (
                            <p className="mt-1 type-meta text-muted">
                              Default master event; bisa diubah bila ada
                              penyesuaian
                            </p>
                          ) : null}
                        </div>

                        <div className="md:col-span-4">
                          <label className="block type-meta font-bold text-ink">
                            Est. HPP satuan (Rp)
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={item.unitHpp}
                            onChange={(e) => {
                              const val = formatThousandsId(e.target.value);
                              setSaleItems((prev) =>
                                prev.map((x) =>
                                  x.id === item.id ? { ...x, unitHpp: val } : x,
                                ),
                              );
                              setErrors((err) => ({
                                ...err,
                                [`${prefix}-hpp`]: "",
                              }));
                            }}
                            placeholder="11.500"
                            className={cn(
                              "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-secondary tabular-nums text-ink",
                              errors[`${prefix}-hpp`]
                                ? "border-danger"
                                : isHppOverridden
                                  ? "border-warning bg-surface-warm/30"
                                  : "border-ink/50",
                            )}
                          />
                          {isHppOverridden && masterHpp !== null ? (
                            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 type-meta text-ink">
                              <span className="font-bold text-primary">
                                Override ({formatRupiah(masterHpp)})
                              </span>
                              <span className="text-muted">· Audit Log</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSaleItems((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id
                                        ? {
                                            ...x,
                                            unitHpp:
                                              formatThousandsId(masterHpp),
                                          }
                                        : x,
                                    ),
                                  )
                                }
                                className="font-bold text-primary underline underline-offset-2 hover:text-primary-hover"
                              >
                                Reset
                              </button>
                            </p>
                          ) : (
                            <p className="mt-1 type-meta text-muted">
                              Otomatis dari master; bisa disesuaikan
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Rincian Isian (khusus Snack Box / Item Custom) */}
                      {(item.source === "SNACKBOX" ||
                        item.source === "CUSTOM") && (
                        <div className="mt-3 border-t border-ink/10 pt-3">
                          <label className="block type-meta font-bold text-ink">
                            Rincian isian / catatan request (opsional)
                          </label>
                          <input
                            type="text"
                            value={item.customDetails}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSaleItems((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? { ...x, customDetails: val }
                                    : x,
                                ),
                              );
                            }}
                            placeholder="Contoh: Bolu slice, Choco Banana, Risol mayo, air mineral"
                            className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
                          />
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="type-meta text-muted">
                              Isian populer:
                            </span>
                            {quickCustomChips.map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                onClick={() =>
                                  handleAppendCustomComponent(item.id, chip)
                                }
                                className="rounded-full border border-ink/25 bg-surface-card px-2.5 py-0.5 type-meta text-ink transition-colors duration-150 hover:bg-surface-warm active:scale-[0.97]"
                              >
                                + {chip}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Footer Baris: Subtotal & Estimasi Margin otomatis di kanan bawah */}
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-ink/10 pt-2.5 type-meta tabular-nums">
                        <span className="text-muted">
                          Est. Margin:{" "}
                          <strong
                            className={cn(
                              rowMargin >= 0 ? "text-success" : "text-danger",
                            )}
                          >
                            {formatRupiah(rowMargin)}
                          </strong>
                        </span>
                        <span className="type-secondary font-bold text-primary">
                          Subtotal: {formatRupiah(rowSubtotal)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Ringkasan total live */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-ink/15 bg-surface-warm px-4 py-3">
            <div className="flex flex-wrap gap-4 type-meta text-ink">
              <span>
                Total qty:{" "}
                <strong className="tabular-nums">{liveTotals.totalQty}</strong>
              </span>
              <span>
                Est. HPP:{" "}
                <strong className="tabular-nums">
                  {formatRupiah(liveTotals.totalHpp)}
                </strong>
              </span>
              <span>
                Est. Margin:{" "}
                <strong className="tabular-nums text-success">
                  {formatRupiah(liveTotals.estMargin)}
                </strong>
              </span>
            </div>
            <div className="text-right">
              <p className="type-meta text-ink">Total Penjualan</p>
              <p className="text-xl font-bold tabular-nums text-primary">
                {formatRupiah(liveTotals.totalAmount)}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-5 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              Catat Penjualan
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Koreksi (Edit) Pemasukan / Penjualan */}
      <FormModalDialog
        open={Boolean(editingIncome)}
        title={
          editingIncome?.kind === "NON_SALE"
            ? "Koreksi Pemasukan Non-Penjualan"
            : "Koreksi Metadata Penjualan"
        }
        subtitle={
          editingIncome
            ? `${editingIncome.referenceLabel} · ${formatRupiah(editingIncome.totalAmount)}`
            : undefined
        }
        onClose={() => setEditingIncome(null)}
      >
        {editingIncome && (
          <form onSubmit={handleEditSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Tanggal transaksi <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  value={editForm.dateKey}
                  onChange={(e) => {
                    setEditForm((f) => ({ ...f, dateKey: e.target.value }));
                    setEditErrors((err) => ({ ...err, dateKey: "" }));
                  }}
                  className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                />
                {editErrors.dateKey && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {editErrors.dateKey}
                  </p>
                )}
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Metode pembayaran
                </label>
                <select
                  value={editForm.paymentMethod}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      paymentMethod: e.target.value as PaymentMethod,
                    }))
                  }
                  className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                >
                  <option value="TRANSFER">Transfer</option>
                  <option value="QRIS">QRIS</option>
                  <option value="TUNAI">Tunai</option>
                </select>
              </div>
            </div>

            {editingIncome.kind === "NON_SALE" ? (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block type-secondary font-bold text-ink">
                      Kategori pemasukan
                    </label>
                    <select
                      value={editForm.categoryId}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          categoryId: e.target.value,
                        }))
                      }
                      className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                    >
                      {incomeCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block type-secondary font-bold text-ink">
                      Nominal (Rp) <span className="text-danger">*</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editForm.amount}
                      onChange={(e) => {
                        setEditForm((f) => ({
                          ...f,
                          amount: formatThousandsId(e.target.value),
                        }));
                        setEditErrors((err) => ({ ...err, amount: "" }));
                      }}
                      className={cn(
                        "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                        editErrors.amount ? "border-danger" : "border-ink/50",
                      )}
                    />
                    {editErrors.amount && (
                      <p role="alert" className="mt-1 type-meta text-danger">
                        {editErrors.amount}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block type-secondary font-bold text-ink">
                    Keterangan <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    value={editForm.description}
                    onChange={(e) => {
                      setEditForm((f) => ({
                        ...f,
                        description: e.target.value,
                      }));
                      setEditErrors((err) => ({ ...err, description: "" }));
                    }}
                    className={cn(
                      "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                      editErrors.description
                        ? "border-danger"
                        : "border-ink/50",
                    )}
                  />
                  {editErrors.description && (
                    <p role="alert" className="mt-1 type-meta text-danger">
                      {editErrors.description}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                {editingIncome.channel === "TRANSMART" && (
                  <div>
                    <label className="block type-secondary font-bold text-ink">
                      Cabang Transmart <span className="text-danger">*</span>
                    </label>
                    <SearchableSelect
                      value={editForm.branchId}
                      onChange={(next) => {
                        setEditForm((f) => ({ ...f, branchId: next }));
                        setEditErrors((err) => ({ ...err, branchId: "" }));
                      }}
                      options={allBranchSelectOptions}
                      placeholder="Pilih cabang Transmart…"
                      searchPlaceholder="Cari cabang Transmart…"
                      className="mt-1"
                      buttonClassName={
                        editErrors.branchId ? "border-danger" : "border-ink/25"
                      }
                    />
                    {editErrors.branchId && (
                      <p role="alert" className="mt-1 type-meta text-danger">
                        {editErrors.branchId}
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block type-secondary font-bold text-ink">
                      Nama pembeli (opsional)
                    </label>
                    <input
                      type="text"
                      value={editForm.customerName}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          customerName: e.target.value,
                        }))
                      }
                      placeholder="Contoh: Ibu Rina (Kemenperin)"
                      className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                    />
                  </div>

                  <div>
                    <label className="block type-secondary font-bold text-ink">
                      WhatsApp pembeli (opsional)
                    </label>
                    <input
                      type="tel"
                      value={editForm.customerWhatsapp}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          customerWhatsapp: formatPhoneId(e.target.value),
                        }))
                      }
                      onPaste={(e) => {
                        e.preventDefault();
                        const pasted = e.clipboardData.getData("text");
                        setEditForm((f) => ({
                          ...f,
                          customerWhatsapp: formatPhoneId(pasted),
                        }));
                      }}
                      placeholder="0812-3456-7890"
                      className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body tabular-nums text-ink"
                    />
                  </div>
                </div>
                <p className="type-meta text-muted">
                  Untuk mengubah jumlah pcs atau item terjual, gunakan tombol
                  Batalkan (Void) lalu catat ulang transaksi agar stok &amp;
                  audit tetap akurat.
                </p>
              </>
            )}

            <div>
              <label className="block type-secondary font-bold text-ink">
                Alasan koreksi <span className="text-danger">*</span>
              </label>
              <textarea
                rows={2}
                value={editForm.reason}
                onChange={(e) => {
                  setEditForm((f) => ({ ...f, reason: e.target.value }));
                  setEditErrors((err) => ({ ...err, reason: "" }));
                }}
                placeholder="Contoh: Salah pilih metode bayar, seharusnya QRIS…"
                className={cn(
                  "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                  editErrors.reason ? "border-danger" : "border-ink/50",
                )}
              />
              {editErrors.reason && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {editErrors.reason}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
              <button
                type="button"
                onClick={() => setEditingIncome(null)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                Simpan Koreksi
              </button>
            </div>
          </form>
        )}
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />

      <FinanceExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExportSuccess={(message) => setFeedback({ ok: true, message })}
      />
    </div>
  );
}
