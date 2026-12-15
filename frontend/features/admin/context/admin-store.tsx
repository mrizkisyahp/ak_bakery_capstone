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
  fetchAdminRemoteBundle,
  patchAdminEventVisibility,
  patchAdminFeedbackModeration,
  patchAdminProductVisibility,
  patchAdminSnackBoxVisibility,
  saveHeroSlidesSetting,
} from "../api";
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
  isLoading: boolean;
  loadError: string | null;
  refreshData: () => Promise<void>;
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
  const authUser = useAuthSession();
  const isApiMode = env.dataSource === "api";

  const [seed] = useState<AdminInitialMockData>(
    () => initialData ?? buildAdminMockData(),
  );
  const profile = useMemo<AdminProfile>(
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
            role: "ADMIN",
          }
        : seed.profile,
    [authUser, isApiMode, seed.profile],
  );

  const [heroSlides, setHeroSlides] = useState<AdminHeroSlideItem[]>(() =>
    isApiMode ? [] : seed.heroSlides,
  );
  const [heroSettingVersion, setHeroSettingVersion] = useState<
    number | undefined
  >(undefined);
  const [products, setProducts] = useState<AdminProductItem[]>(() =>
    isApiMode ? [] : seed.products,
  );
  const [snackBoxes, setSnackBoxes] = useState<AdminSnackBoxItem[]>(() =>
    isApiMode ? [] : seed.snackBoxes,
  );
  const [snackItems, setSnackItems] = useState<AdminSnackItem[]>(() =>
    isApiMode ? [] : seed.snackItems,
  );
  const [events, setEvents] = useState<AdminEventItem[]>(() =>
    isApiMode ? [] : seed.events,
  );
  const [feedbacks, setFeedbacks] = useState<AdminFeedbackItem[]>(() =>
    isApiMode ? [] : seed.feedbacks,
  );
  const [isLoading, setIsLoading] = useState<boolean>(isApiMode);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadFromApi = useCallback(async () => {
    if (!isApiMode) return;
    try {
      const bundle = await fetchAdminRemoteBundle();
      setLoadError(null);
      setHeroSlides(bundle.heroSlides);
      setHeroSettingVersion(bundle.heroSettingVersion);
      setProducts(bundle.products);
      setSnackBoxes(bundle.snackBoxes);
      setSnackItems(bundle.snackItems);
      setEvents(bundle.events);
      setFeedbacks(bundle.feedbacks);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Gagal memuat data konten Admin dari server.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [isApiMode]);

  useEffect(() => {
    if (!isApiMode) return;
    let active = true;
    async function bootstrap() {
      try {
        const bundle = await fetchAdminRemoteBundle();
        if (!active) return;
        setLoadError(null);
        setHeroSlides(bundle.heroSlides);
        setHeroSettingVersion(bundle.heroSettingVersion);
        setProducts(bundle.products);
        setSnackBoxes(bundle.snackBoxes);
        setSnackItems(bundle.snackItems);
        setEvents(bundle.events);
        setFeedbacks(bundle.feedbacks);
      } catch (error) {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Gagal memuat data konten Admin dari server.",
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [isApiMode]);

  const refreshData = useCallback(async () => {
    if (!isApiMode) return;
    setIsLoading(true);
    setLoadError(null);
    await loadFromApi();
  }, [isApiMode, loadFromApi]);

  const pendingFeedbackCount = useMemo(
    () =>
      feedbacks.filter((item) => item.publicationStatus === "PENDING").length,
    [feedbacks],
  );

  async function persistHeroSlides(
    nextSlides: AdminHeroSlideItem[],
    successMsg: string,
  ): Promise<AdminActionResult> {
    if (!isApiMode) {
      await new Promise((resolve) => setTimeout(resolve, 180));
      setHeroSlides(nextSlides);
      return { ok: true, message: successMsg };
    }
    try {
      const nextVersion = await saveHeroSlidesSetting(
        nextSlides,
        heroSettingVersion,
      );
      setHeroSettingVersion(nextVersion);
      setHeroSlides(nextSlides);
      return { ok: true, message: successMsg };
    } catch (error) {
      if (isApiErrorCode(error, "STALE_VERSION")) {
        await loadFromApi();
        return {
          ok: false,
          message:
            "Pengaturan Poster Hero baru saja diubah pengguna lain. Data telah disegarkan.",
        };
      }
      return {
        ok: false,
        message:
          error instanceof ApiError
            ? error.message
            : "Gagal menyimpan pengaturan Poster Hero.",
      };
    }
  }

  async function createHeroSlide(
    input: AdminHeroSlideInput,
  ): Promise<AdminActionResult> {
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
    return persistHeroSlides(
      [...heroSlides, created],
      `Poster "${created.title}" berhasil ditambahkan.`,
    );
  }

  async function updateHeroSlide(
    slideId: string,
    input: AdminHeroSlideInput,
  ): Promise<AdminActionResult> {
    const target = heroSlides.find((s) => s.id === slideId);
    if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
    const nextSlides = heroSlides.map((s) =>
      s.id === slideId
        ? {
            ...s,
            ...input,
            version: s.version + 1,
            updatedAt: new Date().toISOString(),
          }
        : s,
    );
    return persistHeroSlides(
      nextSlides,
      `Perubahan poster "${input.title}" berhasil disimpan.`,
    );
  }

  async function toggleHeroSlideVisibility(
    slideId: string,
  ): Promise<AdminActionResult> {
    const target = heroSlides.find((s) => s.id === slideId);
    if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
    const next = !target.isPublished;
    const nextSlides = heroSlides.map((s) =>
      s.id === slideId
        ? {
            ...s,
            isPublished: next,
            version: s.version + 1,
            updatedAt: new Date().toISOString(),
          }
        : s,
    );
    return persistHeroSlides(
      nextSlides,
      next
        ? `Poster "${target.title}" kini ditampilkan di Hero Landing Page.`
        : `Poster "${target.title}" kini disembunyikan dari Hero Landing Page.`,
    );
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
    const nextSlides = heroSlides.map((s) => {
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
    });
    return persistHeroSlides(
      nextSlides,
      `Urutan "${cur.title}" dipindahkan ke slide #${neighbor.sortOrder}.`,
    );
  }

  async function deleteHeroSlide(slideId: string): Promise<AdminActionResult> {
    const target = heroSlides.find((s) => s.id === slideId);
    if (!target) return { ok: false, message: "Poster tidak ditemukan." };
    const remaining = heroSlides
      .filter((s) => s.id !== slideId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s, idx) => ({ ...s, sortOrder: idx + 1 }));
    return persistHeroSlides(
      remaining,
      `Poster "${target.title}" berhasil dihapus.`,
    );
  }

  async function handleRemoteMutation(
    request: () => Promise<void>,
    successMsg: string,
  ): Promise<AdminActionResult> {
    try {
      await request();
      await loadFromApi();
      return { ok: true, message: successMsg };
    } catch (error) {
      if (isApiErrorCode(error, "STALE_VERSION")) {
        await loadFromApi();
        return {
          ok: false,
          message:
            "Data baru saja diubah pengguna lain. Tampilan telah disegarkan, silakan ulangi bila masih diperlukan.",
        };
      }
      return {
        ok: false,
        message:
          error instanceof ApiError
            ? error.message
            : "Gagal memperbarui visibilitas di server.",
      };
    }
  }

  async function toggleProductVisibility(
    productId: string,
  ): Promise<AdminActionResult> {
    const target = products.find((p) => p.id === productId);
    if (!target) {
      return { ok: false, message: "Produk tidak ditemukan." };
    }
    const nextPublished = !target.isPublished;
    const msg = nextPublished
      ? `${target.name} kini ditampilkan di Landing Page.`
      : `${target.name} kini disembunyikan dari Landing Page.`;

    if (isApiMode) {
      return handleRemoteMutation(
        () => patchAdminProductVisibility(productId, nextPublished, target.version),
        msg,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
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
    return { ok: true, message: msg };
  }

  async function toggleSnackBoxVisibility(
    snackBoxId: string,
  ): Promise<AdminActionResult> {
    const target = snackBoxes.find((s) => s.id === snackBoxId);
    if (!target) {
      return { ok: false, message: "Paket snack box tidak ditemukan." };
    }
    const nextPublished = !target.isPublished;
    const msg = nextPublished
      ? `${target.name} kini ditampilkan di Landing Page.`
      : `${target.name} kini disembunyikan dari Landing Page.`;

    if (isApiMode) {
      return handleRemoteMutation(
        () =>
          patchAdminSnackBoxVisibility(snackBoxId, nextPublished, target.version),
        msg,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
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
    return { ok: true, message: msg };
  }

  async function toggleSnackItemVisibility(
    snackItemId: string,
  ): Promise<AdminActionResult> {
    const target = snackItems.find((s) => s.id === snackItemId);
    if (!target) {
      return { ok: false, message: "Item isian snack box tidak ditemukan." };
    }
    const nextPublished = !target.isPublished;
    const msg = nextPublished
      ? `Isian "${target.name}" kini ditampilkan di pilihan custom Snack Box.`
      : `Isian "${target.name}" kini disembunyikan dari pilihan custom Snack Box.`;

    if (isApiMode) {
      // Sesuai buat fe.md §4C: snackbox items disimpan di tabel products (can_sell_individually=false)
      return handleRemoteMutation(
        () =>
          patchAdminProductVisibility(snackItemId, nextPublished, target.version),
        msg,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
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
    return { ok: true, message: msg };
  }

  async function toggleEventVisibility(
    eventId: string,
  ): Promise<AdminActionResult> {
    const target = events.find((e) => e.id === eventId);
    if (!target) {
      return { ok: false, message: "Event tidak ditemukan." };
    }
    const nextPublished = !target.isPublished;
    const msg = nextPublished
      ? `Event ${target.name} kini ditampilkan di Landing Page.`
      : `Event ${target.name} kini disembunyikan dari Landing Page.`;

    if (isApiMode) {
      return handleRemoteMutation(
        () => patchAdminEventVisibility(eventId, nextPublished, target.version),
        msg,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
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
    return { ok: true, message: msg };
  }

  async function setFeedbackPublicationStatus(
    feedbackId: string,
    status: FeedbackPublicationStatus,
  ): Promise<AdminActionResult> {
    const target = feedbacks.find((f) => f.id === feedbackId);
    if (!target) {
      return { ok: false, message: "Testimoni tidak ditemukan." };
    }
    const msg =
      status === "PUBLISHED"
        ? `Ulasan dari ${target.customerName} kini ditampilkan di Landing Page.`
        : status === "HIDDEN"
          ? `Ulasan dari ${target.customerName} disembunyikan dari Landing Page.`
          : `Ulasan dari ${target.customerName} dikembalikan ke Perlu Ditinjau.`;

    if (isApiMode) {
      return handleRemoteMutation(
        () => patchAdminFeedbackModeration(feedbackId, status, target.version),
        msg,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    const nowIso = new Date().toISOString();
    setFeedbacks((prev) =>
      prev.map((item) =>
        item.id === feedbackId
          ? {
              ...item,
              publicationStatus: status,
              moderatedBy: status === "PENDING" ? null : profile.fullName,
              moderatedAt: status === "PENDING" ? null : nowIso,
              version: item.version + 1,
            }
          : item,
      ),
    );
    return { ok: true, message: msg };
  }

  const value: AdminStoreValue = {
    todayKey: seed.todayKey,
    profile,
    heroSlides,
    products,
    snackBoxes,
    snackItems,
    events,
    feedbacks,
    pendingFeedbackCount,
    isLoading,
    loadError,
    refreshData,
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
