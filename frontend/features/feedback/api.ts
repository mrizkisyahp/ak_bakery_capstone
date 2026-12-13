import { ApiError, apiClient, unwrapData } from "@/lib/api-client";
import { env } from "@/lib/env";

export type PublicFeedbackLinkStatus =
  | "ACTIVE"
  | "NOT_STARTED"
  | "EXPIRED"
  | "REVOKED"
  | "EVENT_INACTIVE";

export interface PublicFeedbackLinkInfo {
  publicCode: string;
  eventName: string;
  location: string;
  startsAt: string;
  endsAt: string;
  lockedSourceText: string;
  status: PublicFeedbackLinkStatus;
  isAcceptingFeedback: boolean;
  message: string;
}

export interface ActiveEventOption {
  id: string;
  name: string;
  location: string;
}

interface BackendPublicFeedbackLinkResponse {
  feedback_link?: {
    public_code: string;
    event_name: string;
    location: string;
    starts_at: string;
    ends_at: string;
    locked_source_text: string;
    status: PublicFeedbackLinkStatus;
    is_accepting_feedback: boolean;
    message: string;
  };
}

const MOCK_LINKS: Record<string, PublicFeedbackLinkInfo> = {
  "akb-bazar-mega-syariah-2026": {
    publicCode: "akb-bazar-mega-syariah-2026",
    eventName: "Bazar Bank Mega Syariah",
    location: "Menara Mega Syariah, Kuningan, Jakarta Selatan",
    startsAt: "2026-12-10T09:00:00+07:00",
    endsAt: "2026-12-14T18:00:00+07:00",
    lockedSourceText: "Event · Bazar Bank Mega Syariah",
    status: "ACTIVE",
    isAcceptingFeedback: true,
    message: "Formulir ulasan event sedang dibuka.",
  },
  "akb-expo-umkm-depok-2026": {
    publicCode: "akb-expo-umkm-depok-2026",
    eventName: "Expo UMKM Kota Depok",
    location: "Balai Kota Depok, Jl. Margonda Raya No. 54",
    startsAt: "2026-11-28T09:00:00+07:00",
    endsAt: "2026-12-01T18:00:00+07:00",
    lockedSourceText: "Event · Expo UMKM Kota Depok",
    status: "EXPIRED",
    isAcceptingFeedback: false,
    message: "Periode penerimaan ulasan untuk event ini telah berakhir.",
  },
};

const MOCK_ACTIVE_EVENTS: ActiveEventOption[] = [
  {
    id: "mock-evt-1",
    name: "Bazar Bank Mega Syariah",
    location: "Menara Mega Syariah, Kuningan, Jakarta Selatan",
  },
  {
    id: "mock-evt-2",
    name: "Bazar Smesco Indonesia",
    location: "Gedung Smesco Indonesia, Gatot Subroto, Jakarta Selatan",
  },
];

/**
 * Menggabungkan nama pelanggan dan asal instansi (opsional) ke format rapi
 * sesuai batas 120 karakter kontrak POST /api/v1/public/feedbacks saat ini
 * (backend belum memiliki kolom organization terpisah).
 */
function formatCustomerNameWithOrg(name: string, organization?: string): string {
  const cleanName = name.trim();
  const cleanOrg = organization?.trim();
  if (!cleanOrg) return cleanName.slice(0, 120);
  const combined = `${cleanName} · ${cleanOrg}`;
  return combined.slice(0, 120);
}

export async function fetchActiveEventsForFeedback(): Promise<
  ActiveEventOption[]
> {
  if (env.dataSource === "mock") {
    return MOCK_ACTIVE_EVENTS;
  }

  try {
    const { data } = await apiClient.get<{
      events?: Array<{ id: string; name: string; location?: string }>;
    }>("/public/events", { params: { status: "active", limit: 30 } });
    const unwrapped = unwrapData<{
      events?: Array<{ id: string; name: string; location?: string }>;
    }>(data);
    return (unwrapped.events ?? []).map((ev) => ({
      id: ev.id,
      name: ev.name,
      location: ev.location ?? "",
    }));
  } catch {
    return [];
  }
}

export async function fetchPublicFeedbackLink(
  code: string,
): Promise<PublicFeedbackLinkInfo | null> {
  if (env.dataSource === "mock") {
    const found = MOCK_LINKS[code];
    if (found) return found;
    if (code.startsWith("akb-")) {
      return {
        publicCode: code,
        eventName: "Event AK Bakery (Pratinjau Mock)",
        location: "Booth Resmi AK Bakery",
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 86_400_000 * 3).toISOString(),
        lockedSourceText: "QR Event AK Bakery",
        status: "ACTIVE",
        isAcceptingFeedback: true,
        message: "Formulir ulasan event sedang dibuka (mode mock).",
      };
    }
    return null;
  }

  try {
    const { data } = await apiClient.get<BackendPublicFeedbackLinkResponse>(
      `/public/feedback-links/${encodeURIComponent(code)}`,
    );
    const link = unwrapData<BackendPublicFeedbackLinkResponse>(data).feedback_link;
    if (!link) return null;
    return {
      publicCode: link.public_code,
      eventName: link.event_name,
      location: link.location,
      startsAt: link.starts_at,
      endsAt: link.ends_at,
      lockedSourceText: link.locked_source_text,
      status: link.status,
      isAcceptingFeedback: link.is_accepting_feedback,
      message: link.message,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function submitPublicEventFeedback(payload: {
  publicCode: string;
  customerName: string;
  organization?: string;
  rating: number;
  review: string;
}): Promise<void> {
  if (env.dataSource === "mock") {
    await new Promise((resolve) => setTimeout(resolve, 450));
    return;
  }

  await apiClient.post("/public/feedbacks", {
    public_code: payload.publicCode,
    customer_name: formatCustomerNameWithOrg(
      payload.customerName,
      payload.organization,
    ),
    rating: payload.rating,
    review: payload.review,
  });
}

export async function submitPublicGeneralFeedback(payload: {
  sourceText: string;
  customerName: string;
  organization?: string;
  rating: number;
  review: string;
}): Promise<void> {
  if (env.dataSource === "mock") {
    await new Promise((resolve) => setTimeout(resolve, 450));
    return;
  }

  await apiClient.post("/public/feedbacks", {
    source_text: payload.sourceText.trim().slice(0, 150),
    customer_name: formatCustomerNameWithOrg(
      payload.customerName,
      payload.organization,
    ),
    rating: payload.rating,
    review: payload.review,
  });
}
