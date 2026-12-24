"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Boxes,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Copy,
  History,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  Truck,
  Users,
  X,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { Tabs } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import {
  formatEventDateRangeShort,
  formatWibDateTimeShort,
} from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import { formatThousandsId, stripNonDigits } from "../lib/input-formatters";
import {
  validateNonNegativeInt,
  validatePositiveInt,
  validateRequiredText,
} from "../lib/validators";
import type {
  ActionFeedback,
  DeliveryItemStatus,
  SuperadminDailyStock,
  SuperadminDailyStockHistoryItem,
  SuperadminStockDelivery,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const STATUS_LABELS: Record<DeliveryItemStatus, string> = {
  NEEDS_REVIEW: "Perlu Ditinjau (Selisih)",
  IN_TRANSIT: "Menunggu SPG",
  RECEIVED: "Diterima SPG",
  CANCELLED: "Dibatalkan",
};

const HISTORY_ACTION_LABELS: Record<string, string> = {
  DELIVERY_DISPATCH: "Kirim Stok",
  DELIVERY_RECEIVE: "Diterima SPG",
  DELIVERY_RECEIVE_HISTORICAL: "Konfirmasi Owner (Historis)",
  DELIVERY_REVISE: "Revisi Selisih",
  DELIVERY_CANCEL: "Pembatalan Kiriman",
  DELIVERY_RESCHEDULE_OUT: "Dipindah ke Tanggal Lain",
  DELIVERY_RESCHEDULE_IN: "Pindahan dari Tanggal Lain",
  STOCK_CORRECTION: "Koreksi Stok Owner",
  SALE_POS: "Penjualan POS SPG",
  SALE_EVENT_BACKFILL: "Catat Penjualan Event",
  SALE_VOID: "Pembatalan Penjualan",
  SALE_CORRECTION: "Koreksi Penjualan",
};

type PeriodLifecycle = "ACTIVE" | "UPCOMING" | "PAST";

const PERIOD_LIFECYCLE_LABEL: Record<PeriodLifecycle, string> = {
  ACTIVE: "Sedang Berlangsung",
  UPCOMING: "Mendatang",
  PAST: "Selesai",
};

const PERIOD_LIFECYCLE_ORDER: Record<PeriodLifecycle, number> = {
  ACTIVE: 0,
  UPCOMING: 1,
  PAST: 2,
};

const PERIODS_PER_PAGE = 5;

function toWibDateKey(iso: string, exclusiveEnd = false): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso.slice(0, 10);
  const adjusted = exclusiveEnd ? new Date(ts - 1) : new Date(ts);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(
    adjusted,
  );
}

interface PeriodDaySlot {
  dayIndex: number; // 1-based ("Hari 1", "Hari 2", ...)
  dateKey: string; // YYYY-MM-DD
  dayMonthLabel: string; // "10 Des"
  weekdayLabel: string; // "Kam"
  fullLabel: string; // "Kamis, 10 Desember 2026"
}

function buildPeriodDays(startKey: string, endKey: string): PeriodDaySlot[] {
  const [sy, sm, sd] = startKey.split("-").map((v) => Number.parseInt(v, 10));
  const [ey, em, ed] = endKey.split("-").map((v) => Number.parseInt(v, 10));
  if (!sy || !sm || !sd || !ey || !em || !ed) return [];

  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  if (endUtc < startUtc) return [];

  const shortMonthFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
  const weekdayFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    weekday: "short",
  });
  const fullFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const slots: PeriodDaySlot[] = [];
  const maxDays = 60;
  for (
    let ts = startUtc, idx = 1;
    ts <= endUtc && idx <= maxDays;
    ts += 86_400_000, idx += 1
  ) {
    const dt = new Date(ts);
    slots.push({
      dayIndex: idx,
      dateKey: dt.toISOString().slice(0, 10),
      dayMonthLabel: shortMonthFmt.format(dt),
      weekdayLabel: weekdayFmt.format(dt),
      fullLabel: fullFmt.format(dt),
    });
  }
  return slots;
}

