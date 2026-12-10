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
  AdminHeroSlideItem,
  AdminProductItem,
  AdminProfile,
  AdminSnackBoxItem,
  AdminSnackItem,
  FeedbackPublicationStatus,
} from "../types";

export interface AdminHeroSlideInput {
  title: string;
  altText: string;
  imageUrl: string | null;
  isPublished: boolean;
}

interface AdminStoreValue {
  todayKey: string;
  profile: AdminProfile;
  heroSlides: AdminHeroSlideItem[];
  products: AdminProductItem[];
  snackBoxes: AdminSnackBoxItem[];
  snackItems: AdminSnackItem[];
  events: AdminEventItem[];
  feedbacks: AdminFeedbackItem[];
  pendingFeedbackCount: number;
  createHeroSlide: (input: AdminHeroSlideInput) => Promise<AdminActionResult>;
  updateHeroSlide: (
    slideId: string,
    input: AdminHeroSlideInput,
  ) => Promise<AdminActionResult>;
  toggleHeroSlideVisibility: (slideId: string) => Promise<AdminActionResult>;
  moveHeroSlide: (
    slideId: string,
    direction: "up" | "down",
  ) => Promise<AdminActionResult>;
  deleteHeroSlide: (slideId: string) => Promise<AdminActionResult>;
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
  const [heroSlides, setHeroSlides] = useState<AdminHeroSlideItem[]>(
    seed.heroSlides,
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

  async function createHeroSlide(
    input: AdminHeroSlideInput,
  ): Promise<AdminActionResult> {
    await new Promise((resolve) => setTimeout(resolve, 180));
    const nextOrder =
      heroSlides.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `hero-${Date.now()}`;
    const created: AdminHeroSlideItem = {
      id,
      version: 1,
      ...input,
      sortOrder: nextOrder,
      updatedAt: new Date().toISOString(),
    };
    setHeroSlides((prev) => [...prev, created]);
    return { ok: true, message: `Poster "${created.title}" berhasil ditambahkan.` };
  }

  async function updateHeroSlide(
    slideId: string,
    input: AdminHeroSlideInput,
  ): Promise<AdminActionResult> {
    const target = heroSlides.find((s) => s.id === slideId);
    if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
    await new Promise((resolve) => setTimeout(resolve, 180));
    setHeroSlides((prev) =>
      prev.map((s) =>
        s.id === slideId
          ? {
              ...s,
              ...input,
              version: s.version + 1,
              updatedAt: new Date().toISOString(),
            }
          : s,
      ),
    );
    return {
      ok: true,
      message: `Perubahan poster "${input.title}" berhasil disimpan.`,
    };
  }

  async function toggleHeroSlideVisibility(
    slideId: string,
  ): Promise<AdminActionResult> {
    const target = heroSlides.find((s) => s.id === slideId);
    if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
    await new Promise((resolve) => setTimeout(resolve, 180));
    const next = !target.isPublished;
    setHeroSlides((prev) =>
      prev.map((s) =>
        s.id === slideId
          ? {
              ...s,
              isPublished: next,
              version: s.version + 1,
              updatedAt: new Date().toISOString(),
            }
          : s,
      ),
    );
    return {
      ok: true,
      message: next
        ? `Poster "${target.title}" kini ditampilkan di Hero Landing Page.`
        : `Poster "${target.title}" kini disembunyikan dari Hero Landing Page.`,
    };
  }

  async function moveHeroSlide(
    slideId: string,
    direction: "up" | "down",
  ): Promise<AdminActionResult> {
    const ordered = [...heroSlides].sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = ordered.findIndex((s) => s.id === slideId);
    if (idx === -1) return { ok: false, message: "Poster tidak ditemukan." };
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= ordered.length) {
      return { ok: false, message: "Urutan sudah berada di batas." };
    }
    const cur = ordered[idx];
    const neighbor = ordered[swapIdx];
    const nowIso = new Date().toISOString();
    setHeroSlides((prev) =>
      prev.map((s) => {
        if (s.id === cur.id) {
          return {
            ...s,
            sortOrder: neighbor.sortOrder,
            version: s.version + 1,
            updatedAt: nowIso,
          };
        }
        if (s.id === neighbor.id) {
          return {
            ...s,
            sortOrder: cur.sortOrder,
            version: s.version + 1,
            updatedAt: nowIso,
          };
        }
        return s;
      }),
    );
    return {
      ok: true,
      message: `Urutan "${cur.title}" dipindahkan ke slide #${neighbor.sortOrder}.`,
    };
  }

  async function deleteHeroSlide(slideId: string): Promise<AdminActionResult> {
    const target = heroSlides.find((s) => s.id === slideId);
    if (!target) return { ok: false, message: "Poster tidak ditemukan." };
    await new Promise((resolve) => setTimeout(resolve, 180));
    const remaining = heroSlides
      .filter((s) => s.id !== slideId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s, idx) => ({ ...s, sortOrder: idx + 1 }));
    setHeroSlides(remaining);
    return { ok: true, message: `Poster "${target.title}" berhasil dihapus.` };
  }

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
    heroSlides,
    products,
    snackBoxes,
    snackItems,
    events,
    feedbacks,
    pendingFeedbackCount,
    createHeroSlide,
    updateHeroSlide,
    toggleHeroSlideVisibility,
    moveHeroSlide,
    deleteHeroSlide,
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
