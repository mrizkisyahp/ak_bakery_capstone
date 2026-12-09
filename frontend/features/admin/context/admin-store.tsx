"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  buildAdminMockData,
  type AdminInitialMockData,
} from "../data/mock";
import type {
  AdminActionResult,
  AdminEventItem,
  AdminFeedbackItem,
  AdminProductItem,
  AdminProfile,
  AdminSnackBoxItem,
  AdminSnackItem,
  FeedbackPublicationStatus,
} from "../types";

interface AdminStoreValue {
  todayKey: string;
  profile: AdminProfile;
  products: AdminProductItem[];
  snackBoxes: AdminSnackBoxItem[];
  snackItems: AdminSnackItem[];
  events: AdminEventItem[];
  feedbacks: AdminFeedbackItem[];
  pendingFeedbackCount: number;
  toggleProductVisibility: (productId: string) => Promise<AdminActionResult>;
  toggleSnackBoxVisibility: (snackBoxId: string) => Promise<AdminActionResult>;
  toggleSnackItemVisibility: (snackItemId: string) => Promise<AdminActionResult>;
  toggleEventVisibility: (eventId: string) => Promise<AdminActionResult>;
  setFeedbackPublicationStatus: (
    feedbackId: string,
    status: FeedbackPublicationStatus,
  ) => Promise<AdminActionResult>;
}

const AdminStoreContext = createContext<AdminStoreValue | null>(null);

export function AdminStoreProvider({
  initialData,
  children,
}: {
  initialData?: AdminInitialMockData;
  children: ReactNode;
}) {
  const [seed] = useState<AdminInitialMockData>(
    () => initialData ?? buildAdminMockData(),
  );
  const [products, setProducts] = useState<AdminProductItem[]>(seed.products);
  const [snackBoxes, setSnackBoxes] = useState<AdminSnackBoxItem[]>(
    seed.snackBoxes,
  );
  const [snackItems, setSnackItems] = useState<AdminSnackItem[]>(
    seed.snackItems,
  );
  const [events, setEvents] = useState<AdminEventItem[]>(seed.events);
  const [feedbacks, setFeedbacks] = useState<AdminFeedbackItem[]>(
    seed.feedbacks,
  );

  const pendingFeedbackCount = useMemo(
    () =>
      feedbacks.filter((item) => item.publicationStatus === "PENDING").length,
    [feedbacks],
  );

  async function toggleProductVisibility(
    productId: string,
  ): Promise<AdminActionResult> {
    const target = products.find((p) => p.id === productId);
    if (!target) {
      return { ok: false, message: "Produk tidak ditemukan." };
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    const nextPublished = !target.isPublished;
    const nowIso = new Date().toISOString();

    setProducts((prev) =>
      prev.map((item) =>
        item.id === productId
          ? {
              ...item,
              isPublished: nextPublished,
              version: item.version + 1,
              updatedAt: nowIso,
            }
          : item,
      ),
    );

    return {
      ok: true,
      message: nextPublished
        ? `${target.name} kini ditampilkan di Landing Page.`
        : `${target.name} kini disembunyikan dari Landing Page.`,
    };
  }

  async function toggleSnackBoxVisibility(
    snackBoxId: string,
  ): Promise<AdminActionResult> {
    const target = snackBoxes.find((s) => s.id === snackBoxId);
    if (!target) {
      return { ok: false, message: "Paket snack box tidak ditemukan." };
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    const nextPublished = !target.isPublished;
    const nowIso = new Date().toISOString();

    setSnackBoxes((prev) =>
      prev.map((item) =>
        item.id === snackBoxId
          ? {
              ...item,
              isPublished: nextPublished,
              version: item.version + 1,
              updatedAt: nowIso,
            }
          : item,
      ),
    );

    return {
      ok: true,
      message: nextPublished
        ? `${target.name} kini ditampilkan di Landing Page.`
        : `${target.name} kini disembunyikan dari Landing Page.`,
    };
  }

  async function toggleSnackItemVisibility(
    snackItemId: string,
  ): Promise<AdminActionResult> {
    const target = snackItems.find((s) => s.id === snackItemId);
    if (!target) {
      return { ok: false, message: "Item isian snack box tidak ditemukan." };
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    const nextPublished = !target.isPublished;
    const nowIso = new Date().toISOString();

    setSnackItems((prev) =>
      prev.map((item) =>
        item.id === snackItemId
          ? {
              ...item,
              isPublished: nextPublished,
              version: item.version + 1,
              updatedAt: nowIso,
            }
          : item,
      ),
    );

    return {
      ok: true,
      message: nextPublished
        ? `Item ${target.name} kini ditampilkan di pilihan custom Snack Box.`
        : `Item ${target.name} kini disembunyikan dari pilihan custom Snack Box.`,
    };
  }

  async function toggleEventVisibility(
    eventId: string,
  ): Promise<AdminActionResult> {
    const target = events.find((e) => e.id === eventId);
    if (!target) {
      return { ok: false, message: "Event tidak ditemukan." };
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    const nextPublished = !target.isPublished;
    const nowIso = new Date().toISOString();

    setEvents((prev) =>
      prev.map((item) =>
        item.id === eventId
          ? {
              ...item,
              isPublished: nextPublished,
              version: item.version + 1,
              updatedAt: nowIso,
            }
          : item,
      ),
    );

    return {
      ok: true,
      message: nextPublished
        ? `Event ${target.name} kini ditampilkan di Landing Page.`
        : `Event ${target.name} kini disembunyikan dari Landing Page.`,
    };
  }

  async function setFeedbackPublicationStatus(
    feedbackId: string,
    status: FeedbackPublicationStatus,
  ): Promise<AdminActionResult> {
    const target = feedbacks.find((f) => f.id === feedbackId);
    if (!target) {
      return { ok: false, message: "Testimoni tidak ditemukan." };
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    const nowIso = new Date().toISOString();

    setFeedbacks((prev) =>
      prev.map((item) =>
        item.id === feedbackId
          ? {
              ...item,
              publicationStatus: status,
              moderatedBy: status === "PENDING" ? null : seed.profile.fullName,
              moderatedAt: status === "PENDING" ? null : nowIso,
              version: item.version + 1,
            }
          : item,
      ),
    );

    return {
      ok: true,
      message:
        status === "PUBLISHED"
          ? `Ulasan dari ${target.customerName} kini ditampilkan di Landing Page.`
          : status === "HIDDEN"
            ? `Ulasan dari ${target.customerName} disembunyikan dari Landing Page.`
            : `Ulasan dari ${target.customerName} dikembalikan ke Perlu Ditinjau.`,
    };
  }

  const value: AdminStoreValue = {
    todayKey: seed.todayKey,
    profile: seed.profile,
    products,
    snackBoxes,
    snackItems,
    events,
    feedbacks,
    pendingFeedbackCount,
    toggleProductVisibility,
    toggleSnackBoxVisibility,
    toggleSnackItemVisibility,
    toggleEventVisibility,
    setFeedbackPublicationStatus,
  };

  return (
    <AdminStoreContext.Provider value={value}>
      {children}
    </AdminStoreContext.Provider>
  );
}

export function useAdminStore(): AdminStoreValue {
  const ctx = useContext(AdminStoreContext);
  if (!ctx) {
    throw new Error(
      "useAdminStore harus dipanggil di dalam AdminStoreProvider.",
    );
  }
  return ctx;
}