function formatDateKeyLong(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return dateKey;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

interface PeriodMeta {
  eventId: string;
  eventName: string;
  periodId: string;
  editionNumber: number;
  totalEditions: number;
  startsAt: string;
  endsAt: string;
  startKey: string;
  endKey: string;
  dateRangeShort: string;
  location: string;
  spgNames: string[];
  lifecycle: PeriodLifecycle;
  days: PeriodDaySlot[];
  label: string;
}

interface DispatchRowItem {
  rowId: string;
  productId: string;
  qty: string;
}

export function SuperadminStockView() {
  const searchParams = useSearchParams();
  const initialPeriodParam = searchParams.get("period") ?? "all";

  const {
    todayKey,
    events,
    products,
    dailyStocks,
    stockDeliveries,
    dispatchStockBatch,
    confirmDeliveryByOwner,
    rescheduleDeliveryItem,
    reviseDiscrepancyDelivery,
    cancelPendingDelivery,
    correctDailyStock,
    loadDailyStockHistory,
  } = useSuperadminStore();

  // Filter utama: Periode & Hari
  const [periodFilter, setPeriodFilter] = useState(initialPeriodParam);
  const [selectedDayKey, setSelectedDayKey] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [lifecycleFilter, setLifecycleFilter] = useState<
    "all" | PeriodLifecycle
  >("all");
  const [stockConditionFilter, setStockConditionFilter] = useState<
    "all" | "remaining" | "low" | "pending"
  >("all");
  const [periodPage, setPeriodPage] = useState(1);
  const [toggledPeriodCards, setToggledPeriodCards] = useState<
    Record<string, boolean>
  >({});
  const [statusFilter, setStatusFilter] = useState("all");

  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const rowCounterRef = useRef(1);
  const nextRowId = (prefix: string) => {
    rowCounterRef.current += 1;
    return `${prefix}-${rowCounterRef.current}`;
  };

  // Modal Kirim Stok Multi-Produk
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchForm, setDispatchForm] = useState<{
    eventId: string;
    periodId: string;
    targetDate: string;
    dispatchNote: string;
    items: DispatchRowItem[];
  }>({
    eventId: "",
    periodId: "",
    targetDate: todayKey,
    dispatchNote: "",
    items: [],
  });
  const [dispatchErrors, setDispatchErrors] = useState<Record<string, string>>(
    {},
  );

  // Modal Revisi Selisih (NEEDS_REVIEW -> IN_TRANSIT)
  const [revisingDelivery, setRevisingDelivery] =
    useState<SuperadminStockDelivery | null>(null);
  const [reviseQty, setReviseQty] = useState("");
  const [reviseNote, setReviseNote] = useState("");
  const [reviseError, setReviseError] = useState<string | null>(null);

  // Modal Pindah Tanggal Kiriman (Reschedule)
  const [reschedulingDelivery, setReschedulingDelivery] =
    useState<SuperadminStockDelivery | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  // Modal Koreksi Stok Harian
  const [correctingStock, setCorrectingStock] =
    useState<SuperadminDailyStock | null>(null);
  const [correctInitial, setCorrectInitial] = useState("");
  const [correctRemaining, setCorrectRemaining] = useState("");
  const [correctReason, setCorrectReason] = useState("");
  const [correctErrors, setCorrectErrors] = useState<Record<string, string>>(
    {},
  );

  // Modal Riwayat Mutasi Stok Harian
  const [historyTarget, setHistoryTarget] =
    useState<SuperadminDailyStock | null>(null);
  const [historyItems, setHistoryItems] = useState<
    SuperadminDailyStockHistoryItem[]
  >([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Kumpulan semua periode dengan nomor edisi kronologis & status lifecycle
  const allPeriods = useMemo<PeriodMeta[]>(() => {
    const list: PeriodMeta[] = [];
    for (const evt of events) {
      const chronological = [...evt.periods].sort((a, b) =>
        a.startsAt.localeCompare(b.startsAt),
      );
      const editionMap = new Map<string, number>();
      chronological.forEach((p, idx) => editionMap.set(p.id, idx + 1));

      for (const p of evt.periods) {
        const startKey = toWibDateKey(p.startsAt, false);
        const endKey = toWibDateKey(p.endsAt, true);
        const lifecycle: PeriodLifecycle =
          startKey <= todayKey && todayKey <= endKey
            ? "ACTIVE"
            : todayKey < startKey
              ? "UPCOMING"
              : "PAST";
        const editionNumber = editionMap.get(p.id) ?? 1;
        const dateRangeShort = formatEventDateRangeShort(p.startsAt, p.endsAt);
        const editionSuffix =
          evt.periods.length > 1 ? ` (Periode #${editionNumber})` : "";

        list.push({
          eventId: evt.id,
          eventName: evt.name,
          periodId: p.id,
          editionNumber,
          totalEditions: evt.periods.length,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
          startKey,
          endKey,
          dateRangeShort,
          location: p.location,
          spgNames: p.assignments.map((a) => a.spgName),
          lifecycle,
          days: buildPeriodDays(startKey, endKey),
          label: `${evt.name}${editionSuffix} · ${dateRangeShort}`,
        });
      }
    }

    return list.sort((a, b) => {
      const orderDiff =
        PERIOD_LIFECYCLE_ORDER[a.lifecycle] -
        PERIOD_LIFECYCLE_ORDER[b.lifecycle];
      if (orderDiff !== 0) return orderDiff;
      if (a.lifecycle === "UPCOMING") {
        return a.startKey.localeCompare(b.startKey);
      }
      return b.startKey.localeCompare(a.startKey);
    });
  }, [events, todayKey]);

  const periodById = useMemo(
    () => new Map(allPeriods.map((p) => [p.periodId, p])),
    [allPeriods],
  );

  const activePeriodMeta = useMemo(
    () => (periodFilter !== "all" ? periodById.get(periodFilter) ?? null : null),
    [periodById, periodFilter],
  );

  // Kelompokkan dailyStocks per periodId lalu per stockDate untuk lookup instan
  const stocksByPeriodAndDate = useMemo(() => {
    const map = new Map<string, Map<string, SuperadminDailyStock[]>>();
    for (const row of dailyStocks) {
      let byDate = map.get(row.periodId);
      if (!byDate) {
        byDate = new Map<string, SuperadminDailyStock[]>();
        map.set(row.periodId, byDate);
      }
      const list = byDate.get(row.stockDate) ?? [];
      list.push(row);
      byDate.set(row.stockDate, list);
    }
    return map;
  }, [dailyStocks]);

  const deliveriesByPeriod = useMemo(() => {
    const map = new Map<string, SuperadminStockDelivery[]>();
    for (const d of stockDeliveries) {
      const list = map.get(d.periodId) ?? [];
      list.push(d);
      map.set(d.periodId, list);
    }
    return map;
  }, [stockDeliveries]);

  // Filter stok harian sesuai periode, hari, kondisi, & pencarian
  const matchesRowFilters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (row: SuperadminDailyStock) => {
      if (stockConditionFilter === "remaining" && row.realTimeStock <= 0) {
        return false;
      }
      if (stockConditionFilter === "low" && row.realTimeStock > 5) {
        return false;
      }
      if (
        stockConditionFilter === "pending" &&
        row.inTransitQty <= 0 &&
        row.needsReviewQty <= 0
      ) {
        return false;
      }
      if (
        q &&
        !row.productName.toLowerCase().includes(q) &&
        !row.categoryName.toLowerCase().includes(q) &&
        !row.eventName.toLowerCase().includes(q) &&
        !row.periodLocation.toLowerCase().includes(q) &&
        !row.stockDate.includes(q)
      ) {
        return false;
      }
      return true;
    };
  }, [searchQuery, stockConditionFilter]);

  const scopedDailyStocks = useMemo(() => {
    return dailyStocks.filter((row) => {
      if (periodFilter !== "all" && row.periodId !== periodFilter) return false;
      if (
        periodFilter !== "all" &&
        selectedDayKey !== "all" &&
        row.stockDate !== selectedDayKey
      ) {
        return false;
      }
      return matchesRowFilters(row);
    });
  }, [dailyStocks, periodFilter, selectedDayKey, matchesRowFilters]);

  // Filter kiriman sesuai periode aktif
  const scopedDeliveries = useMemo(() => {
    if (periodFilter === "all") return stockDeliveries;
    return stockDeliveries.filter((d) => d.periodId === periodFilter);
  }, [stockDeliveries, periodFilter]);

  const counts = useMemo(
    () => ({
      needsReview: scopedDeliveries.filter((d) => d.status === "NEEDS_REVIEW")
        .length,
      inTransit: scopedDeliveries.filter((d) => d.status === "IN_TRANSIT")
        .length,
      received: scopedDeliveries.filter((d) => d.status === "RECEIVED").length,
    }),
    [scopedDeliveries],
  );

  const dailySummary = useMemo(() => {
    const initial = scopedDailyStocks.reduce((s, r) => s + r.initialStock, 0);
    const sold = scopedDailyStocks.reduce((s, r) => s + r.soldQty, 0);
    const remaining = scopedDailyStocks.reduce(
      (s, r) => s + r.realTimeStock,
      0,
    );
    const sellThrough =
      initial > 0 ? Math.round((sold / initial) * 1000) / 10 : 0;
    return { initial, sold, remaining, sellThrough };
  }, [scopedDailyStocks]);

  const monitorRows = useMemo(
    () =>
      scopedDeliveries.filter(
        (d) => d.status === "NEEDS_REVIEW" || d.status === "IN_TRANSIT",
      ),
    [scopedDeliveries],
  );

  const allDeliveryRows = useMemo(() => {
    if (statusFilter === "all") return scopedDeliveries;
    return scopedDeliveries.filter((d) => d.status === statusFilter);
  }, [scopedDeliveries, statusFilter]);

  // Daftar periode terfilter untuk Mode Semua Periode (terkelompok per periode)
  const filteredPeriodsOverview = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPeriods.filter((p) => {
      if (lifecycleFilter !== "all" && p.lifecycle !== lifecycleFilter) {
        return false;
      }
      const periodRows = Array.from(
        stocksByPeriodAndDate.get(p.periodId)?.values() ?? [],
      ).flat();

      if (stockConditionFilter !== "all") {
        const hasMatchRow = periodRows.some(matchesRowFilters);
        if (!hasMatchRow) return false;
      }

      if (q) {
        const matchesHeader =
          p.eventName.toLowerCase().includes(q) ||
          p.location.toLowerCase().includes(q) ||
          p.dateRangeShort.toLowerCase().includes(q) ||
          p.spgNames.some((s) => s.toLowerCase().includes(q));
        const matchesProduct = periodRows.some(matchesRowFilters);
        if (!matchesHeader && !matchesProduct) return false;
      }
      return true;
    });
  }, [
    allPeriods,
    lifecycleFilter,
    stockConditionFilter,
    searchQuery,
    stocksByPeriodAndDate,
    matchesRowFilters,
  ]);

  const totalPeriodPages = Math.max(
    1,
    Math.ceil(filteredPeriodsOverview.length / PERIODS_PER_PAGE),
  );
  const safePeriodPage = Math.min(periodPage, totalPeriodPages);
  const paginatedPeriodsOverview = useMemo(() => {
    const start = (safePeriodPage - 1) * PERIODS_PER_PAGE;
    return filteredPeriodsOverview.slice(start, start + PERIODS_PER_PAGE);
  }, [filteredPeriodsOverview, safePeriodPage]);

  // Helper memilih periode (reset hari terpilih ke hari yang relevan)
  function selectPeriodScope(nextPeriodId: string) {
    setPeriodFilter(nextPeriodId);
    setPeriodPage(1);
    if (nextPeriodId === "all") {
      setSelectedDayKey("all");
      return;
    }
    const meta = periodById.get(nextPeriodId);
    if (meta && todayKey >= meta.startKey && todayKey <= meta.endKey) {
      setSelectedDayKey(todayKey);
    } else {
      setSelectedDayKey("all");
    }
  }

  // Untuk modal Kirim Stok: lookup event & periode terpilih
  const selectedDispatchEvent = useMemo(
    () => events.find((e) => e.id === dispatchForm.eventId) ?? events[0],
    [events, dispatchForm.eventId],
  );

  const selectedDispatchPeriodMeta = useMemo(
    () =>
      periodById.get(dispatchForm.periodId) ??
      allPeriods.find((p) => p.eventId === dispatchForm.eventId) ??
      null,
    [periodById, dispatchForm.periodId, allPeriods, dispatchForm.eventId],
  );

  // Cari hari sumber terdekat di periode yang sama untuk fitur "Salin daftar produk kemarin"
  const findCopySourceForDate = useCallback(
    (
      periodId: string,
      targetDate: string,
    ): { dateKey: string; rows: SuperadminDailyStock[] } | null => {
      const byDate = stocksByPeriodAndDate.get(periodId);
      if (!byDate || byDate.size === 0) return null;
      const populatedDates = Array.from(byDate.keys())
        .filter((d) => d !== targetDate && (byDate.get(d)?.length ?? 0) > 0)
        .sort();
      if (populatedDates.length === 0) return null;
      const earlier = populatedDates.filter((d) => d < targetDate);
      const chosenDate =
        earlier.length > 0
          ? earlier[earlier.length - 1]
          : populatedDates[populatedDates.length - 1];
      const rows = byDate.get(chosenDate) ?? [];
      return rows.length > 0 ? { dateKey: chosenDate, rows } : null;
    },
    [stocksByPeriodAndDate],
  );

  const dispatchCopySource = useMemo(() => {
    if (!dispatchForm.periodId || !dispatchForm.targetDate) return null;
    return findCopySourceForDate(
      dispatchForm.periodId,
      dispatchForm.targetDate,
    );
  }, [dispatchForm.periodId, dispatchForm.targetDate, findCopySourceForDate]);

  // Buka Modal Kirim Stok dengan inisialisasi dinamis (zero mock hardcode)
  function openDispatchModal(
    preselectPeriodId?: string,
    preselectDate?: string,
    prefillFromRows?: SuperadminDailyStock[],
  ) {
    const chosenPeriod =
      (preselectPeriodId ? periodById.get(preselectPeriodId) : null) ??
      activePeriodMeta ??
      allPeriods[0] ??
      null;

    let defaultDate =
      preselectDate ||
      (selectedDayKey !== "all" ? selectedDayKey : "") ||
      todayKey;
    if (chosenPeriod) {
      if (defaultDate < chosenPeriod.startKey) {
        defaultDate = chosenPeriod.startKey;
      } else if (defaultDate > chosenPeriod.endKey) {
        defaultDate = chosenPeriod.endKey;
      }
    }

    const initialItems: DispatchRowItem[] =
      prefillFromRows && prefillFromRows.length > 0
        ? prefillFromRows.map((row) => ({
            rowId: nextRowId("copy"),
            productId: row.productId,
            qty: formatThousandsId(String(Math.max(1, row.initialStock))),
          }))
        : products[0]
          ? [
              {
                rowId: nextRowId("row"),
                productId: products[0].id,
                qty: "10",
              },
            ]
          : [];

    setDispatchForm({
      eventId: chosenPeriod?.eventId ?? events[0]?.id ?? "",
      periodId: chosenPeriod?.periodId ?? events[0]?.periods[0]?.id ?? "",
      targetDate: defaultDate,
      dispatchNote: "",
      items: initialItems,
    });
    setDispatchErrors({});
    setDispatchOpen(true);
  }

  function applyCopyFromSource(rows: SuperadminDailyStock[]) {
    const validRows = rows.filter((r) =>
      products.some((p) => p.id === r.productId),
    );
    if (validRows.length === 0) return;
    setDispatchForm((f) => ({
      ...f,
      items: validRows.map((row) => ({
        rowId: nextRowId("copy"),
        productId: row.productId,
        qty: formatThousandsId(String(Math.max(1, row.initialStock))),
      })),
    }));
    setDispatchErrors((err) => ({ ...err, items: "" }));
  }

  function addDispatchItemRow() {
    const usedIds = new Set(dispatchForm.items.map((i) => i.productId));
    const nextProd = products.find((p) => !usedIds.has(p.id)) ?? products[0];
    if (!nextProd) return;
    setDispatchForm((f) => ({
      ...f,
      items: [
        ...f.items,
        {
          rowId: nextRowId("row"),
          productId: nextProd.id,
          qty: "10",
        },
      ],
    }));
    setDispatchErrors((err) => ({ ...err, items: "" }));
  }

  function removeDispatchItemRow(rowId: string) {
    setDispatchForm((f) => ({
      ...f,
      items: f.items.filter((item) => item.rowId !== rowId),
    }));
  }

  function handleDispatchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!dispatchForm.eventId || !dispatchForm.periodId) {
      errs.eventId = "Pilih event dan periode tujuan.";
    }
    if (!dispatchForm.targetDate) {
      errs.targetDate = "Tanggal target stok wajib dipilih.";
    } else if (selectedDispatchPeriodMeta) {
      if (
        dispatchForm.targetDate < selectedDispatchPeriodMeta.startKey ||
        dispatchForm.targetDate > selectedDispatchPeriodMeta.endKey
      ) {
        errs.targetDate = `Tanggal target harus di dalam periode (${selectedDispatchPeriodMeta.startKey} s.d. ${selectedDispatchPeriodMeta.endKey}).`;
      }
    }

    if (dispatchForm.items.length === 0) {
      errs.items = "Tambahkan minimal 1 produk yang akan dikirim.";
    }

    const parsedItems: Array<{
      productId: string;
      productName: string;
      quantity: number;
    }> = [];
    const seenProducts = new Set<string>();

    dispatchForm.items.forEach((row, idx) => {
      if (!row.productId) {
        errs[`item-${row.rowId}`] = `Baris ${idx + 1}: pilih produk.`;
        return;
      }
      if (seenProducts.has(row.productId)) {
        errs[`item-${row.rowId}`] =
          "Produk ini sudah dipilih di baris lain. Gabungkan jumlahnya.";
        return;
      }
      seenProducts.add(row.productId);
      const qtyRes = validatePositiveInt(
        stripNonDigits(row.qty),
        "Jumlah kirim",
        5000,
      );
      if (qtyRes.error || qtyRes.value === null) {
        errs[`item-${row.rowId}`] = qtyRes.error ?? "Jumlah tidak valid.";
        return;
      }
      const prod = products.find((p) => p.id === row.productId);
      parsedItems.push({
        productId: row.productId,
        productName: prod?.name ?? "Produk",
        quantity: qtyRes.value,
      });
    });

    if (Object.keys(errs).length > 0 || parsedItems.length === 0) {
      setDispatchErrors(errs);
      return;
    }

    const evt = events.find((x) => x.id === dispatchForm.eventId);
    const assignedSpgNames =
      selectedDispatchPeriodMeta?.spgNames.join(", ") ||
      "Belum ada SPG ditugaskan";
    const totalPcs = parsedItems.reduce((s, i) => s + i.quantity, 0);
    const summaryList = parsedItems
      .map((i) => `${i.productName} (${i.quantity} pcs)`)
      .join(", ");

    const payload = {
      eventId: dispatchForm.eventId,
      periodId: dispatchForm.periodId,
      targetDate: dispatchForm.targetDate,
      spgName: assignedSpgNames,
      dispatchNote:
        dispatchForm.dispatchNote.trim() ||
        `Pengiriman stok harian ${dispatchForm.targetDate}.`,
      items: parsedItems.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
      })),
    };

    setDispatchOpen(false);
    setConfirmConfig({
      title: `Kirim ${parsedItems.length} produk (${totalPcs} pcs) ke "${evt?.name ?? "Event"}"?`,
      description:
        "Kiriman akan masuk ke notifikasi SPG untuk dikonfirmasi saat tiba di booth. Stok harian baru bertambah setelah dikonfirmasi.",
      confirmLabel: "Kirim Stok",
      onBack: () => setDispatchOpen(true),
      changes: [
        {
          field: "Event & Periode",
          before: null,
          after: selectedDispatchPeriodMeta?.label ?? evt?.name ?? "–",
        },
        {
          field: "Tanggal target",
          before: null,
          after: `${payload.targetDate} (${formatDateKeyLong(payload.targetDate)})`,
        },
        {
          field: "Total kiriman",
          before: null,
          after: `${parsedItems.length} varian · ${totalPcs} pcs`,
        },
        { field: "Rincian produk", before: null, after: summaryList },
        { field: "SPG bertugas", before: null, after: assignedSpgNames },
      ],
      onConfirm: async () => setFeedback(await dispatchStockBatch(payload)),
    });
  }

  function handleReviseSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!revisingDelivery) return;
    const qtyRes = validatePositiveInt(
      stripNonDigits(reviseQty),
      "Jumlah revisi",
      5000,
    );
    if (qtyRes.error || qtyRes.value === null) {
      setReviseError(qtyRes.error ?? "Jumlah revisi tidak valid.");
      return;
    }

    const target = revisingDelivery;
    const nextQty = qtyRes.value;
    const note = reviseNote.trim();
    setRevisingDelivery(null);
    setConfirmConfig({
      title: `Revisi kiriman menjadi ${nextQty} pcs dan kirim ulang?`,
      description: `Status kiriman akan kembali ke "Menunggu SPG" agar ${target.spgName} dapat mengonfirmasi ulang jumlah terbaru.`,
      confirmLabel: "Simpan Perubahan",
      onBack: () => setRevisingDelivery(target),
      changes: [
        {
          field: "Jumlah dikirim",
          before: `${target.dispatchedQty} pcs`,
          after: `${nextQty} pcs`,
        },
        {
          field: "Status kiriman",
          before: "Perlu Ditinjau (Selisih)",
          after: "Menunggu SPG",
        },
      ],
      onConfirm: async () =>
        setFeedback(await reviseDiscrepancyDelivery(target.id, nextQty, note)),
    });
  }

  function requestOwnerConfirm(delivery: SuperadminStockDelivery) {
    const isHistorical = delivery.targetDate < todayKey;
    setConfirmConfig({
      title: `Konfirmasi penerimaan ${delivery.dispatchedQty} pcs ${delivery.productName}?`,
      description: isHistorical
        ? `Kiriman tanggal ${delivery.targetDate} sudah lewat hari ini sehingga SPG tidak bisa mengonfirmasi sendiri. Konfirmasi Owner akan langsung menambah stok harian tanggal tersebut.`
        : "Konfirmasi atas nama Owner akan langsung menandai kiriman diterima dan menambah stok booth.",
      confirmLabel: "Konfirmasi Diterima",
      requireReason: true,
      reasonLabel: "Alasan konfirmasi oleh Owner",
      reasonPlaceholder: isHistorical
        ? "Contoh: SPG lupa klik konfirmasi kemarin, fisik sudah terverifikasi…"
        : "Contoh: Fisik barang diterima dan diverifikasi langsung oleh Owner…",
      changes: [
        {
          field: "Tanggal target",
          before: null,
          after: delivery.targetDate,
        },
        {
          field: "Jumlah masuk stok",
          before: "0 pcs (Menunggu)",
          after: `+${delivery.dispatchedQty} pcs`,
        },
        {
          field: "Status kiriman",
          before: STATUS_LABELS[delivery.status],
          after: "Diterima (Konfirmasi Owner)",
        },
      ],
      onConfirm: async (reason) =>
        setFeedback(await confirmDeliveryByOwner(delivery.id, reason ?? "")),
    });
  }

  function openRescheduleModal(delivery: SuperadminStockDelivery) {
    setReschedulingDelivery(delivery);
    const meta = periodById.get(delivery.periodId);
    const candidate =
      meta?.days.find((d) => d.dateKey !== delivery.targetDate && d.dateKey >= todayKey)
        ?.dateKey ??
      meta?.days.find((d) => d.dateKey !== delivery.targetDate)?.dateKey ??
      todayKey;
    setRescheduleDate(candidate);
    setRescheduleReason("");
    setRescheduleError(null);
  }

  function handleRescheduleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reschedulingDelivery) return;
    if (!rescheduleDate) {
      setRescheduleError("Pilih tanggal target baru.");
      return;
    }
    if (rescheduleDate === reschedulingDelivery.targetDate) {
      setRescheduleError("Tanggal baru harus berbeda dari tanggal sebelumnya.");
      return;
    }
    const periodMeta = periodById.get(reschedulingDelivery.periodId);
    if (
      periodMeta &&
      (rescheduleDate < periodMeta.startKey ||
        rescheduleDate > periodMeta.endKey)
    ) {
      setRescheduleError(
        `Tanggal baru harus berada dalam periode event (${periodMeta.startKey} s.d. ${periodMeta.endKey}).`,
      );
      return;
    }
    const reasonErr = validateRequiredText(
      rescheduleReason,
      "Alasan pindah tanggal",
      5,
      200,
    );
    if (reasonErr) {
      setRescheduleError(reasonErr);
      return;
    }

    const target = reschedulingDelivery;
    const nextDate = rescheduleDate;
    const reason = rescheduleReason.trim();
    setReschedulingDelivery(null);
    setConfirmConfig({
      title: `Pindahkan kiriman ${target.productName} ke ${nextDate}?`,
      description:
        "Kiriman yang belum dikonfirmasi akan dialihkan ke alokasi stok tanggal baru dalam periode event yang sama.",
      confirmLabel: "Pindah Tanggal",
      onBack: () => setReschedulingDelivery(target),
      changes: [
        {
          field: "Tanggal target",
          before: target.targetDate,
          after: nextDate,
        },
        {
          field: "Jumlah kiriman",
          before: `${target.dispatchedQty} pcs`,
          after: `${target.dispatchedQty} pcs`,
        },
        { field: "Alasan", before: null, after: reason },
      ],
      onConfirm: async () =>
        setFeedback(await rescheduleDeliveryItem(target.id, nextDate, reason)),
    });
  }

  function requestCancel(delivery: SuperadminStockDelivery) {
    setConfirmConfig({
      title: `Batalkan kiriman ${delivery.dispatchedQty} pcs ${delivery.productName}?`,
      description:
        "Kiriman akan ditandai Dibatalkan dan hilang dari daftar tunggu konfirmasi SPG.",
      confirmLabel: "Batalkan (Void)",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Alasan pembatalan kiriman",
      reasonPlaceholder:
        "Contoh: Salah pilih produk atau stok booth sudah cukup…",
      changes: [
        {
          field: "Status kiriman",
          before: STATUS_LABELS[delivery.status],
          after: "Dibatalkan",
        },
      ],
      onConfirm: async (reason) =>
        setFeedback(await cancelPendingDelivery(delivery.id, reason ?? "")),
    });
  }

  function openCorrectStockModal(row: SuperadminDailyStock) {
    setCorrectingStock(row);
    setCorrectInitial(formatThousandsId(String(row.initialStock)));
    setCorrectRemaining(formatThousandsId(String(row.realTimeStock)));
    setCorrectReason("");
    setCorrectErrors({});
  }

  function handleCorrectStockSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!correctingStock) return;
    const errs: Record<string, string> = {};
    const initRes = validateNonNegativeInt(
      stripNonDigits(correctInitial),
      "Total stok awal",
    );
    if (initRes.error) errs.initial = initRes.error;
    const remRes = validateNonNegativeInt(
      stripNonDigits(correctRemaining),
      "Sisa stok fisik",
    );
    if (remRes.error) errs.remaining = remRes.error;
    const reasonErr = validateRequiredText(
      correctReason,
      "Alasan koreksi stok",
      5,
      240,
    );
    if (reasonErr) errs.reason = reasonErr;

    if (
      Object.keys(errs).length > 0 ||
      initRes.value === null ||
      remRes.value === null
    ) {
      setCorrectErrors(errs);
      return;
    }

    if (
      initRes.value === correctingStock.initialStock &&
      remRes.value === correctingStock.realTimeStock
    ) {
      setCorrectErrors({
        remaining: "Ubah minimal salah satu angka stok sebelum menyimpan.",
      });
      return;
    }

    const target = correctingStock;
    const nextInit = initRes.value;
    const nextRem = remRes.value;
    const reason = correctReason.trim();
    setCorrectingStock(null);
    setConfirmConfig({
      title: `Koreksi stok harian ${target.productName} (${target.stockDate})?`,
      description:
        "Perubahan dicatat permanen pada Riwayat Mutasi Stok & Log Audit dengan alasan koreksi Anda.",
      confirmLabel: "Simpan Koreksi",
      onBack: () => setCorrectingStock(target),
      changes: [
        {
          field: "Stok awal harian",
          before: `${target.initialStock} pcs`,
          after: `${nextInit} pcs`,
        },
        {
          field: "Sisa stok booth",
          before: `${target.realTimeStock} pcs`,
          after: `${nextRem} pcs`,
        },
        { field: "Alasan koreksi", before: null, after: reason },
      ],
      onConfirm: async () =>
        setFeedback(
          await correctDailyStock(target.id, {
            initialStock:
              nextInit !== target.initialStock ? nextInit : undefined,
            realTimeStock:
              nextRem !== target.realTimeStock ? nextRem : undefined,
            reason,
          }),
        ),
    });
  }

  async function openHistoryModal(row: SuperadminDailyStock) {
    setHistoryTarget(row);
    setHistoryItems([]);
    setHistoryLoading(true);
    try {
      const items = await loadDailyStockHistory(row.id);
      setHistoryItems(items);
    } finally {
      setHistoryLoading(false);
    }
  }

  // Render tabel baris produk di dalam 1 tanggal tertentu (tanpa kolom Event/Tanggal yang repetitif!)
  function renderDayStockTable(rows: SuperadminDailyStock[]) {
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] border-collapse text-left">
          <thead>
            <tr className="border-b border-ink/12 bg-surface-subtle/60 type-meta font-bold text-muted">
              <th className="px-3.5 py-2.5">Produk</th>
              <th className="px-3 py-2.5 text-right">Alokasi / Masuk</th>
              <th className="px-3 py-2.5 text-right">Terjual</th>
              <th className="px-3 py-2.5 text-right">Sisa Booth</th>
              <th className="px-3.5 py-2.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/10 type-secondary">
            {rows.map((r) => {
              const pct =
                r.sellThroughPct !== null
                  ? Math.round(r.sellThroughPct)
                  : r.initialStock > 0
                    ? Math.round((r.soldQty / r.initialStock) * 100)
                    : 0;
              return (
                <tr
                  key={r.id}
                  className={cn(
                    "transition-colors duration-100 hover:bg-surface-subtle/40",
                    r.needsReviewQty > 0
                      ? "bg-surface-warm/70"
                      : r.realTimeStock === 0
                        ? "bg-surface-subtle/30"
                        : "bg-surface-card",
                  )}
                >
                  <td className="px-3.5 py-2.5">
                    <p className="font-bold text-ink">{r.productName}</p>
                    {r.categoryName && (
                      <p className="type-meta text-muted">{r.categoryName}</p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <p className="font-bold text-ink">{r.initialStock} pcs</p>
                    <div className="mt-0.5 flex flex-wrap justify-end gap-1">
                      {r.inTransitQty > 0 && (
                        <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-bold text-primary">
                          +{r.inTransitQty} menunggu
                        </span>
                      )}
                      {r.needsReviewQty > 0 && (
                        <span className="rounded-full bg-warning px-2 py-0.5 text-[11px] font-bold text-ink">
                          {r.needsReviewQty} selisih
                        </span>
                      )}
                      {r.inTransitQty === 0 && r.needsReviewQty === 0 && (
                        <span className="text-[11px] text-muted">
                          Diterima penuh
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <p className="font-bold text-success">{r.soldQty} pcs</p>
                    <p className="text-[11px] text-muted">
                      {pct}% terjual
                      {r.manualAdjustment !== 0
                        ? ` · kor ${r.manualAdjustment > 0 ? "+" : ""}${r.manualAdjustment}`
                        : ""}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <span
                      className={cn(
                        "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
                        r.realTimeStock === 0
                          ? "border border-ink/20 bg-surface-subtle text-muted"
                          : r.realTimeStock <= 5
                            ? "bg-warning text-ink"
                            : "bg-secondary/15 text-secondary",
                      )}
                    >
                      {r.realTimeStock} pcs
                    </span>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {r.realTimeStock === 0
                        ? "Habis"
                        : r.realTimeStock <= 5
                          ? "Menipis"
                          : "Tersedia"}
                    </p>
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <Tooltip label="Koreksi stok awal / sisa fisik">
                        <button
                          type="button"
                          onClick={() => openCorrectStockModal(r)}
                          className="hit-target inline-flex items-center gap-1 rounded-control border border-ink/30 bg-surface-card px-2.5 type-meta font-bold text-ink hover:bg-surface-subtle"
                        >
                          <SlidersHorizontal
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          Koreksi
                        </button>
                      </Tooltip>
                      <Tooltip label="Lihat riwayat mutasi stok harian ini">
                        <button
                          type="button"
                          onClick={() => void openHistoryModal(r)}
                          aria-label={`Riwayat mutasi ${r.productName} tanggal ${r.stockDate}`}
                          className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
                        >
                          <History aria-hidden="true" className="size-4" />
                        </button>
                      </Tooltip>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  // Render blok 1 hari di dalam periode tertentu
  function renderPeriodDaySection(
    meta: PeriodMeta,
    day: PeriodDaySlot,
    rows: SuperadminDailyStock[],
  ) {
    const dayInitial = rows.reduce((s, r) => s + r.initialStock, 0);
    const daySold = rows.reduce((s, r) => s + r.soldQty, 0);
    const dayRemaining = rows.reduce((s, r) => s + r.realTimeStock, 0);
    const copySrc =
      rows.length === 0 ? findCopySourceForDate(meta.periodId, day.dateKey) : null;

    return (
      <div
        key={`${meta.periodId}-${day.dateKey}`}
        className="overflow-hidden rounded-panel border border-ink/15 bg-surface-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/12 bg-surface-subtle/75 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-primary/12 px-2.5 py-0.5 type-meta font-bold text-primary">
              Hari {day.dayIndex}
            </span>
            <span className="type-secondary font-bold text-ink">
              {day.fullLabel}
            </span>
            {day.dateKey === todayKey && (
              <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-cream">
                Hari Ini
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {rows.length > 0 && (
              <span className="type-meta tabular-nums text-muted">
                Alokasi <strong className="text-ink">{dayInitial}</strong> ·
                Terjual <strong className="text-success">{daySold}</strong> ·
                Sisa <strong className="text-secondary">{dayRemaining}</strong>{" "}
                pcs
              </span>
            )}
            <button
              type="button"
              onClick={() => openDispatchModal(meta.periodId, day.dateKey)}
              className="hit-target inline-flex items-center gap-1 rounded-control border border-primary/40 bg-surface-card px-2.5 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              Kirim Stok {day.dayMonthLabel}
            </button>
          </div>
        </div>

        {rows.length > 0 ? (
          renderDayStockTable(rows)
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 type-secondary text-muted">
            <span>
              Belum ada stok dialokasikan untuk Hari {day.dayIndex} (
              {day.dayMonthLabel}).
            </span>
            {copySrc && (
              <button
                type="button"
                onClick={() =>
                  openDispatchModal(meta.periodId, day.dateKey, copySrc.rows)
                }
                className="hit-target inline-flex items-center gap-1.5 rounded-control border border-secondary/40 bg-surface-card px-3 type-meta font-bold text-secondary hover:bg-secondary hover:text-cream"
              >
                <Copy aria-hidden="true" className="size-3.5" />
                Salin {copySrc.rows.length} produk dari {copySrc.dateKey.slice(5)}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Kolom Tab 2 & 3: Kiriman Stok
  const deliveryColumns: DataTableColumn<SuperadminStockDelivery>[] = [
    {
      id: "date",
      header: "Tanggal Target",
      initialWidth: 130,
      sortValue: (d) => `${d.targetDate}-${d.sentAt}`,
      cell: (d) => {
        const isPastPending =
          d.targetDate < todayKey &&
          (d.status === "IN_TRANSIT" || d.status === "NEEDS_REVIEW");
        return (
          <div className="tabular-nums">
            <p className="font-bold text-ink">{d.targetDate}</p>
            <p className="type-meta text-muted">{d.sentAt.slice(11, 16)} WIB</p>
            {isPastPending && (
              <span className="mt-0.5 inline-block rounded-full bg-warning px-2 py-0.5 text-[11px] font-bold text-ink">
                Historis
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "item",
      header: "Produk & Periode Event",
      initialWidth: 280,
      minWidth: 210,
      sortValue: (d) => d.productName,
      cell: (d) => {
        const meta = periodById.get(d.periodId);
        return (
          <div>
            <p className="font-bold text-ink">{d.productName}</p>
            <p className="type-meta text-muted">
              {meta ? meta.label : d.eventName} · SPG: {d.spgName}
            </p>
            {d.reviewNote && (
              <p className="mt-1 flex items-center gap-1.5 type-meta font-bold text-primary">
                <AlertTriangle
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                <span>Laporan SPG: {d.reviewNote}</span>
              </p>
            )}
            {d.cancelReason && (
              <p className="mt-1 type-meta font-bold text-danger">
                Alasan batal: {d.cancelReason}
              </p>
            )}
          </div>
        );
      },
    },
    {
      id: "qty",
      header: "Dikirim / Dilapor",
      align: "right",
      initialWidth: 135,
      sortValue: (d) => d.dispatchedQty,
      cell: (d) => (
        <div className="tabular-nums">
          <p className="font-bold text-ink">{d.dispatchedQty} pcs</p>
          <p className="type-meta text-muted">
            {d.reportedQty !== null
              ? `Fisik SPG: ${d.reportedQty} pcs`
              : "Belum dikonfirmasi"}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 155,
      sortValue: (d) => d.status,
      cell: (d) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            d.status === "NEEDS_REVIEW"
              ? "bg-warning text-ink"
              : d.status === "IN_TRANSIT"
                ? "bg-primary text-cream"
                : d.status === "RECEIVED"
                  ? "bg-secondary text-cream"
                  : "border border-danger/40 bg-surface-card text-danger",
          )}
        >
          {STATUS_LABELS[d.status]}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 255,
      cell: (d) => {
        const isPending =
          d.status === "NEEDS_REVIEW" || d.status === "IN_TRANSIT";
        const isPast = d.targetDate < todayKey;
        return (
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
            {d.status === "NEEDS_REVIEW" && (
              <button
                type="button"
                onClick={() => {
                  setRevisingDelivery(d);
                  setReviseQty(
                    formatThousandsId(
                      String(d.reportedQty ?? d.dispatchedQty),
                    ),
                  );
                  setReviseNote("");
                  setReviseError(null);
                }}
                className="hit-target inline-flex items-center gap-1 rounded-control bg-primary px-2.5 type-meta font-bold text-cream hover:bg-primary-hover"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                Revisi
              </button>
            )}
            {d.status === "IN_TRANSIT" && (
              <Tooltip
                label={
                  isPast
                    ? "Wajib dikonfirmasi Owner karena tanggal kiriman sudah lewat"
                    : "Konfirmasi penerimaan barang atas nama Owner"
                }
              >
                <button
                  type="button"
                  onClick={() => requestOwnerConfirm(d)}
                  className={cn(
                    "hit-target inline-flex items-center gap-1 rounded-control px-2.5 type-meta font-bold",
                    isPast
                      ? "bg-primary text-cream hover:bg-primary-hover"
                      : "border border-secondary bg-surface-card text-secondary hover:bg-secondary hover:text-cream",
                  )}
                >
                  <CheckCircle2 aria-hidden="true" className="size-3.5" />
                  Konfirmasi
                </button>
              </Tooltip>
            )}
            {isPending && (
              <Tooltip label="Pindahkan kiriman ke tanggal target lain dalam periode yang sama">
                <button
                  type="button"
                  onClick={() => openRescheduleModal(d)}
                  aria-label={`Pindah tanggal kiriman ${d.productName}`}
                  className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
                >
                  <CalendarClock aria-hidden="true" className="size-4" />
                </button>
              </Tooltip>
            )}
            {isPending && (
              <Tooltip label="Batalkan kiriman ini">
                <button
                  type="button"
                  onClick={() => requestCancel(d)}
                  aria-label={`Batalkan kiriman ${d.productName}`}
                  className="hit-target grid place-items-center rounded-control border border-danger/40 bg-surface-card text-danger hover:bg-danger hover:text-cream"
                >
                  <Ban aria-hidden="true" className="size-4" />
                </button>
              </Tooltip>
            )}
            {!isPending && <span className="type-meta text-muted">–</span>}
          </div>
        );
      },
    },
  ];

  const dispatchTotalPcs = dispatchForm.items.reduce((sum, item) => {
    const n = Number.parseInt(stripNonDigits(item.qty), 10);
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);

  // Periode cepat (Berlangsung & Mendatang) untuk tombol pintas di atas
  const quickFocusPeriods = useMemo(
    () =>
      allPeriods
        .filter((p) => p.lifecycle === "ACTIVE" || p.lifecycle === "UPCOMING")
        .slice(0, 4),
    [allPeriods],
  );

  // Slot hari lengkap untuk periode aktif (termasuk tanggal di luar rentang bila ada data lama)
  const activePeriodDaySlots = useMemo(() => {
    if (!activePeriodMeta) return [];
    const base = [...activePeriodMeta.days];
    const known = new Set(base.map((d) => d.dateKey));
    const extraDates = Array.from(
      stocksByPeriodAndDate.get(activePeriodMeta.periodId)?.keys() ?? [],
    )
      .filter((d) => !known.has(d))
      .sort();
    for (const dateKey of extraDates) {
      base.push({
        dayIndex: base.length + 1,
        dateKey,
        dayMonthLabel: dateKey.slice(5),
        weekdayLabel: "",
        fullLabel: formatDateKeyLong(dateKey),
      });
    }
    return base;
  }, [activePeriodMeta, stocksByPeriodAndDate]);

  const activePeriodsByLifecycle = useMemo(
    () => ({
      ACTIVE: allPeriods.filter((p) => p.lifecycle === "ACTIVE"),
      UPCOMING: allPeriods.filter((p) => p.lifecycle === "UPCOMING"),
      PAST: allPeriods.filter((p) => p.lifecycle === "PAST"),
    }),
    [allPeriods],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">
            Stok Harian &amp; Konfirmasi SPG
          </h1>
          <p className="mt-1 type-secondary text-muted">
            Stok dikelompokkan tegas per periode event dan hari pelaksanaan agar
            alokasi pagi, sisa booth, dan selisih antar-periode tidak tercampur.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openDispatchModal()}
          disabled={events.length === 0 || products.length === 0}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover disabled:opacity-50"
        >
          <Truck aria-hidden="true" className="size-4" />
          {activePeriodMeta && selectedDayKey !== "all"
            ? `Kirim Stok (${selectedDayKey.slice(5)})`
            : "Kirim Stok Harian"}
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {/* Pemilih Periode Event Persisten (Context Switcher) */}
      <div className="rounded-panel border border-ink/15 bg-surface-card p-3.5 md:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="stock-period-switcher"
              className="inline-flex items-center gap-1.5 type-secondary font-bold text-ink"
            >
              <CalendarDays
                aria-hidden="true"
                className="size-4 text-primary"
              />
              Fokus Periode Event:
            </label>
            <select
              id="stock-period-switcher"
              value={periodFilter}
              onChange={(e) => selectPeriodScope(e.target.value)}
              className="hit-target max-w-full rounded-control border border-ink/40 bg-surface-card px-3 type-secondary font-bold text-ink sm:min-w-[300px]"
            >
              <option value="all">
                Semua Periode ({allPeriods.length} periode · terkelompok)
              </option>
              {activePeriodsByLifecycle.ACTIVE.length > 0 && (
                <optgroup label="Sedang Berlangsung">
                  {activePeriodsByLifecycle.ACTIVE.map((p) => (
                    <option key={p.periodId} value={p.periodId}>
                      [Berlangsung] {p.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {activePeriodsByLifecycle.UPCOMING.length > 0 && (
                <optgroup label="Mendatang">
                  {activePeriodsByLifecycle.UPCOMING.map((p) => (
                    <option key={p.periodId} value={p.periodId}>
                      [Mendatang] {p.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {activePeriodsByLifecycle.PAST.length > 0 && (
                <optgroup label="Selesai">
                  {activePeriodsByLifecycle.PAST.map((p) => (
                    <option key={p.periodId} value={p.periodId}>
                      [Selesai] {p.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {periodFilter !== "all" && (
              <button
                type="button"
                onClick={() => selectPeriodScope("all")}
                className="hit-target inline-flex items-center gap-1 rounded-control border border-ink/25 bg-surface-subtle px-2.5 type-meta font-bold text-ink hover:bg-surface-warm"
              >
                <ArrowLeft aria-hidden="true" className="size-3.5" />
                Semua Periode
              </button>
            )}
          </div>

          {quickFocusPeriods.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="type-meta text-muted">Akses cepat:</span>
              {quickFocusPeriods.map((p) => {
                const isSelected = periodFilter === p.periodId;
                return (
                  <button
                    key={p.periodId}
                    type="button"
                    onClick={() =>
                      selectPeriodScope(isSelected ? "all" : p.periodId)
                    }
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 type-meta font-bold transition-colors duration-150",
                      isSelected
                        ? "border-primary bg-primary text-cream"
                        : "border-ink/20 bg-surface-subtle text-ink hover:bg-surface-warm",
                    )}
                  >
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        p.lifecycle === "ACTIVE"
                          ? isSelected
                            ? "bg-cream"
                            : "bg-success"
                          : isSelected
                            ? "bg-cream/80"
                            : "bg-warning",
                      )}
                    />
                    <span
                      title={p.eventName}
                      className="max-w-[160px] truncate"
                    >
                      {p.eventName}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 4 Kartu KPI Operasional */}
      <div className="grid grid-cols-2 gap-2.5 md:gap-4 lg:grid-cols-4">
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-muted">
            <Package aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span className="truncate" title="Total Alokasi Harian">
              Total Alokasi
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {dailySummary.initial.toLocaleString("id-ID")}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              pcs
            </span>
          </p>
        </div>

        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-muted">
            <ShoppingBag
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
            <span className="truncate" title="Terjual di Event">
              Terjual ({dailySummary.sellThrough}%)
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {dailySummary.sold.toLocaleString("id-ID")}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              pcs
            </span>
          </p>
        </div>

        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-muted">
            <Boxes
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span className="truncate" title="Sisa Stok di Booth">
              Sisa di Booth
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-secondary md:text-2xl">
            {dailySummary.remaining.toLocaleString("id-ID")}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              pcs
            </span>
          </p>
        </div>

        <div
          className={cn(
            "min-w-0 rounded-panel border p-3 md:p-4",
            counts.needsReview > 0
              ? "border-warning bg-surface-warm"
              : "border-ink/15 bg-surface-card",
          )}
        >
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-ink/80">
            <AlertTriangle
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span className="truncate" title="Selisih & Menunggu Konfirmasi">
              Tinjau / Menunggu
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {counts.needsReview + counts.inTransit}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              ({counts.needsReview} selisih · {counts.inTransit} tunggu)
            </span>
          </p>
        </div>
      </div>

      <Tabs
        label="Tampilan stok harian dan pengiriman"
        defaultTabId="daily"
        variant="underline"
        onTabChange={() => setStatusFilter("all")}
        tabs={[
          {
            id: "daily",
            label: `Stok Harian & Sisa (${scopedDailyStocks.length})`,
            content: activePeriodMeta ? (
              /* MODE A: FOKUS 1 PERIODE EVENT + STRIP HARI PELAKSANAAN */
              <div className="space-y-4">
                {/* Banner Konteks Periode Terpilih */}
                <div className="rounded-panel border border-primary/25 bg-surface-warm/60 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 type-meta font-bold",
                            activePeriodMeta.lifecycle === "ACTIVE"
                              ? "bg-secondary text-cream"
                              : activePeriodMeta.lifecycle === "UPCOMING"
                                ? "bg-warning text-ink"
                                : "border border-ink/20 bg-surface-card text-muted",
                          )}
                        >
                          {PERIOD_LIFECYCLE_LABEL[activePeriodMeta.lifecycle]}
                        </span>
                        {activePeriodMeta.totalEditions > 1 && (
                          <span className="rounded-full bg-surface-card px-2.5 py-0.5 type-meta font-bold text-primary">
                            Periode #{activePeriodMeta.editionNumber} dari{" "}
                            {activePeriodMeta.totalEditions}
                          </span>
                        )}
                        <h2 className="type-label text-ink">
                          {activePeriodMeta.eventName}
                        </h2>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 type-meta text-ink/80">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays
                            aria-hidden="true"
                            className="size-3.5 text-primary"
                          />
                          {activePeriodMeta.dateRangeShort} (
                          {activePeriodMeta.days.length} hari)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin
                            aria-hidden="true"
                            className="size-3.5 text-primary"
                          />
                          {activePeriodMeta.location}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users
                            aria-hidden="true"
                            className="size-3.5 text-primary"
                          />
                          SPG:{" "}
                          {activePeriodMeta.spgNames.length > 0
                            ? activePeriodMeta.spgNames.join(", ")
                            : "Belum ditugaskan"}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        openDispatchModal(
                          activePeriodMeta.periodId,
                          selectedDayKey !== "all" ? selectedDayKey : undefined,
                        )
                      }
                      className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3.5 type-secondary font-bold text-cream hover:bg-primary-hover"
                    >
                      <Plus aria-hidden="true" className="size-4" />
                      Kirim Stok Periode Ini
                    </button>
                  </div>

                  {/* Strip Chip Hari Pelaksanaan (Hari 1, Hari 2, ...) */}
                  <div className="mt-3.5 border-t border-ink/12 pt-3">
                    <p className="mb-2 type-meta font-bold text-ink/75">
                      Pilih Hari Pelaksanaan:
                    </p>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedDayKey("all")}
                        className={cn(
                          "shrink-0 rounded-control border px-3 py-2 text-left transition-colors duration-150",
                          selectedDayKey === "all"
                            ? "border-primary bg-primary text-cream"
                            : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
                        )}
                      >
                        <p className="type-meta font-bold">Semua Hari</p>
                        <p
                          className={cn(
                            "text-[11px] tabular-nums",
                            selectedDayKey === "all"
                              ? "text-cream/85"
                              : "text-muted",
                          )}
                        >
                          {activePeriodDaySlots.length} hari periode
                        </p>
                      </button>

                      {activePeriodDaySlots.map((day) => {
                        const dayRows =
                          stocksByPeriodAndDate
                            .get(activePeriodMeta.periodId)
                            ?.get(day.dateKey) ?? [];
                        const dayRem = dayRows.reduce(
                          (s, r) => s + r.realTimeStock,
                          0,
                        );
                        const hasIssue = dayRows.some(
                          (r) => r.needsReviewQty > 0 || r.inTransitQty > 0,
                        );
                        const isSelected = selectedDayKey === day.dateKey;
                        const isToday = day.dateKey === todayKey;

                        return (
                          <button
                            key={day.dateKey}
                            type="button"
                            onClick={() => setSelectedDayKey(day.dateKey)}
                            className={cn(
                              "relative shrink-0 rounded-control border px-3 py-2 text-left transition-colors duration-150",
                              isSelected
                                ? "border-primary bg-primary text-cream"
                                : dayRows.length === 0
                                  ? "border-dashed border-ink/25 bg-surface-card/70 text-ink hover:bg-surface-card"
                                  : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="type-meta font-bold">
                                Hari {day.dayIndex} · {day.dayMonthLabel}
                              </span>
                              {isToday && (
                                <span
                                  className={cn(
                                    "rounded-full px-1.5 py-0.5 text-[10px] font-bold",
                                    isSelected
                                      ? "bg-cream/20 text-cream"
                                      : "bg-primary/15 text-primary",
                                  )}
                                >
                                  Hari Ini
                                </span>
                              )}
                              {hasIssue && (
                                <span
                                  aria-label="Ada kiriman menunggu atau selisih"
                                  className="size-2 rounded-full bg-warning"
                                />
                              )}
                            </div>
                            <p
                              className={cn(
                                "mt-0.5 text-[11px] tabular-nums",
                                isSelected ? "text-cream/85" : "text-muted",
                              )}
                            >
                              {dayRows.length > 0
                                ? `${dayRows.length} produk · Sisa ${dayRem}`
                                : "Belum ada stok"}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Filter pencarian & kondisi di dalam periode */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="relative min-w-[220px] flex-1 max-w-md">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari produk atau kategori di periode ini…"
                      className="hit-target w-full rounded-control border border-ink/40 bg-surface-card pl-9 pr-3 type-secondary text-ink"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter kondisi sisa stok"
                      value={stockConditionFilter}
                      onChange={(e) =>
                        setStockConditionFilter(
                          e.target.value as
                            | "all"
                            | "remaining"
                            | "low"
                            | "pending",
                        )
                      }
                      className="hit-target rounded-control border border-ink/40 bg-surface-card px-3 type-secondary text-ink"
                    >
                      <option value="all">Semua kondisi</option>
                      <option value="remaining">Masih ada sisa (&gt; 0)</option>
                      <option value="low">Menipis / Habis (≤ 5 pcs)</option>
                      <option value="pending">Ada pending / selisih</option>
                    </select>
                    {(searchQuery || stockConditionFilter !== "all") && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setStockConditionFilter("all");
                        }}
                        className="hit-target inline-flex items-center gap-1 rounded-control border border-ink/25 bg-surface-card px-2.5 type-meta font-bold text-ink hover:bg-surface-subtle"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Konten Hari-per-Hari di Dalam Periode */}
                <div className="space-y-3">
                  {activePeriodDaySlots
                    .filter(
                      (day) =>
                        selectedDayKey === "all" ||
                        day.dateKey === selectedDayKey,
                    )
                    .map((day) => {
                      const rawRows =
                        stocksByPeriodAndDate
                          .get(activePeriodMeta.periodId)
                          ?.get(day.dateKey) ?? [];
                      const filteredRows = rawRows.filter(matchesRowFilters);
                      const hasFilter =
                        Boolean(searchQuery.trim()) ||
                        stockConditionFilter !== "all";
                      if (
                        hasFilter &&
                        selectedDayKey === "all" &&
                        filteredRows.length === 0
                      ) {
                        return null;
                      }
                      return renderPeriodDaySection(
                        activePeriodMeta,
                        day,
                        filteredRows,
                      );
                    })}
                </div>
              </div>
            ) : (
              /* MODE B: SEMUA PERIODE — TERKELOMPOK JELAS PER PERIODE (TIDAK TERCAMPUR!) */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="relative min-w-[220px] flex-1 max-w-md">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setPeriodPage(1);
                      }}
                      placeholder="Cari nama event, lokasi, SPG, atau produk…"
                      className="hit-target w-full rounded-control border border-ink/40 bg-surface-card pl-9 pr-3 type-secondary text-ink"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter status periode"
                      value={lifecycleFilter}
                      onChange={(e) => {
                        setLifecycleFilter(
                          e.target.value as "all" | PeriodLifecycle,
                        );
                        setPeriodPage(1);
                      }}
                      className="hit-target rounded-control border border-ink/40 bg-surface-card px-3 type-secondary text-ink"
                    >
                      <option value="all">Semua status periode</option>
                      <option value="ACTIVE">Sedang Berlangsung</option>
                      <option value="UPCOMING">Mendatang</option>
                      <option value="PAST">Selesai</option>
                    </select>
                    <select
                      aria-label="Filter kondisi sisa stok"
                      value={stockConditionFilter}
                      onChange={(e) => {
                        setStockConditionFilter(
                          e.target.value as
                            | "all"
                            | "remaining"
                            | "low"
                            | "pending",
                        );
                        setPeriodPage(1);
                      }}
                      className="hit-target rounded-control border border-ink/40 bg-surface-card px-3 type-secondary text-ink"
                    >
                      <option value="all">Semua kondisi stok</option>
                      <option value="remaining">Masih ada sisa (&gt; 0)</option>
                      <option value="low">Menipis / Habis (≤ 5 pcs)</option>
                      <option value="pending">Ada pending / selisih</option>
                    </select>
                  </div>
                </div>

                {paginatedPeriodsOverview.length === 0 ? (
                  <div className="rounded-panel border border-ink/15 bg-surface-card p-8 text-center">
                    <p className="type-label text-ink">
                      Tidak ada periode event yang cocok
                    </p>
                    <p className="mt-1 type-secondary text-muted">
                      Coba ubah kata kunci pencarian atau reset filter status
                      periode.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {paginatedPeriodsOverview.map((meta) => {
                      const byDate = stocksByPeriodAndDate.get(meta.periodId);
                      const periodRows = Array.from(
                        byDate?.values() ?? [],
                      ).flat();
                      const filteredPeriodRows =
                        periodRows.filter(matchesRowFilters);
                      const pInitial = periodRows.reduce(
                        (s, r) => s + r.initialStock,
                        0,
                      );
                      const pSold = periodRows.reduce(
                        (s, r) => s + r.soldQty,
                        0,
                      );
                      const pRem = periodRows.reduce(
                        (s, r) => s + r.realTimeStock,
                        0,
                      );
                      const pSellPct =
                        pInitial > 0
                          ? Math.round((pSold / pInitial) * 100)
                          : 0;
                      const filledDaysCount = byDate?.size ?? 0;
                      const periodPending = (
                        deliveriesByPeriod.get(meta.periodId) ?? []
                      ).filter(
                        (d) =>
                          d.status === "IN_TRANSIT" ||
                          d.status === "NEEDS_REVIEW",
                      ).length;

                      const defaultOpen = meta.lifecycle !== "PAST";
                      const isOpen =
                        toggledPeriodCards[meta.periodId] ?? defaultOpen;

                      // Tanggal yang memiliki stok di periode ini (terurut terbaru dulu)
                      const populatedDates = Array.from(byDate?.keys() ?? [])
                        .sort((a, b) => b.localeCompare(a))
                        .filter((dateKey) =>
                          (byDate?.get(dateKey) ?? []).some(matchesRowFilters),
                        );

                      return (
                        <section
                          key={meta.periodId}
                          aria-label={`Stok periode ${meta.label}`}
                          className={cn(
                            "overflow-hidden rounded-panel border bg-surface-card",
                            meta.lifecycle === "ACTIVE"
                              ? "border-primary/35"
                              : "border-ink/15",
                          )}
                        >
                          {/* Header Pembatas Periode yang Jelas */}
                          <div
                            className={cn(
                              "flex flex-col gap-3 px-4 py-3.5 md:flex-row md:items-center md:justify-between",
                              meta.lifecycle === "ACTIVE"
                                ? "bg-surface-warm/70"
                                : "bg-surface-subtle/60",
                            )}
                          >
                            <div className="flex items-start gap-2.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setToggledPeriodCards((prev) => ({
                                    ...prev,
                                    [meta.periodId]: !isOpen,
                                  }))
                                }
                                aria-expanded={isOpen}
                                aria-label={`${isOpen ? "Tutup" : "Buka"} ringkasan stok ${meta.label}`}
                                className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
                              >
                                <ChevronDown
                                  aria-hidden="true"
                                  className={cn(
                                    "size-4 transition-transform duration-150",
                                    isOpen && "rotate-180",
                                  )}
                                />
                              </button>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={cn(
                                      "rounded-full px-2.5 py-0.5 type-meta font-bold",
                                      meta.lifecycle === "ACTIVE"
                                        ? "bg-secondary text-cream"
                                        : meta.lifecycle === "UPCOMING"
                                          ? "bg-warning text-ink"
                                          : "border border-ink/20 bg-surface-card text-muted",
                                    )}
                                  >
                                    {PERIOD_LIFECYCLE_LABEL[meta.lifecycle]}
                                  </span>
                                  {meta.totalEditions > 1 && (
                                    <span className="rounded-full bg-surface-card px-2 py-0.5 text-[11px] font-bold text-primary">
                                      Periode #{meta.editionNumber}
                                    </span>
                                  )}
                                  <h2 className="type-label text-ink">
                                    {meta.eventName}
                                  </h2>
                                  {periodPending > 0 && (
                                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">
                                      {periodPending} menunggu/selisih
                                    </span>
                                  )}
                                </div>

                                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 type-meta text-muted">
                                  <span className="font-bold text-ink/80">
                                    {meta.dateRangeShort} ({meta.days.length}{" "}
                                    hari)
                                  </span>
                                  <span>· {meta.location.split(",")[0]}</span>
                                  <span>
                                    · SPG:{" "}
                                    {meta.spgNames.length > 0
                                      ? meta.spgNames.join(", ")
                                      : "Belum ditugaskan"}
                                  </span>
                                </div>

                                <p className="mt-1 type-meta tabular-nums text-ink/80">
                                  Terisi{" "}
                                  <strong>
                                    {filledDaysCount}/{meta.days.length} hari
                                  </strong>{" "}
                                  · Alokasi{" "}
                                  <strong>
                                    {pInitial.toLocaleString("id-ID")} pcs
                                  </strong>{" "}
                                  · Terjual{" "}
                                  <strong className="text-success">
                                    {pSold.toLocaleString("id-ID")} pcs (
                                    {pSellPct}%)
                                  </strong>{" "}
                                  · Sisa{" "}
                                  <strong className="text-secondary">
                                    {pRem.toLocaleString("id-ID")} pcs
                                  </strong>
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pl-10 md:pl-0">
                              <button
                                type="button"
                                onClick={() => selectPeriodScope(meta.periodId)}
                                className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/30 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface-warm"
                              >
                                <CalendarDays
                                  aria-hidden="true"
                                  className="size-3.5 text-primary"
                                />
                                Kelola per Hari
                              </button>
                              <button
                                type="button"
                                onClick={() => openDispatchModal(meta.periodId)}
                                className="hit-target inline-flex items-center gap-1 rounded-control bg-primary px-3 type-meta font-bold text-cream hover:bg-primary-hover"
                              >
                                <Plus aria-hidden="true" className="size-3.5" />
                                Kirim Stok
                              </button>
                            </div>
                          </div>

                          {/* Isi Periode (Terkelompok per Tanggal di Dalam Periode Ini) */}
                          {isOpen && (
                            <div className="divide-y divide-ink/12 border-t border-ink/12">
                              {populatedDates.length === 0 ? (
                                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 type-secondary text-muted">
                                  <span>
                                    {filteredPeriodRows.length === 0 &&
                                    periodRows.length > 0
                                      ? "Tidak ada produk yang cocok dengan filter pada periode ini."
                                      : "Belum ada stok harian pada periode ini."}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      selectPeriodScope(meta.periodId)
                                    }
                                    className="type-meta font-bold text-primary hover:underline"
                                  >
                                    Buka jadwal harian periode →
                                  </button>
                                </div>
                              ) : (
                                populatedDates.map((dateKey) => {
                                  const daySlot = meta.days.find(
                                    (d) => d.dateKey === dateKey,
                                  );
                                  const rows = (
                                    byDate?.get(dateKey) ?? []
                                  ).filter(matchesRowFilters);
                                  return (
                                    <div key={dateKey}>
                                      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-subtle/35 px-4 py-2">
                                        <div className="flex items-center gap-2">
                                          {daySlot && (
                                            <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-bold text-primary">
                                              Hari {daySlot.dayIndex}
                                            </span>
                                          )}
                                          <span className="type-meta font-bold text-ink">
                                            {daySlot
                                              ? daySlot.fullLabel
                                              : formatDateKeyLong(dateKey)}
                                          </span>
                                          {dateKey === todayKey && (
                                            <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-cream">
                                              Hari Ini
                                            </span>
                                          )}
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openDispatchModal(
                                              meta.periodId,
                                              dateKey,
                                            )
                                          }
                                          className="type-meta font-bold text-primary hover:underline"
                                        >
                                          + Tambah Stok Tanggal Ini
                                        </button>
                                      </div>
                                      {renderDayStockTable(rows)}
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          )}
                        </section>
                      );
                    })}

                    <ClientPaginationBar
                      currentPage={safePeriodPage}
                      totalItems={filteredPeriodsOverview.length}
                      pageSize={PERIODS_PER_PAGE}
                      onPageChange={setPeriodPage}
                      itemLabel="periode event"
                      ariaLabel="Navigasi halaman periode stok event"
                    />
                  </div>
                )}
              </div>
            ),
          },
          {
            id: "monitor",
            label: `Perlu Ditinjau & Menunggu (${monitorRows.length})`,
            content: (
              <SuperadminDataTable
                rows={monitorRows}
                getRowId={(d) => d.id}
                columns={deliveryColumns}
                defaultSortColumnId="date"
                defaultSortDirection="desc"
                caption="Tabel kiriman stok menunggu konfirmasi atau selisih"
                searchPlaceholder="Cari produk, event, atau nama SPG…"
                searchFilter={(d, q) =>
                  d.productName.toLowerCase().includes(q) ||
                  d.eventName.toLowerCase().includes(q) ||
                  d.spgName.toLowerCase().includes(q)
                }
                hasActiveExternalFilters={periodFilter !== "all"}
                onResetExternalFilters={() => selectPeriodScope("all")}
                rowHighlight={(d) =>
                  d.status === "NEEDS_REVIEW" || d.targetDate < todayKey
                    ? "warning"
                    : "default"
                }
                emptyTitle="Tidak ada kiriman yang menunggu"
                emptyDescription="Semua pengiriman stok telah dikonfirmasi. Klik Kirim Stok Harian untuk mengirim tambahan roti."
              />
            ),
          },
          {
            id: "all",
            label: `Semua Riwayat Kiriman (${scopedDeliveries.length})`,
            content: (
              <SuperadminDataTable
                rows={allDeliveryRows}
                getRowId={(d) => d.id}
                columns={deliveryColumns}
                defaultSortColumnId="date"
                defaultSortDirection="desc"
                caption="Tabel seluruh riwayat pengiriman stok event"
                searchPlaceholder="Cari produk, event, atau nama SPG…"
                searchFilter={(d, q) =>
                  d.productName.toLowerCase().includes(q) ||
                  d.eventName.toLowerCase().includes(q) ||
                  d.spgName.toLowerCase().includes(q)
                }
                hasActiveExternalFilters={
                  statusFilter !== "all" || periodFilter !== "all"
                }
                onResetExternalFilters={() => {
                  setStatusFilter("all");
                  selectPeriodScope("all");
                }}
                rowHighlight={(d) =>
                  d.status === "NEEDS_REVIEW"
                    ? "warning"
                    : d.status === "CANCELLED"
                      ? "danger"
                      : "default"
                }
                filterControls={
                  <select
                    aria-label="Filter status kiriman"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
                  >
                    <option value="all">Semua status</option>
                    <option value="NEEDS_REVIEW">
                      Perlu Ditinjau (Selisih)
                    </option>
                    <option value="IN_TRANSIT">Menunggu SPG</option>
                    <option value="RECEIVED">Diterima SPG</option>
                    <option value="CANCELLED">Dibatalkan</option>
                  </select>
                }
              />
            ),
          },
        ]}
      />

      {/* Modal Kirim Stok Multi-Produk — Pemilih Hari Berbasis Chip Periode (Tanpa Berburu Tanggal di Kalender) */}
      <FormModalDialog
        open={dispatchOpen}
        title="Kirim Stok Harian ke Event"
        subtitle="Pilih periode & hari pelaksanaan langsung dari jadwal periode. Stok booth bertambah setelah SPG (atau Owner) mengonfirmasi."
        maxWidthClass="w-[min(48rem,calc(100vw-2rem))]"
        onClose={() => setDispatchOpen(false)}
      >
        <form onSubmit={handleDispatchSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Event tujuan <span className="text-danger">*</span>
              </label>
              <select
                value={dispatchForm.eventId}
                onChange={(e) => {
                  const nextEvtPeriods = allPeriods.filter(
                    (p) => p.eventId === e.target.value,
                  );
                  const preferred = nextEvtPeriods[0];
                  let nextDate = todayKey;
                  if (preferred) {
                    if (nextDate < preferred.startKey) {
                      nextDate = preferred.startKey;
                    } else if (nextDate > preferred.endKey) {
                      nextDate = preferred.endKey;
                    }
                  }
                  setDispatchForm((f) => ({
                    ...f,
                    eventId: e.target.value,
                    periodId: preferred?.periodId ?? "",
                    targetDate: nextDate,
                  }));
                  setDispatchErrors((err) => ({
                    ...err,
                    eventId: "",
                    targetDate: "",
                  }));
                }}
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {events.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.name}
                  </option>
                ))}
              </select>
              {dispatchErrors.eventId && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {dispatchErrors.eventId}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Periode event <span className="text-danger">*</span>
              </label>
              <select
                value={dispatchForm.periodId}
                onChange={(e) => {
                  const nextMeta = periodById.get(e.target.value);
                  let nextDate = todayKey;
                  if (nextMeta) {
                    if (nextDate < nextMeta.startKey) {
                      nextDate = nextMeta.startKey;
                    } else if (nextDate > nextMeta.endKey) {
                      nextDate = nextMeta.endKey;
                    }
                  }
                  setDispatchForm((f) => ({
                    ...f,
                    periodId: e.target.value,
                    targetDate: nextDate,
                  }));
                  setDispatchErrors((err) => ({ ...err, targetDate: "" }));
                }}
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {allPeriods
                  .filter(
                    (p) => p.eventId === (selectedDispatchEvent?.id ?? ""),
                  )
                  .map((p) => (
                    <option key={p.periodId} value={p.periodId}>
                      [{PERIOD_LIFECYCLE_LABEL[p.lifecycle]}]{" "}
                      {p.totalEditions > 1 ? `#${p.editionNumber} · ` : ""}
                      {p.dateRangeShort} · {p.location.split(",")[0]}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* Pemilih Tanggal Target Berbasis Chip Hari Periode */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block type-secondary font-bold text-ink">
                Pilih Hari / Tanggal Target{" "}
                <span className="text-danger">*</span>
              </label>
              {selectedDispatchPeriodMeta && (
                <span className="type-meta text-muted">
                  SPG:{" "}
                  <strong className="text-ink">
                    {selectedDispatchPeriodMeta.spgNames.join(", ") ||
                      "Belum ditugaskan"}
                  </strong>
                </span>
              )}
            </div>

            {selectedDispatchPeriodMeta &&
            selectedDispatchPeriodMeta.days.length <= 14 ? (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {selectedDispatchPeriodMeta.days.map((day) => {
                  const existingCount =
                    stocksByPeriodAndDate
                      .get(selectedDispatchPeriodMeta.periodId)
                      ?.get(day.dateKey)?.length ?? 0;
                  const isPicked = dispatchForm.targetDate === day.dateKey;
                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      onClick={() => {
                        setDispatchForm((f) => ({
                          ...f,
                          targetDate: day.dateKey,
                        }));
                        setDispatchErrors((err) => ({
                          ...err,
                          targetDate: "",
                        }));
                      }}
                      className={cn(
                        "rounded-control border px-3 py-1.5 text-left transition-colors duration-150",
                        isPicked
                          ? "border-primary bg-primary text-cream"
                          : "border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle",
                      )}
                    >
                      <p className="type-meta font-bold">
                        Hari {day.dayIndex} · {day.dayMonthLabel} (
                        {day.weekdayLabel})
                      </p>
                      <p
                        className={cn(
                          "text-[11px]",
                          isPicked ? "text-cream/85" : "text-muted",
                        )}
                      >
                        {existingCount > 0
                          ? `${existingCount} produk ada`
                          : "Belum diisi"}
                        {day.dateKey === todayKey ? " · Hari Ini" : ""}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : selectedDispatchPeriodMeta &&
              selectedDispatchPeriodMeta.days.length > 0 ? (
              <select
                value={dispatchForm.targetDate}
                onChange={(e) => {
                  setDispatchForm((f) => ({ ...f, targetDate: e.target.value }));
                  setDispatchErrors((err) => ({ ...err, targetDate: "" }));
                }}
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {selectedDispatchPeriodMeta.days.map((day) => {
                  const existingCount =
                    stocksByPeriodAndDate
                      .get(selectedDispatchPeriodMeta.periodId)
                      ?.get(day.dateKey)?.length ?? 0;
                  return (
                    <option key={day.dateKey} value={day.dateKey}>
                      Hari {day.dayIndex} — {day.fullLabel} (
                      {existingCount > 0
                        ? `${existingCount} produk`
                        : "Belum diisi"}
                      )
                    </option>
                  );
                })}
              </select>
            ) : (
              <input
                type="date"
                value={dispatchForm.targetDate}
                onChange={(e) =>
                  setDispatchForm((f) => ({ ...f, targetDate: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            )}

            {dispatchErrors.targetDate && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {dispatchErrors.targetDate}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Catatan pengiriman (opsional)
            </label>
            <input
              type="text"
              value={dispatchForm.dispatchNote}
              onChange={(e) =>
                setDispatchForm((f) => ({
                  ...f,
                  dispatchNote: e.target.value,
                }))
              }
              placeholder="Contoh: Batch pagi jam 08.00 WIB via kurir internal"
              className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
            />
          </div>

          {/* Daftar Multi-Produk */}
          <div className="space-y-2.5 rounded-panel border border-ink/15 bg-surface-subtle p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="type-secondary font-bold text-ink">
                  Daftar Produk Dikirim <span className="text-danger">*</span>
                </p>
                <p className="type-meta text-muted">
                  Satu surat jalan dapat memuat beberapa jenis roti sekaligus.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {dispatchCopySource && (
                  <button
                    type="button"
                    onClick={() =>
                      applyCopyFromSource(dispatchCopySource.rows)
                    }
                    className="hit-target inline-flex items-center gap-1 rounded-control border border-secondary/40 bg-surface-card px-3 type-meta font-bold text-secondary hover:bg-secondary hover:text-cream"
                  >
                    <Copy aria-hidden="true" className="size-3.5" />
                    Salin dari {dispatchCopySource.dateKey.slice(5)} (
                    {dispatchCopySource.rows.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={addDispatchItemRow}
                  disabled={dispatchForm.items.length >= products.length}
                  className="hit-target inline-flex items-center gap-1 rounded-control border border-primary bg-surface-card px-3 type-meta font-bold text-primary hover:bg-primary hover:text-cream disabled:opacity-45"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  Tambah Produk
                </button>
              </div>
            </div>

            {dispatchErrors.items && (
              <p role="alert" className="type-meta text-danger">
                {dispatchErrors.items}
              </p>
            )}

            <div className="space-y-2">
              {dispatchForm.items.map((row, index) => (
                <div
                  key={row.rowId}
                  className="rounded-control border border-ink/12 bg-surface-card p-2.5"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_130px_auto] sm:items-center">
                    <div>
                      <label className="sr-only">
                        Produk baris {index + 1}
                      </label>
                      <select
                        value={row.productId}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setDispatchForm((f) => ({
                            ...f,
                            items: f.items.map((it) =>
                              it.rowId === row.rowId
                                ? { ...it, productId: nextVal }
                                : it,
                            ),
                          }));
                          setDispatchErrors((err) => ({
                            ...err,
                            [`item-${row.rowId}`]: "",
                          }));
                        }}
                        className="hit-target w-full rounded-control border border-ink/40 bg-surface-card px-3 type-secondary text-ink"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.categoryLabel})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`Jumlah pcs produk baris ${index + 1}`}
                        value={row.qty}
                        onChange={(e) => {
                          const formatted = formatThousandsId(e.target.value);
                          setDispatchForm((f) => ({
                            ...f,
                            items: f.items.map((it) =>
                              it.rowId === row.rowId
                                ? { ...it, qty: formatted }
                                : it,
                            ),
                          }));
                          setDispatchErrors((err) => ({
                            ...err,
                            [`item-${row.rowId}`]: "",
                          }));
                        }}
                        placeholder="0"
                        className="hit-target w-full rounded-control border border-ink/40 bg-surface-card px-3 text-right type-secondary font-bold tabular-nums text-ink"
                      />
                      <span className="shrink-0 type-meta text-muted">pcs</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeDispatchItemRow(row.rowId)}
                      disabled={dispatchForm.items.length <= 1}
                      aria-label={`Hapus baris produk ${index + 1}`}
                      className="hit-target grid place-items-center rounded-control border border-danger/35 bg-surface-card text-danger hover:bg-danger hover:text-cream disabled:opacity-35"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                  {dispatchErrors[`item-${row.rowId}`] && (
                    <p role="alert" className="mt-1 type-meta text-danger">
                      {dispatchErrors[`item-${row.rowId}`]}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-ink/10 pt-2.5 type-secondary">
              <span className="text-muted">Ringkasan pengiriman:</span>
              <span className="font-bold tabular-nums text-primary">
                {dispatchForm.items.length} varian ·{" "}
                {dispatchTotalPcs.toLocaleString("id-ID")} pcs
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setDispatchOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              Kirim Stok
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Revisi Selisih */}
      <FormModalDialog
        open={Boolean(revisingDelivery)}
        title="Revisi Selisih Kiriman"
        subtitle={
          revisingDelivery
            ? `${revisingDelivery.productName} · ${revisingDelivery.eventName}`
            : undefined
        }
        onClose={() => setRevisingDelivery(null)}
      >
        {revisingDelivery && (
          <form onSubmit={handleReviseSubmit} noValidate className="space-y-4">
            <div className="rounded-control border border-warning bg-surface-warm p-3.5 type-secondary text-ink">
              <p>
                <strong>Tercatat dikirim:</strong>{" "}
                {revisingDelivery.dispatchedQty} pcs ·{" "}
                <strong>
                  Dilaporkan fisik oleh {revisingDelivery.spgName}:
                </strong>{" "}
                {revisingDelivery.reportedQty ?? "–"} pcs
              </p>
              {revisingDelivery.reviewNote && (
                <p className="mt-1 type-meta text-ink">
                  Catatan SPG: &ldquo;{revisingDelivery.reviewNote}&rdquo;
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Jumlah revisi yang disepakati (pcs){" "}
                <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={reviseQty}
                onChange={(e) => {
                  setReviseQty(formatThousandsId(e.target.value));
                  setReviseError(null);
                }}
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  reviseError ? "border-danger" : "border-ink/50",
                )}
              />
              {reviseError && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {reviseError}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Catatan revisi (opsional)
              </label>
              <input
                type="text"
                value={reviseNote}
                onChange={(e) => setReviseNote(e.target.value)}
                placeholder="Contoh: Disesuaikan dengan hitungan fisik 18 pcs."
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>

            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
              <button
                type="button"
                onClick={() => setRevisingDelivery(null)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        )}
      </FormModalDialog>

      {/* Modal Pindah Tanggal Target Kiriman (Reschedule) */}
      <FormModalDialog
        open={Boolean(reschedulingDelivery)}
        title="Pindah Tanggal Target Kiriman"
        subtitle={
          reschedulingDelivery
            ? `${reschedulingDelivery.productName} (${reschedulingDelivery.dispatchedQty} pcs) · ${reschedulingDelivery.eventName}`
            : undefined
        }
        onClose={() => setReschedulingDelivery(null)}
      >
        {reschedulingDelivery && (
          <form
            onSubmit={handleRescheduleSubmit}
            noValidate
            className="space-y-4"
          >
            <div className="rounded-control bg-surface-subtle p-3 type-secondary text-ink">
              Tanggal target saat ini:{" "}
              <strong className="tabular-nums">
                {reschedulingDelivery.targetDate}
              </strong>
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Tanggal target baru <span className="text-danger">*</span>
              </label>
              {(() => {
                const meta = periodById.get(reschedulingDelivery.periodId);
                if (meta && meta.days.length > 0) {
                  return (
                    <select
                      value={rescheduleDate}
                      onChange={(e) => {
                        setRescheduleDate(e.target.value);
                        setRescheduleError(null);
                      }}
                      className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                    >
                      {meta.days.map((day) => (
                        <option
                          key={day.dateKey}
                          value={day.dateKey}
                          disabled={
                            day.dateKey === reschedulingDelivery.targetDate
                          }
                        >
                          Hari {day.dayIndex} — {day.fullLabel}
                          {day.dateKey === reschedulingDelivery.targetDate
                            ? " (Saat ini)"
                            : ""}
                        </option>
                      ))}
                    </select>
                  );
                }
                return (
                  <input
                    type="date"
                    value={rescheduleDate}
                    onChange={(e) => {
                      setRescheduleDate(e.target.value);
                      setRescheduleError(null);
                    }}
                    className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                  />
                );
              })()}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Alasan pindah tanggal <span className="text-danger">*</span>
              </label>
              <textarea
                rows={2}
                value={rescheduleReason}
                onChange={(e) => {
                  setRescheduleReason(e.target.value);
                  setRescheduleError(null);
                }}
                placeholder="Contoh: Kurir baru berangkat besok pagi karena hujan deras…"
                className="mt-1 w-full rounded-control border border-ink/50 bg-surface-card p-3 type-body text-ink"
              />
            </div>

            {rescheduleError && (
              <p role="alert" className="type-meta text-danger">
                {rescheduleError}
              </p>
            )}

            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
              <button
                type="button"
                onClick={() => setReschedulingDelivery(null)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                Pindah Tanggal
              </button>
            </div>
          </form>
        )}
      </FormModalDialog>

      {/* Modal Koreksi Stok Harian */}
      <FormModalDialog
        open={Boolean(correctingStock)}
        title="Koreksi Stok Harian Event"
        subtitle={
          correctingStock
            ? `${correctingStock.productName} · ${correctingStock.eventName} (${correctingStock.stockDate})`
            : undefined
        }
        onClose={() => setCorrectingStock(null)}
      >
        {correctingStock && (
          <form
            onSubmit={handleCorrectStockSubmit}
            noValidate
            className="space-y-4"
          >
            <div className="grid grid-cols-3 gap-2 rounded-control bg-surface-subtle p-3 text-center tabular-nums">
              <div>
                <p className="type-meta text-muted">Stok Awal</p>
                <p className="type-secondary font-bold text-ink">
                  {correctingStock.initialStock} pcs
                </p>
              </div>
              <div>
                <p className="type-meta text-muted">Terjual</p>
                <p className="type-secondary font-bold text-success">
                  {correctingStock.soldQty} pcs
                </p>
              </div>
              <div>
                <p className="type-meta text-muted">Sisa Saat Ini</p>
                <p className="type-secondary font-bold text-secondary">
                  {correctingStock.realTimeStock} pcs
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Stok awal harian (pcs)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={correctInitial}
                  onChange={(e) => {
                    setCorrectInitial(formatThousandsId(e.target.value));
                    setCorrectErrors((err) => ({ ...err, initial: "" }));
                  }}
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                    correctErrors.initial ? "border-danger" : "border-ink/50",
                  )}
                />
                {correctErrors.initial && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {correctErrors.initial}
                  </p>
                )}
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Sisa stok fisik di booth (pcs)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={correctRemaining}
                  onChange={(e) => {
                    setCorrectRemaining(formatThousandsId(e.target.value));
                    setCorrectErrors((err) => ({ ...err, remaining: "" }));
                  }}
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                    correctErrors.remaining ? "border-danger" : "border-ink/50",
                  )}
                />
                {correctErrors.remaining && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {correctErrors.remaining}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Alasan koreksi stok <span className="text-danger">*</span>
              </label>
              <textarea
                rows={2}
                value={correctReason}
                onChange={(e) => {
                  setCorrectReason(e.target.value);
                  setCorrectErrors((err) => ({ ...err, reason: "" }));
                }}
                placeholder="Contoh: Hasil opname akhir hari, 2 pcs roti rusak saat display…"
                className={cn(
                  "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                  correctErrors.reason ? "border-danger" : "border-ink/50",
                )}
              />
              {correctErrors.reason && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {correctErrors.reason}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
              <button
                type="button"
                onClick={() => setCorrectingStock(null)}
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

      {/* Modal Riwayat Mutasi Stok Harian */}
      <FormModalDialog
        open={Boolean(historyTarget)}
        title="Riwayat Mutasi Stok Harian"
        subtitle={
          historyTarget
            ? `${historyTarget.productName} · ${historyTarget.eventName} (${historyTarget.stockDate})`
            : undefined
        }
        maxWidthClass="w-[min(44rem,calc(100vw-2rem))]"
        onClose={() => setHistoryTarget(null)}
      >
        <div className="space-y-3">
          {historyLoading ? (
            <div className="space-y-2">
              <div className="h-14 animate-pulse rounded-control bg-surface-subtle" />
              <div className="h-14 animate-pulse rounded-control bg-surface-subtle" />
            </div>
          ) : historyItems.length === 0 ? (
            <p className="rounded-control bg-surface-subtle p-4 text-center type-secondary text-muted">
              Belum ada catatan riwayat mutasi untuk stok harian ini.
            </p>
          ) : (
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {historyItems.map((h) => (
                <div
                  key={h.id}
                  className="rounded-control border border-ink/12 bg-surface-subtle p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-surface-card px-2.5 py-0.5 type-meta font-bold text-primary">
                      {HISTORY_ACTION_LABELS[h.action] ?? h.action}
                    </span>
                    <span className="type-meta tabular-nums text-muted">
                      {formatWibDateTimeShort(h.occurredAt)}
                      {h.actorUsername ? ` · ${h.actorUsername}` : ""}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 type-meta tabular-nums text-ink">
                    <span>
                      Total stok dikirim: <strong>{h.initialBefore}</strong> →{" "}
                      <strong>{h.initialAfter} pcs</strong>
                    </span>
                    <span>
                      Stok sisa di booth: <strong>{h.availableBefore}</strong> →{" "}
                      <strong>{h.availableAfter} pcs</strong>
                      {h.action === "DELIVERY_DISPATCH" && (
                        <span className="ml-1 text-muted">
                          (menunggu konfirmasi)
                        </span>
                      )}
                    </span>
                  </div>
                  {h.reason && (
                    <p className="mt-1 type-meta text-muted">
                      Catatan: {h.reason}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end border-t border-ink/12 pt-3">
            <button
              type="button"
              onClick={() => setHistoryTarget(null)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Tutup
            </button>
          </div>
        </div>
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
