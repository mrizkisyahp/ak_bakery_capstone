"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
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
  const [seed] = useState<SpgInitialMockData>(
    () => initialData ?? buildSpgMockData(),
  );
  const [dailyStocks, setDailyStocks] = useState<SpgDailyStock[]>(
    seed.dailyStocks,
  );
  const [stockHistory, setStockHistory] = useState<SpgStockHistoryEntry[]>(
    seed.stockHistory,
  );
  const [deliveries, setDeliveries] = useState<SpgDelivery[]>(seed.deliveries);
  const [sales, setSales] = useState<SpgSale[]>(seed.sales);

  const activeAssignment = useMemo(
    () => seed.assignments.find((item) => item.isActiveNow) ?? null,
    [seed.assignments],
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

    // Idempotency check (mencegah duplikasi bila user tap dua kali)
    if (sales.some((existing) => existing.requestKey === input.requestKey)) {
      return { ok: true, message: "Transaksi sudah tercatat." };
    }

    if (input.items.length === 0) {
      return { ok: false, message: "Pilih minimal 1 produk terlebih dahulu." };
    }

    // Validasi ketersediaan stok harian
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

    // Simulasi jeda jaringan singkat untuk menguji indikator "Sedang diproses"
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

    await new Promise((resolve) => setTimeout(resolve, 250));

    const target = deliveries.find((d) => d.id === input.deliveryId);
    const affectedPending =
      target?.items.filter((item) => item.status === "IN_TRANSIT") ?? [];

    // Sesuai DB v1.2 §21: NEEDS_REVIEW tidak menambah real_time_stock sebelum Owner merevisi
    if (affectedPending.length > 0) {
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
    }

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
    profile: seed.profile,
    assignments: seed.assignments,
    activeAssignment,
    dailyStocks,
    stockHistory,
    deliveries,
    pendingDeliveriesCount,
    sales,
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
