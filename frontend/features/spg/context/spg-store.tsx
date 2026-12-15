"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useAuthSession } from "@/features/auth/components/internal-auth-guard";
import { ApiError, isApiErrorCode } from "@/lib/api-client";
import { env } from "@/lib/env";
import {
  fetchSpgActiveAssignment,
  fetchSpgAssignments,
  fetchSpgDailyStocks,
  fetchSpgDeliveries,
  fetchSpgMySalesHistory,
  fetchSpgStockHistory,
  postConfirmDeliveryItem,
  postReportDeliveryDiscrepancy,
  postSpgPosSale,
} from "../api";
import {
  buildSpgMockData,
  type SpgInitialMockData,
} from "../data/mock";
import type {
  CreatePosSaleInput,
  ReportDiscrepancyInput,
  SpgDailyStock,
  SpgDelivery,
  SpgEventAssignment,
  SpgProfile,
  SpgSale,
  SpgStockHistoryEntry,
} from "../types";

interface ActionResult {
  ok: boolean;
  message: string;
}

interface SpgStoreValue {
  todayKey: string;
  profile: SpgProfile;
  assignments: SpgEventAssignment[];
  activeAssignment: SpgEventAssignment | null;
  dailyStocks: SpgDailyStock[];
  stockHistory: SpgStockHistoryEntry[];
  deliveries: SpgDelivery[];
  pendingDeliveriesCount: number;
  sales: SpgSale[];
  isLoading: boolean;
  loadError: string | null;
  refreshData: () => Promise<void>;
  recordPosSale: (input: CreatePosSaleInput) => Promise<ActionResult>;
  confirmDeliveryReceived: (deliveryId: string) => Promise<ActionResult>;
  reportDeliveryDiscrepancy: (
    input: ReportDiscrepancyInput,
  ) => Promise<ActionResult>;
}

const SpgStoreContext = createContext<SpgStoreValue | null>(null);

