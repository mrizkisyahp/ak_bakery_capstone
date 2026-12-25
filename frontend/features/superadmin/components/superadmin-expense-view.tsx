"use client";

import {
  ArrowUpRight,
  Ban,
  CalendarDays,
  Download,
  FileText,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Store,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/searchable-select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  formatEventDateRangeShort,
  formatWibTime,
} from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import {
  EXPENSE_SCOPE_FORM_LABELS,
  EXPENSE_SCOPE_LABELS,
  EXPENSE_TREATMENT_LABELS,
  PAYMENT_METHOD_LABELS as PAYMENT_LABELS,
  enumEntries,
  type ExpenseScopeValue,
} from "@/lib/domain-labels";
import { env } from "@/lib/env";
import { formatCategoryLabel, formatRupiah } from "@/lib/format";
import {
  fetchSuperadminExpensesPage,
  type ExpensePageSummary,
  type ServerPaginationMeta,
} from "../api";
import { useSuperadminStore } from "../context/superadmin-store";
import { EXPENSE_CATEGORIES } from "../data/mock";
import { formatThousandsId, stripNonDigits } from "../lib/input-formatters";
import { validatePositiveInt, validateRequiredText } from "../lib/validators";
import type {
  ActionFeedback,
  ExpenseReportTreatment,
  PaymentMethod,
  SuperadminExpense,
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

const EMPTY_EXPENSE_SUMMARY: ExpensePageSummary = {
  totalTransactions: 0,
  postedTransactions: 0,
  voidTransactions: 0,
  totalPostedAmount: 0,
  totalEventExpense: 0,
  totalOperatingExpense: 0,
  totalCogsPurchase: 0,
  totalOwnerDrawOrPettyCash: 0,
  totalUnclassified: 0,
  unclassifiedPostedTransactions: 0,
};

export function SuperadminExpenseView() {
  const isApiMode = env.dataSource === "api";
  const {
    todayKey,
    availableTransactionYears,
    expenses,
    expenseCategories,
    events,
    consignmentBranches,
    createExpense,
    updateExpense,
    voidExpense,
  } = useSuperadminStore();

  const [categoryFilter, setCategoryFilter] = useState("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | ExpenseScopeValue>(
    "all",
  );
  const [treatmentFilter, setTreatmentFilter] = useState<
    "all" | ExpenseReportTreatment
  >("all");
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
  const [serverRows, setServerRows] = useState<SuperadminExpense[]>([]);
  const [serverPagination, setServerPagination] = useState<ServerPaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [expenseSummary, setExpenseSummary] = useState<ExpensePageSummary>(
    EMPTY_EXPENSE_SUMMARY,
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
        const res = await fetchSuperadminExpensesPage({
          page: serverPage,
          limit: serverLimit,
          search: debouncedSearch || undefined,
          status:
            statusFilter === "POSTED" || statusFilter === "VOID"
              ? statusFilter
              : undefined,
          categoryId: categoryFilter !== "all" ? categoryFilter : undefined,
          scope: scopeFilter !== "all" ? scopeFilter : undefined,
          reportTreatment:
            treatmentFilter !== "all" ? treatmentFilter : undefined,
          fromDate: dateRange.fromDate || undefined,
          toDate: dateRange.toDate || undefined,
          sortBy: serverSortCol === "amount" ? "amount" : "transaction_date",
          sortOrder: serverSortDir,
        });
        if (cancelled) return;
        setServerRows(res.items);
        setExpenseSummary(res.summary);
        setServerPagination(res.pagination);
      } catch (error) {
        if (cancelled) return;
        setServerError(
          error instanceof Error
            ? error.message
            : "Gagal memuat daftar pengeluaran dari server.",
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
    serverPage,
    serverLimit,
    debouncedSearch,
    statusFilter,
    categoryFilter,
    scopeFilter,
    treatmentFilter,
    dateRange.fromDate,
    dateRange.toDate,
    serverSortCol,
    serverSortDir,
    reloadTick,
  ]);

  const dynamicExpenseCategories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of expenseCategories) {
      const label = formatCategoryLabel(c.name);
      if (!seen.has(label.toLowerCase())) {
        seen.set(label.toLowerCase(), label);
      }
    }
    for (const e of expenses) {
      const label = formatCategoryLabel(e.category);
      if (!seen.has(label.toLowerCase())) {
        seen.set(label.toLowerCase(), label);
      }
    }
    if (seen.size === 0 && env.dataSource === "mock") {
      for (const cat of EXPENSE_CATEGORIES) {
        seen.set(cat.toLowerCase(), cat);
      }
    }
    return [...seen.values()];
  }, [expenseCategories, expenses]);

  const activeBranches = useMemo(
    () => consignmentBranches.filter((b) => b.isActive),
    [consignmentBranches],
  );

  const eventPeriodOptions = useMemo(() => {
    const list: Array<{
      periodId: string;
      eventName: string;
      location: string;
      dateRange: string;
      startsAt: string;
    }> = [];
    for (const evt of events) {
      for (const period of evt.periods) {
        list.push({
          periodId: period.id,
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

  const [modalOpen, setModalOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [form, setForm] = useState({
    dateKey: todayKey,
    category: "",
    amount: "",
    paymentMethod: "TRANSFER" as PaymentMethod,
    scope: "GENERAL" as "GENERAL" | "EVENT" | "CONSIGNMENT",
    periodId: "",
    branchId: "",
    notes: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Modal Koreksi (Edit) Pengeluaran
  const [editingExpense, setEditingExpense] =
    useState<SuperadminExpense | null>(null);
  const [editForm, setEditForm] = useState({
    dateKey: todayKey,
    category: "",
    amount: "",
    paymentMethod: "TRANSFER" as PaymentMethod,
    scope: "GENERAL" as "GENERAL" | "EVENT" | "CONSIGNMENT",
    periodId: "",
    branchId: "",
    notes: "",
    reason: "",
  });
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const filtered = useMemo(() => {
    if (isApiMode) return serverRows;
    return expenses.filter((e) => {
      if (
        categoryFilter !== "all" &&
        formatCategoryLabel(e.category).toLowerCase() !==
          categoryFilter.toLowerCase()
      ) {
        return false;
      }
      if (scopeFilter !== "all") {
        const rowScope: ExpenseScopeValue = e.periodId
          ? "EVENT"
          : e.branchId
            ? "CONSIGNMENT"
            : "GENERAL";
        if (rowScope !== scopeFilter) return false;
      }
      if (
        treatmentFilter !== "all" &&
        (e.reportTreatment ?? "UNCLASSIFIED") !== treatmentFilter
      ) {
        return false;
      }
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (dateRange.fromDate && e.dateKey < dateRange.fromDate) return false;
      if (dateRange.toDate && e.dateKey > dateRange.toDate) return false;
      return true;
    });
  }, [
    isApiMode,
    serverRows,
    expenses,
    categoryFilter,
    scopeFilter,
    treatmentFilter,
    statusFilter,
    dateRange.fromDate,
    dateRange.toDate,
  ]);

  const stats = useMemo(() => {
    if (isApiMode) {
      return {
        total: expenseSummary.totalPostedAmount,
        eventLinked: expenseSummary.totalEventExpense,
        postedCount: expenseSummary.postedTransactions,
      };
    }
    const posted = expenses.filter((e) => {
      if (e.status !== "POSTED") return false;
      if (dateRange.fromDate && e.dateKey < dateRange.fromDate) return false;
      if (dateRange.toDate && e.dateKey > dateRange.toDate) return false;
      return true;
    });
    const total = posted.reduce((s, e) => s + e.amount, 0);
    const eventLinked = posted
      .filter((e) => Boolean(e.eventName))
      .reduce((s, e) => s + e.amount, 0);
    return {
      total,
      eventLinked,
      postedCount: posted.length,
    };
  }, [
    isApiMode,
    expenseSummary,
    expenses,
    dateRange.fromDate,
    dateRange.toDate,
  ]);

  const expenseCategorySelectOptions = useMemo<SearchableSelectOption[]>(
    () =>
      dynamicExpenseCategories.map((cat) => ({
        value: cat,
        label: cat,
      })),
    [dynamicExpenseCategories],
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

  const activeBranchSelectOptions = useMemo<SearchableSelectOption[]>(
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.dateKey) errs.dateKey = "Tanggal pengeluaran wajib diisi.";
    const amtRes = validatePositiveInt(
      stripNonDigits(form.amount),
      "Nominal pengeluaran",
      1_000_000_000,
    );
    if (amtRes.error) errs.amount = amtRes.error;

    const selectedPeriod =
      form.scope === "EVENT"
        ? eventPeriodOptions.find((ep) => ep.periodId === form.periodId) ?? null
        : null;
    const selectedBranch =
      form.scope === "CONSIGNMENT"
        ? activeBranches.find((b) => b.id === form.branchId) ?? null
        : null;

    if (form.scope === "EVENT" && !selectedPeriod) {
      errs.periodId = "Pilih event dan periode terlebih dahulu.";
    }
    if (form.scope === "CONSIGNMENT" && !selectedBranch) {
      errs.branchId = "Pilih cabang Transmart terlebih dahulu.";
    }

    const resolvedCategory = form.category || dynamicExpenseCategories[0] || "";
    if (!resolvedCategory) {
      errs.category = "Kategori pengeluaran wajib dipilih.";
    }

    const notesErr = validateRequiredText(form.notes, "Keterangan", 5, 280);
    if (notesErr) errs.notes = notesErr;

    if (Object.keys(errs).length > 0 || amtRes.value === null) {
      setErrors(errs);
      return;
    }

    const payload = {
      dateKey: form.dateKey,
      category: resolvedCategory,
      amount: amtRes.value,
      paymentMethod: form.paymentMethod,
      periodId: selectedPeriod?.periodId ?? null,
      eventName: selectedPeriod?.eventName ?? null,
      branchId: selectedBranch?.id ?? null,
      branchName: selectedBranch?.name ?? null,
      notes: form.notes.trim(),
    };

    const scopeSummary = selectedPeriod
      ? `Event: ${selectedPeriod.eventName} (${selectedPeriod.dateRange})`
      : selectedBranch
        ? `Transmart: ${selectedBranch.name}`
        : "Umum (Central Kitchen)";

    setModalOpen(false);
    setConfirmConfig({
      title: `Catat pengeluaran ${formatRupiah(payload.amount)}?`,
      description:
        "Pengeluaran akan tercatat dalam laporan arus kas operasional AK Bakery.",
      confirmLabel: "Catat Pengeluaran",
      onBack: () => setModalOpen(true),
      changes: [
        { field: "Tanggal", before: null, after: payload.dateKey },
        { field: "Kategori", before: null, after: payload.category },
        { field: "Nominal", before: null, after: formatRupiah(payload.amount) },
        {
          field: "Metode bayar",
          before: null,
          after: PAYMENT_LABELS[payload.paymentMethod],
        },
        {
          field: "Cakupan terkait",
          before: null,
          after: scopeSummary,
        },
      ],
      onConfirm: async () => {
        const res = await createExpense(payload);
        setFeedback(res);
        if (res.ok) {
          setForm({
            dateKey: todayKey,
            category: dynamicExpenseCategories[0] || "",
            amount: "",
            paymentMethod: "TRANSFER",
            scope: "GENERAL",
            periodId: "",
            branchId: "",
            notes: "",
          });
          if (isApiMode) {
            setServerPage(1);
            reloadServerPage();
          }
        }
      },
    });
  }

  function openEditModal(exp: SuperadminExpense) {
    const scope = exp.periodId
      ? "EVENT"
      : exp.branchId
        ? "CONSIGNMENT"
        : "GENERAL";
    setEditingExpense(exp);
    setEditForm({
      dateKey: exp.dateKey,
      category: formatCategoryLabel(exp.category),
      amount: formatThousandsId(String(exp.amount)),
      paymentMethod: exp.paymentMethod ?? "TRANSFER",
      scope,
      periodId: exp.periodId ?? "",
      branchId: exp.branchId ?? "",
      notes: exp.notes,
      reason: "",
    });
    setEditErrors({});
  }

  function handleEditSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingExpense) return;
    const errs: Record<string, string> = {};
    if (!editForm.dateKey) errs.dateKey = "Tanggal pengeluaran wajib diisi.";
    const amtRes = validatePositiveInt(
      stripNonDigits(editForm.amount),
      "Nominal pengeluaran",
      1_000_000_000,
    );
    if (amtRes.error) errs.amount = amtRes.error;
    if (!editForm.category) errs.category = "Kategori pengeluaran wajib dipilih.";
    const notesErr = validateRequiredText(editForm.notes, "Keterangan", 5, 280);
    if (notesErr) errs.notes = notesErr;
    const reasonErr = validateRequiredText(
      editForm.reason,
      "Alasan koreksi",
      5,
      240,
    );
    if (reasonErr) errs.reason = reasonErr;

    const selectedPeriod =
      editForm.scope === "EVENT"
        ? eventPeriodOptions.find((ep) => ep.periodId === editForm.periodId) ??
          null
        : null;
    const selectedBranch =
      editForm.scope === "CONSIGNMENT"
        ? consignmentBranches.find((b) => b.id === editForm.branchId) ?? null
        : null;

    if (editForm.scope === "EVENT" && !selectedPeriod) {
      errs.periodId = "Pilih event dan periode terlebih dahulu.";
    }
    if (editForm.scope === "CONSIGNMENT" && !selectedBranch) {
      errs.branchId = "Pilih cabang Transmart terlebih dahulu.";
    }

    if (Object.keys(errs).length > 0 || amtRes.value === null) {
      setEditErrors(errs);
      return;
    }

    const target = editingExpense;
    const payload = {
      dateKey: editForm.dateKey,
      category: editForm.category,
      amount: amtRes.value,
      paymentMethod: editForm.paymentMethod,
      periodId: selectedPeriod?.periodId ?? null,
      eventName: selectedPeriod?.eventName ?? null,
      branchId: selectedBranch?.id ?? null,
      branchName: selectedBranch?.name ?? null,
      notes: editForm.notes.trim(),
      reason: editForm.reason.trim(),
    };

    setEditingExpense(null);
    setConfirmConfig({
      title: `Simpan koreksi pengeluaran ${formatRupiah(payload.amount)}?`,
      description:
        "Catatan pengeluaran akan diperbarui dan tercatat permanen di Log Audit.",
      confirmLabel: "Simpan Koreksi",
      onBack: () => setEditingExpense(target),
      changes: [
        { field: "Tanggal", before: target.dateKey, after: payload.dateKey },
        { field: "Kategori", before: target.category, after: payload.category },
        {
          field: "Nominal",
          before: formatRupiah(target.amount),
          after: formatRupiah(payload.amount),
        },
        {
          field: "Metode bayar",
          before: target.paymentMethod
            ? PAYMENT_LABELS[target.paymentMethod]
            : "–",
          after: PAYMENT_LABELS[payload.paymentMethod],
        },
        { field: "Alasan koreksi", before: null, after: payload.reason },
      ],
      onConfirm: async () => {
        const res = await updateExpense(target.id, payload, target);
        setFeedback(res);
        if (res.ok && isApiMode) reloadServerPage();
      },
    });
  }

  function requestVoid(exp: SuperadminExpense) {
    setConfirmConfig({
      title: `Batalkan (Void) pengeluaran ${formatRupiah(exp.amount)}?`,
      description:
        "Catatan pengeluaran akan ditandai Void (tidak dihapus) dan dikeluarkan dari total pengeluaran aktif.",
      confirmLabel: "Batalkan (Void)",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Alasan pembatalan (Void)",
      reasonPlaceholder: "Contoh: Tercatat ganda dengan nota sebelumnya…",
      changes: [
        { field: "Kategori", before: exp.category, after: exp.category },
        { field: "Status", before: "Aktif (Posted)", after: "Dibatalkan (Void)" },
      ],
      onConfirm: async (reason) => {
        const res = await voidExpense(exp.id, reason ?? "", exp);
        setFeedback(res);
        if (res.ok && isApiMode) reloadServerPage();
      },
    });
  }

  const columns: DataTableColumn<SuperadminExpense>[] = [
    {
      id: "dateKey",
      header: "Tanggal",
      initialWidth: 115,
      serverSortable: true,
      sortValue: (e) => e.recordedAt,
      cell: (e) => (
        <div className="tabular-nums">
          <p className="font-bold text-ink">{e.dateKey}</p>
          <p className="type-meta text-muted">{formatWibTime(e.recordedAt)}</p>
        </div>
      ),
    },
    {
      id: "category",
      header: "Kategori & Keterangan",
      initialWidth: 320,
      minWidth: 220,
      sortValue: (e) => e.category,
      cell: (e) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink">
              {e.category}
            </span>
            {e.eventName && (
              <span className="rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                Event: {e.eventName}
              </span>
            )}
            {e.branchName && (
              <span className="rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                Transmart: {e.branchName}
              </span>
            )}
          </div>
          <p className="mt-1 type-secondary text-ink">{e.notes}</p>
          {e.voidReason && (
            <p className="mt-1 type-meta font-bold text-danger">
              Alasan Void: {e.voidReason}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "amount",
      header: "Nominal",
      align: "right",
      initialWidth: 145,
      serverSortable: true,
      sortValue: (e) => e.amount,
      cell: (e) => (
        <div>
          <p
            className={cn(
              "font-bold",
              e.status === "VOID" ? "text-muted line-through" : "text-ink",
            )}
          >
            {formatRupiah(e.amount)}
          </p>
          <p className="type-meta text-muted">
            {e.paymentMethod ? `${PAYMENT_LABELS[e.paymentMethod]} · ` : ""}
            {e.recordedBy}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 115,
      sortValue: (e) => e.status,
      cell: (e) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            e.status === "POSTED"
              ? "bg-secondary text-cream"
              : "border border-danger/40 bg-surface-card text-danger",
          )}
        >
          {e.status === "POSTED" ? "Aktif" : "Void"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 185,
      cell: (e) =>
        e.status === "POSTED" ? (
          <div className="inline-flex items-center justify-end gap-1.5 md:flex-nowrap">
            <Tooltip label="Koreksi catatan pengeluaran">
              <button
                type="button"
                onClick={() => openEditModal(e)}
                aria-label={`Koreksi pengeluaran ${e.category}`}
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-control border border-ink/30 bg-surface-card px-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle md:h-8 md:min-h-8"
              >
                <Pencil aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Koreksi</span>
              </button>
            </Tooltip>
            <Tooltip label="Batalkan (Void) pengeluaran ini">
              <button
                type="button"
                onClick={() => requestVoid(e)}
                aria-label={`Batalkan (Void) ${e.category}`}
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Pengeluaran Operasional</h1>
          <p className="mt-1 hidden type-secondary text-muted sm:block">
            Catat biaya bahan baku, kemasan, sewa booth event, dan operasional.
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
                dateKey: prev.dateKey || todayKey,
                category: prev.category || dynamicExpenseCategories[0] || "",
              }));
              setErrors({});
              setModalOpen(true);
            }}
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control bg-primary px-3 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover sm:px-4"
          >
            <Plus aria-hidden="true" className="size-4 shrink-0" />
            <span>Catat Pengeluaran</span>
          </button>
        </div>
      </div>

      {/* Tautan navigasi halaman terpisah dari grup tombol aksi utama */}
      <div className="flex justify-end">
        <Link
          href="/superadmin/referensi?tab=pengeluaran"
          className="inline-flex items-center gap-1 type-meta font-bold text-primary underline-offset-4 transition-colors duration-150 hover:text-primary-hover hover:underline"
        >
          <span>Atur Kategori Pengeluaran</span>
          <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
        </Link>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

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

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:gap-4">
        <div className="col-span-2 min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3.5 sm:col-span-1 md:p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-muted">
            <Receipt aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span title="Total Pengeluaran" className="min-w-0 max-w-full truncate">
              Total Pengeluaran
            </span>
          </p>
          <p className="mt-1.5 text-xl font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {formatRupiah(stats.total)}
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <CalendarDays
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span title="Biaya Event" className="min-w-0 max-w-full truncate">
              Biaya Event
            </span>
          </p>
          <p className="mt-1.5 text-base font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {formatRupiah(stats.eventLinked)}
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <FileText aria-hidden="true" className="size-4 shrink-0 text-ink" />
            <span title="Catatan Aktif" className="min-w-0 max-w-full truncate">
              Catatan Aktif
            </span>
          </p>
          <p className="mt-1.5 text-base font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {stats.postedCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Nota
            </span>
          </p>
        </div>
      </div>

      <SuperadminDataTable
        rows={filtered}
        getRowId={(e) => e.id}
        columns={columns}
        defaultSortColumnId="dateKey"
        defaultSortDirection="desc"
        defaultPageSize={20}
        caption="Tabel pengeluaran operasional AK Bakery"
        searchPlaceholder="Cari kategori, keterangan, event, atau cabang Transmart…"
        searchFilter={(e, q) =>
          e.category.toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q) ||
          (e.eventName?.toLowerCase().includes(q) ?? false) ||
          (e.branchName?.toLowerCase().includes(q) ?? false)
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
          categoryFilter !== "all" ||
          scopeFilter !== "all" ||
          treatmentFilter !== "all" ||
          statusFilter !== "all" ||
          dateRange.preset !== "ALL"
        }
        onResetExternalFilters={() => {
          setCategoryFilter("all");
          setScopeFilter("all");
          setTreatmentFilter("all");
          setStatusFilter("all");
          setDateRange(INITIAL_DATE_RANGE);
          setServerPage(1);
        }}
        rowHighlight={(e) => (e.status === "VOID" ? "danger" : "default")}
        filterControls={
          <>
            <select
              aria-label="Filter kategori pengeluaran"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setServerPage(1);
              }}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua kategori</option>
              {isApiMode && expenseCategories.length > 0
                ? expenseCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {formatCategoryLabel(cat.name)}
                    </option>
                  ))
                : dynamicExpenseCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
            </select>

            <select
              aria-label="Filter cakupan pengeluaran"
              value={scopeFilter}
              onChange={(e) => {
                setScopeFilter(e.target.value as "all" | ExpenseScopeValue);
                setServerPage(1);
              }}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">{EXPENSE_SCOPE_LABELS.ALL}</option>
              {enumEntries(EXPENSE_SCOPE_FORM_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter klasifikasi biaya"
              value={treatmentFilter}
              onChange={(e) => {
                setTreatmentFilter(
                  e.target.value as "all" | ExpenseReportTreatment,
                );
                setServerPage(1);
              }}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua klasifikasi</option>
              {enumEntries(EXPENSE_TREATMENT_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter status pengeluaran"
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

            {isApiMode && (
              <button
                type="button"
                disabled={serverLoading}
                onClick={reloadServerPage}
                className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/30 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface-subtle disabled:opacity-60"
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
          </>
        }
      />

      <FormModalDialog
        open={modalOpen}
        title="Catat Pengeluaran"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Tanggal <span className="text-danger">*</span>
              </label>
              <input
                type="date"
                value={form.dateKey}
                onChange={(e) =>
                  setForm((f) => ({ ...f, dateKey: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Kategori <span className="text-danger">*</span>
              </label>
              <SearchableSelect
                value={form.category || dynamicExpenseCategories[0] || ""}
                onChange={(next) => {
                  setForm((f) => ({ ...f, category: next }));
                  setErrors((err) => ({ ...err, category: "" }));
                }}
                options={expenseCategorySelectOptions}
                placeholder="Pilih kategori pengeluaran…"
                searchPlaceholder="Cari kategori pengeluaran…"
                emptyText="Belum ada kategori pengeluaran."
                className="mt-1"
                buttonClassName={
                  errors.category ? "border-danger" : "border-ink/25"
                }
              />
              {errors.category && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.category}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Nominal (Rp) <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={form.amount}
                onChange={(e) => {
                  setForm((f) => ({
                    ...f,
                    amount: formatThousandsId(e.target.value),
                  }));
                  setErrors((err) => ({ ...err, amount: "" }));
                }}
                placeholder="450.000"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  errors.amount ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.amount && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.amount}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Metode bayar
              </label>
              <select
                value={form.paymentMethod}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    paymentMethod: e.target.value as PaymentMethod,
                  }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {enumEntries(PAYMENT_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Cakupan biaya
              </label>
              <select
                value={form.scope}
                onChange={(e) => {
                  const nextScope = e.target.value as
                    | "GENERAL"
                    | "EVENT"
                    | "CONSIGNMENT";
                  setForm((f) => ({
                    ...f,
                    scope: nextScope,
                    periodId: nextScope === "EVENT" ? f.periodId : "",
                    branchId: nextScope === "CONSIGNMENT" ? f.branchId : "",
                  }));
                  setErrors((err) => ({ ...err, periodId: "", branchId: "" }));
                }}
                className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
              >
                {enumEntries(EXPENSE_SCOPE_FORM_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {form.scope === "EVENT" && (
            <div className="rounded-panel border border-primary/25 bg-surface-warm/40 p-3.5">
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
                searchPlaceholder="Cari event, tanggal, atau lokasi…"
                emptyText="Event tidak ditemukan."
                className="mt-1"
                buttonClassName={
                  errors.periodId ? "border-danger" : "border-ink/25"
                }
              />
              {errors.periodId && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.periodId}
                </p>
              )}
            </div>
          )}

          {form.scope === "CONSIGNMENT" && (
            <div className="rounded-panel border border-primary/25 bg-surface-warm/40 p-3.5">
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
                options={activeBranchSelectOptions}
                placeholder="Pilih cabang Transmart…"
                searchPlaceholder="Cari cabang Transmart…"
                emptyText="Cabang tidak ditemukan."
                className="mt-1"
                buttonClassName={
                  errors.branchId ? "border-danger" : "border-ink/25"
                }
              />
              {errors.branchId && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.branchId}
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block type-secondary font-bold text-ink">
              Keterangan <span className="text-danger">*</span>
            </label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => {
                setForm((f) => ({ ...f, notes: e.target.value }));
                setErrors((err) => ({ ...err, notes: "" }));
              }}
              placeholder="Contoh: Pembelian mentega Anchor 10 kg dan tepung Cakra…"
              className={cn(
                "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                errors.notes ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.notes && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.notes}
              </p>
            )}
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
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              Catat Pengeluaran
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Koreksi (Edit) Pengeluaran */}
      <FormModalDialog
        open={Boolean(editingExpense)}
        title="Koreksi Catatan Pengeluaran"
        subtitle={
          editingExpense
            ? `${editingExpense.category} · ${formatRupiah(editingExpense.amount)}`
            : undefined
        }
        onClose={() => setEditingExpense(null)}
      >
        {editingExpense && (
          <form onSubmit={handleEditSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Tanggal <span className="text-danger">*</span>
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
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Kategori <span className="text-danger">*</span>
                </label>
                <SearchableSelect
                  value={editForm.category}
                  onChange={(next) => {
                    setEditForm((f) => ({ ...f, category: next }));
                    setEditErrors((err) => ({ ...err, category: "" }));
                  }}
                  options={expenseCategorySelectOptions}
                  placeholder="Pilih kategori pengeluaran…"
                  searchPlaceholder="Cari kategori pengeluaran…"
                  className="mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Metode bayar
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
                  <option value="TUNAI">Tunai</option>
                  <option value="QRIS">QRIS</option>
                </select>
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Cakupan biaya
                </label>
                <select
                  value={editForm.scope}
                  onChange={(e) => {
                    const nextScope = e.target.value as
                      | "GENERAL"
                      | "EVENT"
                      | "CONSIGNMENT";
                    setEditForm((f) => ({
                      ...f,
                      scope: nextScope,
                      periodId: nextScope === "EVENT" ? f.periodId : "",
                      branchId: nextScope === "CONSIGNMENT" ? f.branchId : "",
                    }));
                    setEditErrors((err) => ({
                      ...err,
                      periodId: "",
                      branchId: "",
                    }));
                  }}
                  className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                >
                  <option value="GENERAL">Umum (Central Kitchen)</option>
                  <option value="EVENT">Event Booth</option>
                  <option value="CONSIGNMENT">Cabang Transmart</option>
                </select>
              </div>
            </div>

            {editForm.scope === "EVENT" && (
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Event &amp; Periode <span className="text-danger">*</span>
                </label>
                <SearchableSelect
                  value={editForm.periodId}
                  onChange={(next) => {
                    setEditForm((f) => ({ ...f, periodId: next }));
                    setEditErrors((err) => ({ ...err, periodId: "" }));
                  }}
                  options={eventPeriodSelectOptions}
                  placeholder="Pilih event & periode…"
                  searchPlaceholder="Cari event atau tanggal…"
                  className="mt-1"
                />
                {editErrors.periodId && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {editErrors.periodId}
                  </p>
                )}
              </div>
            )}

            {editForm.scope === "CONSIGNMENT" && (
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
                />
                {editErrors.branchId && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {editErrors.branchId}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="block type-secondary font-bold text-ink">
                Keterangan <span className="text-danger">*</span>
              </label>
              <textarea
                rows={2}
                value={editForm.notes}
                onChange={(e) => {
                  setEditForm((f) => ({ ...f, notes: e.target.value }));
                  setEditErrors((err) => ({ ...err, notes: "" }));
                }}
                className={cn(
                  "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                  editErrors.notes ? "border-danger" : "border-ink/50",
                )}
              />
              {editErrors.notes && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {editErrors.notes}
                </p>
              )}
            </div>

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
                placeholder="Contoh: Revisi nominal sesuai struk belanja asli…"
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
                onClick={() => setEditingExpense(null)}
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