export function SpgStoreProvider({
  initialData,
  children,
}: {
  initialData?: SpgInitialMockData;
  children: ReactNode;
}) {
  const authUser = useAuthSession();
  const isApiMode = env.dataSource === "api";

  const [seed] = useState<SpgInitialMockData>(
    () => initialData ?? buildSpgMockData(),
  );

  const profile = useMemo<SpgProfile>(
    () =>
      authUser
        ? {
            id: authUser.id,
            fullName: authUser.fullName,
            username: authUser.username,
            email: authUser.email,
            phoneNumber:
              authUser.phoneNumber ?? (isApiMode ? "" : seed.profile.phoneNumber),
            address:
              authUser.address ?? (isApiMode ? "" : seed.profile.address),
            role: "SPG",
          }
        : seed.profile,
    [authUser, isApiMode, seed.profile],
  );

  const [assignments, setAssignments] = useState<SpgEventAssignment[]>(() =>
    isApiMode ? [] : seed.assignments,
  );
  const [explicitActiveAssignment, setExplicitActiveAssignment] =
    useState<SpgEventAssignment | null>(() =>
      isApiMode
        ? null
        : (seed.assignments.find((item) => item.isActiveNow) ?? null),
    );
  const [dailyStocks, setDailyStocks] = useState<SpgDailyStock[]>(() =>
    isApiMode ? [] : seed.dailyStocks,
  );
  const [stockHistory, setStockHistory] = useState<SpgStockHistoryEntry[]>(() =>
    isApiMode ? [] : seed.stockHistory,
  );
  const [deliveries, setDeliveries] = useState<SpgDelivery[]>(() =>
    isApiMode ? [] : seed.deliveries,
  );
  const [sales, setSales] = useState<SpgSale[]>(() =>
    isApiMode ? [] : seed.sales,
  );
  const [isLoading, setIsLoading] = useState<boolean>(isApiMode);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadFromApi = useCallback(async () => {
    if (!isApiMode) return;
    try {
      const [activeAsg, allAsgs, fetchedDeliveries] = await Promise.all([
        fetchSpgActiveAssignment(),
        fetchSpgAssignments(),
        fetchSpgDeliveries(),
      ]);

      const mergedAssignments =
        activeAsg && !allAsgs.some((a) => a.id === activeAsg.id)
          ? [activeAsg, ...allAsgs]
          : allAsgs;

      const fetchedStocks = activeAsg
        ? await fetchSpgDailyStocks(seed.todayKey, fetchedDeliveries)
        : [];

      const [fetchedSales, fetchedHistory] = activeAsg
        ? await Promise.all([
            fetchSpgMySalesHistory(fetchedStocks),
            fetchSpgStockHistory(fetchedStocks),
          ])
        : [[], []];

      setLoadError(null);
      setExplicitActiveAssignment(activeAsg);
      setAssignments(mergedAssignments);
      setDeliveries(fetchedDeliveries);
      setDailyStocks(fetchedStocks);
      setSales(fetchedSales);
      setStockHistory(fetchedHistory);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Gagal memuat data operasional SPG dari server.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [isApiMode, seed.todayKey]);

  useEffect(() => {
    if (!isApiMode) return;
    let active = true;

    async function bootstrap() {
      try {
        const [activeAsg, allAsgs, fetchedDeliveries] = await Promise.all([
          fetchSpgActiveAssignment(),
          fetchSpgAssignments(),
          fetchSpgDeliveries(),
        ]);
        if (!active) return;

        const mergedAssignments =
          activeAsg && !allAsgs.some((a) => a.id === activeAsg.id)
            ? [activeAsg, ...allAsgs]
            : allAsgs;

        const fetchedStocks = activeAsg
          ? await fetchSpgDailyStocks(seed.todayKey, fetchedDeliveries)
          : [];
        if (!active) return;

        const [fetchedSales, fetchedHistory] = activeAsg
          ? await Promise.all([
              fetchSpgMySalesHistory(fetchedStocks),
              fetchSpgStockHistory(fetchedStocks),
            ])
          : [[], []];
        if (!active) return;

        setLoadError(null);
        setExplicitActiveAssignment(activeAsg);
        setAssignments(mergedAssignments);
        setDeliveries(fetchedDeliveries);
        setDailyStocks(fetchedStocks);
        setSales(fetchedSales);
        setStockHistory(fetchedHistory);
      } catch (error) {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Gagal memuat data operasional SPG dari server.",
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, [isApiMode, seed.todayKey]);

  const refreshData = useCallback(async () => {
    if (!isApiMode) return;
    setIsLoading(true);
    setLoadError(null);
    await loadFromApi();
  }, [isApiMode, loadFromApi]);

  const activeAssignment = useMemo(
    () =>
      explicitActiveAssignment ??
      assignments.find((item) => item.isActiveNow) ??
      null,
    [explicitActiveAssignment, assignments],
  );

  const pendingDeliveriesCount = useMemo(
    () =>
      deliveries.filter((delivery) =>
        delivery.items.some((item) => item.status === "IN_TRANSIT"),
      ).length,
    [deliveries],
  );

  async function recordPosSale(
    input: CreatePosSaleInput,
  ): Promise<ActionResult> {
    if (!activeAssignment) {
      return {
        ok: false,
        message: "Tidak ada event aktif yang ditugaskan hari ini.",
      };
    }

    if (input.items.length === 0) {
      return { ok: false, message: "Pilih minimal 1 produk terlebih dahulu." };
    }

    if (isApiMode) {
      try {
        await postSpgPosSale(input);
        await loadFromApi();
        return { ok: true, message: "Transaksi berhasil dicatat." };
      } catch (error) {
        if (isApiErrorCode(error, "INSUFFICIENT_STOCK")) {
          await loadFromApi();
          return {
            ok: false,
            message:
              error instanceof ApiError
                ? `${error.message} Stok booth telah diperbarui dari server.`
                : "Stok booth tidak mencukupi. Data stok telah diperbarui.",
          };
        }
        if (isApiErrorCode(error, "IDEMPOTENCY_CONFLICT")) {
          await loadFromApi();
          return {
            ok: false,
            message:
              "Transaksi dengan kunci yang sama sedang diproses atau berbeda. Periksa riwayat transaksi terlebih dahulu.",
          };
        }
        return {
          ok: false,
          message:
            error instanceof ApiError
              ? error.message
              : "Gagal mencatat transaksi POS. Coba beberapa saat lagi.",
        };
      }
    }

    // --- Mode Mock ---
    if (sales.some((existing) => existing.requestKey === input.requestKey)) {
      return { ok: true, message: "Transaksi sudah tercatat." };
    }

    for (const reqItem of input.items) {
      const stock = dailyStocks.find(
        (row) => row.productId === reqItem.productId,
      );
      if (!stock) {
        return { ok: false, message: "Produk tidak ditemukan pada stok booth." };
      }
      if (reqItem.quantity <= 0 || reqItem.quantity > stock.realTimeStock) {
        return {
          ok: false,
          message: `Stok ${stock.productName} tersisa ${stock.realTimeStock} pcs.`,
        };
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 250));

    const nowIso = new Date().toISOString();
    const saleId = `sale-${Date.now()}`;
    const saleItems = input.items.map((reqItem, index) => {
      const stock = dailyStocks.find(
        (row) => row.productId === reqItem.productId,
      )!;
      return {
        id: `${saleId}-i${index + 1}`,
        productId: stock.productId,
        productName: stock.productName,
        imageUrl: stock.imageUrl,
        quantity: reqItem.quantity,
        unitPrice: stock.unitPrice,
        subtotal: stock.unitPrice * reqItem.quantity,
      };
    });

    const totalAmount = saleItems.reduce((sum, item) => sum + item.subtotal, 0);
    const totalQuantity = saleItems.reduce((sum, item) => sum + item.quantity, 0);

    const newSale: SpgSale = {
      id: saleId,
      periodId: activeAssignment.periodId,
      transactionDate: seed.todayKey,
      transactionAt: nowIso,
      paymentMethod: input.paymentMethod,
      customerName: input.customerName?.trim() || null,
      customerWhatsapp: input.customerWhatsapp?.trim() || null,
      totalAmount,
      totalQuantity,
      items: saleItems,
      requestKey: input.requestKey,
    };

    const newHistoryEntries: SpgStockHistoryEntry[] = [];
    const nextStocks = dailyStocks.map((stock) => {
      const matched = input.items.find((i) => i.productId === stock.productId);
      if (!matched) return stock;
      const availableBefore = stock.realTimeStock;
      const availableAfter = Math.max(0, availableBefore - matched.quantity);
      newHistoryEntries.push({
        id: `hist-${saleId}-${stock.productId}`,
        dailyStockId: stock.id,
        productId: stock.productId,
        productName: stock.productName,
        action: "SALE",
        delta: -matched.quantity,
        availableBefore,
        availableAfter,
        occurredAt: nowIso,
        note: `Penjualan POS (${input.paymentMethod})`,
      });
      return { ...stock, realTimeStock: availableAfter };
    });

    setDailyStocks(nextStocks);
    setStockHistory((prev) => [...newHistoryEntries, ...prev]);
    setSales((prev) => [newSale, ...prev]);

    return { ok: true, message: "Transaksi berhasil dicatat." };
  }

  async function confirmDeliveryReceived(
    deliveryId: string,
  ): Promise<ActionResult> {
    const target = deliveries.find((d) => d.id === deliveryId);
    if (!target) {
      return { ok: false, message: "Data pengiriman tidak ditemukan." };
    }

    const pendingItems = target.items.filter(
      (item) => item.status === "IN_TRANSIT",
    );
    if (pendingItems.length === 0) {
      return { ok: false, message: "Pengiriman ini sudah dikonfirmasi." };
    }

    if (isApiMode) {
      try {
        for (const item of pendingItems) {
          await postConfirmDeliveryItem(item.id, item.version ?? 1);
        }
        await loadFromApi();
        return {
          ok: true,
          message: "Konfirmasi berhasil. Stok booth sudah diperbarui.",
        };
      } catch (error) {
        await loadFromApi();
        if (error instanceof ApiError && error.status === 403) {
          return {
            ok: false,
            message:
              "SPG hanya dapat mengonfirmasi kiriman stok untuk tanggal hari ini (WIB). Hubungi Owner untuk kiriman historis.",
          };
        }
        if (isApiErrorCode(error, "STALE_VERSION")) {
          return {
            ok: false,
            message:
              "Data kiriman baru saja diperbarui oleh Owner. Daftar telah disegarkan, silakan periksa kembali.",
          };
        }
        return {
          ok: false,
          message:
            error instanceof ApiError
              ? error.message
              : "Gagal mengonfirmasi penerimaan stok.",
        };
      }
    }

    // --- Mode Mock ---
    await new Promise((resolve) => setTimeout(resolve, 250));
    const nowIso = new Date().toISOString();

    const addedHistory: SpgStockHistoryEntry[] = [];
    const nextStocks = dailyStocks.map((stock) => {
      const item = pendingItems.find((p) => p.dailyStockId === stock.id);
      if (!item) return stock;
      const availableBefore = stock.realTimeStock;
      const availableAfter = availableBefore + item.quantity;
      addedHistory.push({
        id: `hist-rec-${item.id}`,
        dailyStockId: stock.id,
        productId: stock.productId,
        productName: stock.productName,
        action: "REPLENISHMENT_RECEIVED",
        delta: item.quantity,
        availableBefore,
        availableAfter,
        occurredAt: nowIso,
        note: "Tambahan stok dari Owner dikonfirmasi sampai",
      });
      return {
        ...stock,
        restockedReceived: stock.restockedReceived + item.quantity,
        inTransitQuantity: Math.max(0, stock.inTransitQuantity - item.quantity),
        realTimeStock: availableAfter,
      };
    });

    setDailyStocks(nextStocks);
    setStockHistory((prev) => [...addedHistory, ...prev]);
    setDeliveries((prev) =>
      prev.map((delivery) =>
        delivery.id !== deliveryId
          ? delivery
          : {
              ...delivery,
              items: delivery.items.map((item) =>
                item.status === "IN_TRANSIT"
                  ? {
                      ...item,
                      status: "RECEIVED",
                      reportedQuantity: item.quantity,
                    }
                  : item,
              ),
            },
      ),
    );

    return {
      ok: true,
      message: "Konfirmasi berhasil. Stok booth sudah diperbarui.",
    };
  }

  async function reportDeliveryDiscrepancy(
    input: ReportDiscrepancyInput,
  ): Promise<ActionResult> {
    const trimmedNote = input.reviewNote.trim();
    if (!trimmedNote) {
      return {
        ok: false,
        message: "Tuliskan catatan ketidaksesuaian agar Owner dapat meninjau.",
      };
    }

    const target = deliveries.find((d) => d.id === input.deliveryId);
    const affectedPending =
      target?.items.filter((item) => item.status === "IN_TRANSIT") ?? [];

    if (affectedPending.length === 0) {
      return {
        ok: false,
        message: "Tidak ada item menunggu konfirmasi pada kiriman ini.",
      };
    }

    if (isApiMode) {
      try {
        for (const item of affectedPending) {
          const reported = input.itemReports.find((r) => r.itemId === item.id);
          const reportedQty = reported?.reportedQuantity ?? item.quantity;
          await postReportDeliveryDiscrepancy(
            item.id,
            item.version ?? 1,
            reportedQty,
            trimmedNote,
          );
        }
        await loadFromApi();
        return {
          ok: true,
          message:
            "Laporan selisih terkirim ke Owner. Stok akan diperbarui setelah ditinjau.",
        };
      } catch (error) {
        await loadFromApi();
        if (error instanceof ApiError && error.status === 403) {
          return {
            ok: false,
            message:
              "Pelaporan selisih oleh SPG hanya diizinkan untuk kiriman tanggal hari ini (WIB). Hubungi Owner untuk kiriman historis.",
          };
        }
        if (isApiErrorCode(error, "STALE_VERSION")) {
          return {
            ok: false,
            message:
              "Data kiriman baru saja diubah. Daftar telah disegarkan, silakan periksa kembali.",
          };
        }
        return {
          ok: false,
          message:
            error instanceof ApiError
              ? error.message
              : "Gagal mengirim laporan selisih ke server.",
        };
      }
    }

    // --- Mode Mock ---
    await new Promise((resolve) => setTimeout(resolve, 250));

    // Sesuai DB v1.2 §21: NEEDS_REVIEW tidak menambah real_time_stock sebelum Owner merevisi
    setDailyStocks((prev) =>
      prev.map((stock) => {
        const item = affectedPending.find((p) => p.dailyStockId === stock.id);
        if (!item) return stock;
        return {
          ...stock,
          inTransitQuantity: Math.max(
            0,
            stock.inTransitQuantity - item.quantity,
          ),
        };
      }),
    );

    setDeliveries((prev) =>
      prev.map((delivery) =>
        delivery.id !== input.deliveryId
          ? delivery
          : {
              ...delivery,
              items: delivery.items.map((item) => {
                if (item.status !== "IN_TRANSIT") return item;
                const reported = input.itemReports.find(
                  (r) => r.itemId === item.id,
                );
                return {
                  ...item,
                  status: "NEEDS_REVIEW",
                  reportedQuantity: reported?.reportedQuantity ?? item.quantity,
                  reviewNote: trimmedNote,
                };
              }),
            },
      ),
    );

    return {
      ok: true,
      message:
        "Laporan selisih terkirim ke Owner. Stok akan diperbarui setelah ditinjau.",
    };
  }

  const value: SpgStoreValue = {
    todayKey: seed.todayKey,
    profile,
    assignments,
    activeAssignment,
    dailyStocks,
    stockHistory,
    deliveries,
    pendingDeliveriesCount,
    sales,
    isLoading,
    loadError,
    refreshData,
    recordPosSale,
    confirmDeliveryReceived,
    reportDeliveryDiscrepancy,
  };

  return (
    <SpgStoreContext.Provider value={value}>
      {children}
    </SpgStoreContext.Provider>
  );
}

export function useSpgStore(): SpgStoreValue {
  const ctx = useContext(SpgStoreContext);
  if (!ctx) {
    throw new Error("useSpgStore harus dipanggil di dalam SpgStoreProvider.");
  }
  return ctx;
}
