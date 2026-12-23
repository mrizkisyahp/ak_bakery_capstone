"use client";

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  MessageSquareText,
  MessagesSquare,
  RefreshCw,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ChatMessageContent } from "@/features/chatbot/components/chat-message-content";
import { cn } from "@/lib/cn";
import { enumEntries } from "@/lib/domain-labels";
import { env } from "@/lib/env";
import {
  fetchSuperadminChatRequestsPage,
  fetchSuperadminChatSessionMessages,
  fetchSuperadminChatSessionsPage,
  postSuperadminChatRetentionCleanup,
  type ServerPaginationMeta,
} from "../api";
import type {
  ActionFeedback,
  ChatRequestStatus,
  SuperadminChatMessage,
  SuperadminChatRequest,
  SuperadminChatSession,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const STATUS_LABEL: Record<ChatRequestStatus, string> = {
  SUCCEEDED: "Berhasil",
  FAILED: "Gagal",
  PENDING: "Memproses",
};

const MOCK_CHAT_SESSIONS: SuperadminChatSession[] = [
  {
    id: "sess-ak-901a4f8b",
    createdAt: "2026-04-16T08:15:00+07:00",
    lastActivityAt: "2026-04-16T08:21:14+07:00",
    expiresAt: "2026-05-16T08:21:14+07:00",
    messageCount: 4,
    userMessageCount: 2,
    assistantMessageCount: 2,
    failedRequestCount: 0,
    pendingRequestCount: 0,
  },
  {
    id: "sess-ak-442c91d0",
    createdAt: "2026-04-15T14:40:00+07:00",
    lastActivityAt: "2026-04-15T14:44:05+07:00",
    expiresAt: "2026-05-15T14:44:05+07:00",
    messageCount: 3,
    userMessageCount: 2,
    assistantMessageCount: 1,
    failedRequestCount: 1,
    pendingRequestCount: 0,
  },
  {
    id: "sess-ak-118e02a3",
    createdAt: "2026-03-01T09:10:00+07:00",
    lastActivityAt: "2026-03-01T09:12:48+07:00",
    expiresAt: "2026-03-31T09:12:48+07:00",
    messageCount: 2,
    userMessageCount: 1,
    assistantMessageCount: 1,
    failedRequestCount: 0,
    pendingRequestCount: 0,
  },
];

const MOCK_CHAT_MESSAGES: Record<string, SuperadminChatMessage[]> = {
  "sess-ak-901a4f8b": [
    {
      id: "msg-1",
      sessionId: "sess-ak-901a4f8b",
      role: "USER",
      content: "Minimal pesan snack box untuk diantar ke kantor berapa box ya?",
      replyToId: null,
      modelName: null,
      intent: null,
      createdAt: "2026-04-16T08:15:02+07:00",
      request: null,
    },
    {
      id: "msg-2",
      sessionId: "sess-ak-901a4f8b",
      role: "ASSISTANT",
      content:
        "Untuk pengantaran oleh kurir AK Bakery minimal pemesanan 100 box hingga maksimal 500 box. Jika di bawah 100 box, pesanan bisa diambil langsung di AK Kitchen Cinere, Depok.",
      replyToId: "msg-1",
      modelName: "gemini-2.5-flash",
      intent: "snackbox_delivery_policy",
      createdAt: "2026-04-16T08:15:04+07:00",
      request: {
        id: "req-1",
        requestKey: "rk-901a-01",
        status: "SUCCEEDED",
        errorCode: null,
        finishedAt: "2026-04-16T08:15:04+07:00",
        createdAt: "2026-04-16T08:15:02+07:00",
      },
    },
    {
      id: "msg-3",
      sessionId: "sess-ak-901a4f8b",
      role: "USER",
      content: "Kalau 250 box harus pesan H berapa?",
      replyToId: null,
      modelName: null,
      intent: null,
      createdAt: "2026-04-16T08:21:11+07:00",
      request: null,
    },
    {
      id: "msg-4",
      sessionId: "sess-ak-901a4f8b",
      role: "ASSISTANT",
      content:
        "Untuk pemesanan di atas 200 box batas maksimalnya H-2 sebelum hari acara agar seluruh roti bisa dipanggang segar sesuai jadwal.",
      replyToId: "msg-3",
      modelName: "gemini-2.5-flash",
      intent: "snackbox_lead_time",
      createdAt: "2026-04-16T08:21:14+07:00",
      request: {
        id: "req-2",
        requestKey: "rk-901a-02",
        status: "SUCCEEDED",
        errorCode: null,
        finishedAt: "2026-04-16T08:21:14+07:00",
        createdAt: "2026-04-16T08:21:11+07:00",
      },
    },
  ],
  "sess-ak-442c91d0": [
    {
      id: "msg-5",
      sessionId: "sess-ak-442c91d0",
      role: "USER",
      content: "Jadwal bazar AK Bakery minggu ini ada di mana saja?",
      replyToId: null,
      modelName: null,
      intent: null,
      createdAt: "2026-04-15T14:40:02+07:00",
      request: null,
    },
    {
      id: "msg-6",
      sessionId: "sess-ak-442c91d0",
      role: "ASSISTANT",
      content:
        "Pekan ini AK Bakery hadir di Bazar Ramadan RS Fatmawati dan stan rutin Transmart Cilandak. Silakan cek bagian Event & Bazar di halaman utama untuk jam operasional terbaru.",
      replyToId: "msg-5",
      modelName: "gemini-2.5-flash",
      intent: "event_schedule",
      createdAt: "2026-04-15T14:40:05+07:00",
      request: {
        id: "req-3",
        requestKey: "rk-442c-01",
        status: "SUCCEEDED",
        errorCode: null,
        finishedAt: "2026-04-15T14:40:05+07:00",
        createdAt: "2026-04-15T14:40:02+07:00",
      },
    },
    {
      id: "msg-7",
      sessionId: "sess-ak-442c91d0",
      role: "USER",
      content: "Apakah stok Roti Gulung Abon masih ada hari ini?",
      replyToId: null,
      modelName: null,
      intent: null,
      createdAt: "2026-04-15T14:44:05+07:00",
      request: {
        id: "req-4",
        requestKey: "rk-442c-02",
        status: "FAILED",
        errorCode: "AI_SERVICE_TIMEOUT",
        finishedAt: "2026-04-15T14:44:35+07:00",
        createdAt: "2026-04-15T14:44:05+07:00",
      },
    },
  ],
  "sess-ak-118e02a3": [
    {
      id: "msg-8",
      sessionId: "sess-ak-118e02a3",
      role: "USER",
      content: "Alamat dapur pusat AK Bakery di mana?",
      replyToId: null,
      modelName: null,
      intent: null,
      createdAt: "2026-03-01T09:10:01+07:00",
      request: null,
    },
    {
      id: "msg-9",
      sessionId: "sess-ak-118e02a3",
      role: "ASSISTANT",
      content:
        "AK Kitchen berlokasi di Jl. H. Terin 2 No. 2, RT.03/RW.03, Pangkalan Jati Baru, Kecamatan Cinere, Kota Depok, Jawa Barat 16513.",
      replyToId: "msg-8",
      modelName: "gemini-2.5-flash",
      intent: "kitchen_location",
      createdAt: "2026-03-01T09:12:48+07:00",
      request: {
        id: "req-5",
        requestKey: "rk-118e-01",
        status: "SUCCEEDED",
        errorCode: null,
        finishedAt: "2026-03-01T09:12:48+07:00",
        createdAt: "2026-03-01T09:10:01+07:00",
      },
    },
  ],
};

const MOCK_CHAT_REQUESTS: SuperadminChatRequest[] = [
  {
    id: "req-2",
    sessionId: "sess-ak-901a4f8b",
    userMessageId: "msg-3",
    requestKey: "rk-901a-02",
    status: "SUCCEEDED",
    errorCode: null,
    finishedAt: "2026-04-16T08:21:14+07:00",
    createdAt: "2026-04-16T08:21:11+07:00",
  },
  {
    id: "req-1",
    sessionId: "sess-ak-901a4f8b",
    userMessageId: "msg-1",
    requestKey: "rk-901a-01",
    status: "SUCCEEDED",
    errorCode: null,
    finishedAt: "2026-04-16T08:15:04+07:00",
    createdAt: "2026-04-16T08:15:02+07:00",
  },
  {
    id: "req-4",
    sessionId: "sess-ak-442c91d0",
    userMessageId: "msg-7",
    requestKey: "rk-442c-02",
    status: "FAILED",
    errorCode: "AI_SERVICE_TIMEOUT",
    finishedAt: "2026-04-15T14:44:35+07:00",
    createdAt: "2026-04-15T14:44:05+07:00",
  },
  {
    id: "req-3",
    sessionId: "sess-ak-442c91d0",
    userMessageId: "msg-5",
    requestKey: "rk-442c-01",
    status: "SUCCEEDED",
    errorCode: null,
    finishedAt: "2026-04-15T14:40:05+07:00",
    createdAt: "2026-04-15T14:40:02+07:00",
  },
  {
    id: "req-5",
    sessionId: "sess-ak-118e02a3",
    userMessageId: "msg-8",
    requestKey: "rk-118e-01",
    status: "SUCCEEDED",
    errorCode: null,
    finishedAt: "2026-03-01T09:12:48+07:00",
    createdAt: "2026-03-01T09:10:01+07:00",
  },
];

function formatDateTimeWib(iso: string | null | undefined): {
  date: string;
  time: string;
} {
  if (!iso) return { date: "—", time: "" };
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
  }
  const date = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
  const time = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
  return { date, time: `${time} WIB` };
}

function formatDurationLabel(
  createdAt: string,
  finishedAt: string | null,
): string {
  if (!finishedAt) return "—";
  const diffMs = new Date(finishedAt).getTime() - new Date(createdAt).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return "—";
  if (diffMs < 1000) return `${diffMs} ms`;
  return `${(diffMs / 1000).toFixed(1).replace(".", ",")} dtk`;
}

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

export function SuperadminChatHistoryView() {
  const isApiMode = env.dataSource === "api";
  const [referenceNowMs, setReferenceNowMs] = useState<number>(() => Date.now());
  const [activeTab, setActiveTab] = useState<"sessions" | "requests">(
    "sessions",
  );
  const [sessions, setSessions] = useState<SuperadminChatSession[]>(() =>
    isApiMode ? [] : MOCK_CHAT_SESSIONS,
  );
  const [requests, setRequests] = useState<SuperadminChatRequest[]>(() =>
    isApiMode ? [] : MOCK_CHAT_REQUESTS,
  );
  const [isLoading, setIsLoading] = useState<boolean>(isApiMode);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  // Filter sesi & log request
  const [includeExpired, setIncludeExpired] = useState(true);
  const [onlyFailedSessions, setOnlyFailedSessions] = useState(false);
  const [requestStatusFilter, setRequestStatusFilter] = useState<
    "all" | ChatRequestStatus
  >("all");

  // Server-side pagination state (mode API)
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionLimit, setSessionLimit] = useState(20);
  const [sessionPagination, setSessionPagination] =
    useState<ServerPaginationMeta>({
      page: 1,
      limit: 20,
      total: isApiMode ? 0 : MOCK_CHAT_SESSIONS.length,
      totalPages: 1,
    });
  const [requestPage, setRequestPage] = useState(1);
  const [requestLimit, setRequestLimit] = useState(20);
  const [requestPagination, setRequestPagination] =
    useState<ServerPaginationMeta>({
      page: 1,
      limit: 20,
      total: isApiMode ? 0 : MOCK_CHAT_REQUESTS.length,
      totalPages: 1,
    });
  const [reloadTick, setReloadTick] = useState(0);

  // Modal transkrip percakapan
  const [activeSession, setActiveSession] =
    useState<SuperadminChatSession | null>(null);
  const [transcript, setTranscript] = useState<SuperadminChatMessage[]>([]);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);

  // Konfirmasi pembersihan retensi
  const [confirmCleanup, setConfirmCleanup] =
    useState<ConfirmActionConfig | null>(null);

  const loadMonitoringData = useCallback(async () => {
    if (!isApiMode) {
      setReferenceNowMs(Date.now());
      return;
    }
    setReloadTick((t) => t + 1);
  }, [isApiMode]);

  useEffect(() => {
    if (!isApiMode) return;
    let active = true;
    async function load() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const [sessionRes, requestRes] = await Promise.all([
          fetchSuperadminChatSessionsPage({
            page: sessionPage,
            limit: sessionLimit,
            includeExpired,
            hasFailedRequest: onlyFailedSessions ? true : undefined,
          }),
          fetchSuperadminChatRequestsPage({
            page: requestPage,
            limit: requestLimit,
            status:
              requestStatusFilter !== "all" ? requestStatusFilter : undefined,
          }),
        ]);
        if (!active) return;
        setSessions(sessionRes.items);
        setSessionPagination(sessionRes.pagination);
        setRequests(requestRes.items);
        setRequestPagination(requestRes.pagination);
        setReferenceNowMs(Date.now());
      } catch (error) {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Gagal memuat riwayat percakapan AI dari server.",
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [
    isApiMode,
    sessionPage,
    sessionLimit,
    includeExpired,
    onlyFailedSessions,
    requestPage,
    requestLimit,
    requestStatusFilter,
    reloadTick,
  ]);

  const handleOpenTranscript = useCallback(
    async (session: SuperadminChatSession) => {
      setActiveSession(session);
      setTranscriptError(null);
      if (!isApiMode) {
        setTranscript(MOCK_CHAT_MESSAGES[session.id] ?? []);
        setTranscriptLoading(false);
        return;
      }
      setTranscript([]);
      setTranscriptLoading(true);
      try {
        const messages = await fetchSuperadminChatSessionMessages(session.id);
        setTranscript(messages);
      } catch (error) {
        setTranscriptError(
          error instanceof Error
            ? error.message
            : "Gagal memuat transkrip percakapan dari server.",
        );
      } finally {
        setTranscriptLoading(false);
      }
    },
    [isApiMode],
  );

  const handleOpenSessionById = useCallback(
    (sessionId: string) => {
      const existing = sessions.find((item) => item.id === sessionId);
      const target: SuperadminChatSession = existing ?? {
        id: sessionId,
        createdAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        expiresAt: new Date().toISOString(),
        messageCount: 0,
        userMessageCount: 0,
        assistantMessageCount: 0,
        failedRequestCount: 0,
        pendingRequestCount: 0,
      };
      void handleOpenTranscript(target);
    },
    [sessions, handleOpenTranscript],
  );

  async function executeRetentionCleanup() {
    try {
      if (!isApiMode) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const now = Date.now();
        const expiredIds = new Set(
          sessions
            .filter((item) => new Date(item.expiresAt).getTime() < now)
            .map((item) => item.id),
        );
        const deletedMessages = sessions
          .filter((item) => expiredIds.has(item.id))
          .reduce((sum, item) => sum + item.messageCount, 0);
        setSessions((prev) => prev.filter((item) => !expiredIds.has(item.id)));
        setRequests((prev) =>
          prev.filter((item) => !expiredIds.has(item.sessionId)),
        );
        setFeedback({
          ok: true,
          message: `Pembersihan selesai: ${expiredIds.size} sesi kedaluwarsa dan ${deletedMessages} pesan telah dihapus.`,
        });
        setConfirmCleanup(null);
        return;
      }

      const result = await postSuperadminChatRetentionCleanup();
      setFeedback({
        ok: true,
        message: `Pembersihan retensi ${result.retentionDays} hari selesai: ${result.deletedSessionsCount} sesi dan ${result.deletedMessagesCount} pesan lama dihapus.`,
      });
      setConfirmCleanup(null);
      await loadMonitoringData();
    } catch (error) {
      setFeedback({
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : "Gagal menjalankan pembersihan retensi sesi chat.",
      });
    }
  }

  const kpi = useMemo(() => {
    const totalSessions = isApiMode ? sessionPagination.total : sessions.length;
    const totalMessages = sessions.reduce(
      (sum, item) => sum + item.messageCount,
      0,
    );
    const totalUserMessages = sessions.reduce(
      (sum, item) => sum + item.userMessageCount,
      0,
    );
    const succeededRequests = requests.filter(
      (item) => item.status === "SUCCEEDED",
    ).length;
    const failedRequests = requests.filter(
      (item) => item.status === "FAILED",
    ).length;
    const pendingRequests = requests.filter(
      (item) => item.status === "PENDING",
    ).length;
    const expiredSessions = sessions.filter(
      (item) => new Date(item.expiresAt).getTime() < referenceNowMs,
    ).length;
    const successRate =
      requests.length > 0
        ? Math.round((succeededRequests / requests.length) * 100)
        : 100;

    return {
      totalSessions,
      totalMessages,
      totalUserMessages,
      succeededRequests,
      failedRequests,
      pendingRequests,
      expiredSessions,
      successRate,
    };
  }, [isApiMode, sessionPagination.total, sessions, requests, referenceNowMs]);

  const filteredSessions = useMemo(() => {
    if (isApiMode) return sessions;
    return sessions.filter((item) => {
      const isExpired = new Date(item.expiresAt).getTime() < referenceNowMs;
      if (!includeExpired && isExpired) return false;
      if (onlyFailedSessions && item.failedRequestCount === 0) return false;
      return true;
    });
  }, [isApiMode, sessions, includeExpired, onlyFailedSessions, referenceNowMs]);

  const filteredRequests = useMemo(() => {
    if (isApiMode) return requests;
    if (requestStatusFilter === "all") return requests;
    return requests.filter((item) => item.status === requestStatusFilter);
  }, [isApiMode, requests, requestStatusFilter]);

  const sessionColumns: DataTableColumn<SuperadminChatSession>[] = useMemo(
    () => [
      {
        id: "lastActivityAt",
        header: "Aktivitas Terakhir",
        initialWidth: 165,
        sortValue: (s) => s.lastActivityAt,
        cell: (s) => {
          const dt = formatDateTimeWib(s.lastActivityAt);
          return (
            <div className="tabular-nums">
              <p className="font-bold text-ink">{dt.date}</p>
              <p className="type-meta text-muted">{dt.time}</p>
            </div>
          );
        },
      },
      {
        id: "id",
        header: "ID Sesi",
        initialWidth: 165,
        sortValue: (s) => s.id,
        cell: (s) => (
          <div>
            <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-ink">
              {shortId(s.id)}
            </code>
            <p className="mt-0.5 type-meta text-muted tabular-nums">
              Mulai {formatDateTimeWib(s.createdAt).date}
            </p>
          </div>
        ),
      },
      {
        id: "messageCount",
        header: "Jumlah Pesan",
        initialWidth: 170,
        sortValue: (s) => s.messageCount,
        cell: (s) => (
          <div className="tabular-nums">
            <p className="font-bold text-ink">{s.messageCount} pesan</p>
            <p className="type-meta text-muted">
              {s.userMessageCount} pelanggan · {s.assistantMessageCount} AKIRA
            </p>
          </div>
        ),
      },
      {
        id: "requestHealth",
        header: "Kesehatan Respons AI",
        initialWidth: 170,
        sortValue: (s) => s.failedRequestCount * 100 + s.pendingRequestCount,
        cell: (s) => (
          <div className="flex flex-wrap items-center gap-1.5">
            {s.failedRequestCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-danger/12 px-2.5 py-0.5 type-meta font-bold text-danger tabular-nums">
                <AlertTriangle aria-hidden="true" className="size-3" />
                {s.failedRequestCount} Gagal
              </span>
            ) : s.pendingRequestCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning/20 px-2.5 py-0.5 type-meta font-bold text-ink tabular-nums">
                <Clock aria-hidden="true" className="size-3" />
                {s.pendingRequestCount} Proses
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2.5 py-0.5 type-meta font-bold text-success">
                <CheckCircle2 aria-hidden="true" className="size-3" />
                Normal
              </span>
            )}
          </div>
        ),
      },
      {
        id: "expiresAt",
        header: "Masa Aktif Sesi",
        initialWidth: 150,
        sortValue: (s) => s.expiresAt,
        cell: (s) => {
          const isExpired = new Date(s.expiresAt).getTime() < referenceNowMs;
          const dt = formatDateTimeWib(s.expiresAt);
          return (
            <div className="tabular-nums">
              <span
                className={cn(
                  "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
                  isExpired
                    ? "bg-surface-subtle text-muted"
                    : "bg-secondary/12 text-secondary",
                )}
              >
                {isExpired ? "Kedaluwarsa" : "Aktif"}
              </span>
              <p className="mt-0.5 type-meta text-muted">{dt.date}</p>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "Aksi",
        initialWidth: 150,
        align: "right",
        cell: (s) => (
          <button
            type="button"
            onClick={() => void handleOpenTranscript(s)}
            className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary"
          >
            <Eye aria-hidden="true" className="size-3.5" />
            Lihat Transkrip
          </button>
        ),
      },
    ],
    [referenceNowMs, handleOpenTranscript],
  );

  const requestColumns: DataTableColumn<SuperadminChatRequest>[] = useMemo(
    () => [
      {
        id: "createdAt",
        header: "Waktu (WIB)",
        initialWidth: 165,
        sortValue: (r) => r.createdAt,
        cell: (r) => {
          const dt = formatDateTimeWib(r.createdAt);
          return (
            <div className="tabular-nums">
              <p className="font-bold text-ink">{dt.date}</p>
              <p className="type-meta text-muted">{dt.time}</p>
            </div>
          );
        },
      },
      {
        id: "sessionId",
        header: "Sesi & Request Key",
        initialWidth: 205,
        sortValue: (r) => r.sessionId,
        cell: (r) => (
          <div>
            <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-ink">
              {shortId(r.sessionId)}
            </code>
            <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
              Key: {shortId(r.requestKey)}
            </p>
          </div>
        ),
      },
      {
        id: "status",
        header: "Status",
        initialWidth: 125,
        sortValue: (r) => r.status,
        cell: (r) => (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 type-meta font-bold",
              r.status === "SUCCEEDED"
                ? "bg-success/15 text-success"
                : r.status === "FAILED"
                  ? "bg-danger/12 text-danger"
                  : "bg-warning/20 text-ink",
            )}
          >
            {STATUS_LABEL[r.status]}
          </span>
        ),
      },
      {
        id: "errorCode",
        header: "Kode Error",
        initialWidth: 165,
        sortValue: (r) => r.errorCode ?? "",
        cell: (r) =>
          r.errorCode ? (
            <code className="rounded bg-danger/10 px-2 py-0.5 font-mono text-xs font-bold text-danger">
              {r.errorCode}
            </code>
          ) : (
            <span className="type-meta text-muted">—</span>
          ),
      },
      {
        id: "duration",
        header: "Durasi Respons",
        initialWidth: 125,
        align: "right",
        cell: (r) => (
          <span className="font-bold text-ink tabular-nums">
            {formatDurationLabel(r.createdAt, r.finishedAt)}
          </span>
        ),
      },
      {
        id: "openSession",
        header: "Transkrip",
        initialWidth: 125,
        align: "right",
        cell: (r) => (
          <button
            type="button"
            onClick={() => handleOpenSessionById(r.sessionId)}
            className="hit-target inline-flex items-center gap-1 rounded-control border border-ink/25 bg-surface-card px-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary"
          >
            <Eye aria-hidden="true" className="size-3.5" />
            Buka Sesi
          </button>
        ),
      },
    ],
    [handleOpenSessionById],
  );

  return (
    <div className="space-y-6">
      {/* Header Halaman */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="type-heading text-ink">Monitoring Riwayat Chat AI</h1>
          <p className="mt-1 max-w-prose type-secondary text-muted">
            Pantau percakapan pelanggan dengan asisten AKIRA, evaluasi kualitas
            jawaban RAG, dan lacak permintaan yang mengalami kendala teknis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void loadMonitoringData()}
            className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/25 bg-surface-card px-3.5 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:opacity-60"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn("size-4 text-primary", isLoading && "animate-spin")}
            />
            Muat Ulang
          </button>

          <button
            type="button"
            onClick={() =>
              setConfirmCleanup({
                title: "Bersihkan Sesi Chat Kedaluwarsa?",
                description:
                  "Tindakan ini akan menghapus sesi percakapan pelanggan dan pesan-pesannya yang sudah melewati masa retensi di server. Sesi aktif tidak akan terpengaruh.",
                confirmLabel: "Ya, Bersihkan Sesi Lama",
                tone: "danger",
                changes: [
                  {
                    field: "Sesi kedaluwarsa terdeteksi",
                    before: `${kpi.expiredSessions} sesi`,
                    after: "Dibersihkan sesuai kebijakan retensi server",
                  },
                ],
                onConfirm: executeRetentionCleanup,
              })
            }
            className="hit-target inline-flex items-center gap-1.5 rounded-control border border-danger/40 bg-surface-card px-3.5 type-secondary font-bold text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
          >
            <Trash2 aria-hidden="true" className="size-4" />
            Bersihkan Sesi Kedaluwarsa
          </button>
        </div>
      </header>

      {feedback && (
        <SuperadminFeedbackBanner
          feedback={feedback}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-danger/35 bg-danger/5 px-4 py-3"
        >
          <p className="type-secondary font-bold text-danger">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadMonitoringData()}
            className="hit-target rounded-control border border-danger/40 bg-surface-card px-3 type-meta font-bold text-danger hover:bg-danger hover:text-cream"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* 4 Kartu KPI */}
      <section
        aria-label="Ringkasan performa Chat AI"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="rounded-panel border border-ink/12 bg-surface-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate type-meta font-bold text-muted">
              Total Sesi Chat
            </span>
            <span className="grid size-8 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
              <MessagesSquare aria-hidden="true" className="size-4" />
            </span>
          </div>
          <p className="mt-2 type-heading font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={kpi.totalSessions}
              format={(n) => `${Math.round(n).toLocaleString("id-ID")} Sesi`}
            />
          </p>
          <p className="mt-0.5 type-meta text-muted tabular-nums">
            {kpi.expiredSessions} kedaluwarsa
          </p>
        </div>

        <div className="rounded-panel border border-ink/12 bg-surface-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate type-meta font-bold text-muted">
              Total Pesan
            </span>
            <span className="grid size-8 shrink-0 place-items-center rounded-control bg-secondary/12 text-secondary">
              <MessageSquareText aria-hidden="true" className="size-4" />
            </span>
          </div>
          <p className="mt-2 type-heading font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={kpi.totalMessages}
              format={(n) => `${Math.round(n).toLocaleString("id-ID")} Pesan`}
            />
          </p>
          <p className="mt-0.5 type-meta text-muted tabular-nums">
            {kpi.totalUserMessages} pertanyaan pelanggan
          </p>
        </div>

        <div className="rounded-panel border border-ink/12 bg-surface-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate type-meta font-bold text-muted">
              Permintaan Berhasil
            </span>
            <span className="grid size-8 shrink-0 place-items-center rounded-control bg-success/15 text-success">
              <Activity aria-hidden="true" className="size-4" />
            </span>
          </div>
          <p className="mt-2 type-heading font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={kpi.succeededRequests}
              format={(n) => `${Math.round(n).toLocaleString("id-ID")} Sukses`}
            />
          </p>
          <p className="mt-0.5 type-meta text-success tabular-nums">
            Rasio sukses {kpi.successRate}%
          </p>
        </div>

        <div className="rounded-panel border border-ink/12 bg-surface-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate type-meta font-bold text-muted">
              Perlu Perhatian
            </span>
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-control",
                kpi.failedRequests > 0
                  ? "bg-danger/12 text-danger"
                  : "bg-surface-subtle text-muted",
              )}
            >
              <AlertTriangle aria-hidden="true" className="size-4" />
            </span>
          </div>
          <p className="mt-2 type-heading font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={kpi.failedRequests}
              format={(n) => `${Math.round(n).toLocaleString("id-ID")} Gagal`}
            />
          </p>
          <p className="mt-0.5 type-meta text-muted tabular-nums">
            {kpi.pendingRequests} sedang diproses
          </p>
        </div>
      </section>

      {/* Navigasi 2 Tab */}
      <div
        role="tablist"
        aria-label="Tampilan monitoring Chat AI"
        className="flex flex-wrap gap-2 border-b border-ink/12 pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "sessions"}
          onClick={() => setActiveTab("sessions")}
          className={cn(
            "hit-target inline-flex items-center gap-2 rounded-control px-4 type-secondary font-bold transition-colors duration-150",
            activeTab === "sessions"
              ? "bg-primary text-cream"
              : "border border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
          )}
        >
          <MessagesSquare aria-hidden="true" className="size-4" />
          <span>
            Sesi Percakapan ({isApiMode ? sessionPagination.total : sessions.length})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "requests"}
          onClick={() => setActiveTab("requests")}
          className={cn(
            "hit-target inline-flex items-center gap-2 rounded-control px-4 type-secondary font-bold transition-colors duration-150",
            activeTab === "requests"
              ? "bg-primary text-cream"
              : "border border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
          )}
        >
          <Activity aria-hidden="true" className="size-4" />
          <span>
            Log Permintaan AI ({isApiMode ? requestPagination.total : requests.length})
          </span>
        </button>
      </div>

      {/* Konten Tab 1: Sesi Percakapan */}
      {activeTab === "sessions" && (
        <section aria-label="Daftar sesi percakapan pelanggan">
          <SuperadminDataTable
            rows={filteredSessions}
            getRowId={(s) => s.id}
            columns={sessionColumns}
            defaultSortColumnId="lastActivityAt"
            defaultSortDirection="desc"
            defaultPageSize={20}
            searchPlaceholder="Cari ID sesi percakapan…"
            searchFilter={
              isApiMode ? undefined : (s, q) => s.id.toLowerCase().includes(q)
            }
            server={
              isApiMode
                ? {
                    page: sessionPagination.page,
                    pageSize: sessionLimit,
                    totalItems: sessionPagination.total,
                    totalPages: sessionPagination.totalPages,
                    loading: isLoading,
                    onPageChange: (next) => setSessionPage(next),
                    onPageSizeChange: (next) => {
                      setSessionLimit(next);
                      setSessionPage(1);
                    },
                  }
                : undefined
            }
            rowHighlight={(s) =>
              s.failedRequestCount > 0
                ? "danger"
                : new Date(s.expiresAt).getTime() < referenceNowMs
                  ? "muted"
                  : "default"
            }
            filterControls={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={onlyFailedSessions}
                  onClick={() => {
                    setOnlyFailedSessions((prev) => !prev);
                    setSessionPage(1);
                  }}
                  className={cn(
                    "hit-target rounded-full border px-3 type-meta font-bold transition-colors duration-150",
                    onlyFailedSessions
                      ? "border-danger bg-danger text-cream"
                      : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
                  )}
                >
                  Hanya Sesi Bermasalah
                </button>
                <button
                  type="button"
                  aria-pressed={includeExpired}
                  onClick={() => {
                    setIncludeExpired((prev) => !prev);
                    setSessionPage(1);
                  }}
                  className={cn(
                    "hit-target rounded-full border px-3 type-meta font-bold transition-colors duration-150",
                    includeExpired
                      ? "border-secondary bg-secondary text-cream"
                      : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
                  )}
                >
                  Sertakan Sesi Kedaluwarsa
                </button>
              </div>
            }
            hasActiveExternalFilters={onlyFailedSessions || !includeExpired}
            onResetExternalFilters={() => {
              setOnlyFailedSessions(false);
              setIncludeExpired(true);
              setSessionPage(1);
            }}
            emptyTitle="Belum ada sesi percakapan AI"
            emptyDescription="Sesi akan tercatat otomatis setiap kali pelanggan mengirim pertanyaan melalui widget chatbot AKIRA di landing page."
          />
        </section>
      )}

      {/* Konten Tab 2: Log Permintaan AI */}
      {activeTab === "requests" && (
        <section aria-label="Log teknis permintaan AI">
          <SuperadminDataTable
            rows={filteredRequests}
            getRowId={(r) => r.id}
            columns={requestColumns}
            defaultSortColumnId="createdAt"
            defaultSortDirection="desc"
            defaultPageSize={20}
            searchPlaceholder="Cari ID sesi, request key, atau kode error…"
            searchFilter={
              isApiMode
                ? undefined
                : (r, q) =>
                    r.sessionId.toLowerCase().includes(q) ||
                    r.requestKey.toLowerCase().includes(q) ||
                    (r.errorCode ?? "").toLowerCase().includes(q)
            }
            server={
              isApiMode
                ? {
                    page: requestPagination.page,
                    pageSize: requestLimit,
                    totalItems: requestPagination.total,
                    totalPages: requestPagination.totalPages,
                    loading: isLoading,
                    onPageChange: (next) => setRequestPage(next),
                    onPageSizeChange: (next) => {
                      setRequestLimit(next);
                      setRequestPage(1);
                    },
                  }
                : undefined
            }
            rowHighlight={(r) =>
              r.status === "FAILED"
                  ? "danger"
                  : r.status === "PENDING"
                    ? "warning"
                    : "default"
              }
              filterControls={
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={requestStatusFilter === "all"}
                    onClick={() => {
                      setRequestStatusFilter("all");
                      setRequestPage(1);
                    }}
                    className={cn(
                      "hit-target rounded-full border px-3 type-meta font-bold transition-colors duration-150",
                      requestStatusFilter === "all"
                        ? "border-primary bg-primary text-cream"
                        : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
                    )}
                  >
                    Semua Status
                  </button>
                  {enumEntries(STATUS_LABEL).map(([statusKey, label]) => (
                    <button
                      key={statusKey}
                      type="button"
                      aria-pressed={requestStatusFilter === statusKey}
                      onClick={() => {
                        setRequestStatusFilter(statusKey);
                        setRequestPage(1);
                      }}
                      className={cn(
                        "hit-target rounded-full border px-3 type-meta font-bold transition-colors duration-150",
                        requestStatusFilter === statusKey
                          ? "border-primary bg-primary text-cream"
                          : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              }
              hasActiveExternalFilters={requestStatusFilter !== "all"}
              onResetExternalFilters={() => {
                setRequestStatusFilter("all");
                setRequestPage(1);
              }}
              emptyTitle="Belum ada log permintaan AI"
              emptyDescription="Setiap permintaan jawaban ke layanan AI akan muncul di sini lengkap dengan status, kode error, dan durasi respons."
            />
        </section>
      )}

      {/* Modal Transkrip Percakapan */}
      <FormModalDialog
        open={Boolean(activeSession)}
        title="Transkrip Percakapan AKIRA"
        subtitle={
          activeSession
            ? `Sesi ${shortId(activeSession.id)} · Aktivitas terakhir ${formatDateTimeWib(activeSession.lastActivityAt).date} ${formatDateTimeWib(activeSession.lastActivityAt).time}`
            : undefined
        }
        maxWidthClass="w-[min(46rem,calc(100vw-2rem))]"
        onClose={() => {
          setActiveSession(null);
          setTranscript([]);
          setTranscriptError(null);
        }}
      >
        <div className="space-y-4">
          {activeSession && (
            <div className="grid grid-cols-2 gap-2.5 rounded-control border border-ink/12 bg-surface-subtle p-3 sm:grid-cols-3">
              <div>
                <p className="type-meta text-muted">ID Sesi Lengkap</p>
                <p
                  title={activeSession.id}
                  className="mt-0.5 truncate font-mono text-xs font-bold text-ink"
                >
                  {activeSession.id}
                </p>
              </div>
              <div>
                <p className="type-meta text-muted">Volume Pesan</p>
                <p className="mt-0.5 type-secondary font-bold text-ink tabular-nums">
                  {activeSession.userMessageCount} User ·{" "}
                  {activeSession.assistantMessageCount} AKIRA
                </p>
              </div>
              <div>
                <p className="type-meta text-muted">Kedaluwarsa</p>
                <p className="mt-0.5 type-secondary font-bold text-ink tabular-nums">
                  {formatDateTimeWib(activeSession.expiresAt).date}
                </p>
              </div>
            </div>
          )}

          {transcriptLoading ? (
            <div className="space-y-3 py-4" aria-busy="true">
              <div className="skeleton-shimmer ml-auto h-12 w-3/4 rounded-2xl" />
              <div className="skeleton-shimmer h-16 w-4/5 rounded-2xl" />
              <div className="skeleton-shimmer ml-auto h-10 w-2/3 rounded-2xl" />
            </div>
          ) : transcriptError ? (
            <div
              role="alert"
              className="rounded-control border border-danger/35 bg-danger/5 p-4 type-secondary font-bold text-danger"
            >
              {transcriptError}
            </div>
          ) : transcript.length === 0 ? (
            <div className="rounded-control border border-ink/12 bg-surface-subtle p-6 text-center">
              <p className="type-secondary font-bold text-ink">
                Belum ada pesan tersimpan di sesi ini
              </p>
              <p className="mt-1 type-meta text-muted">
                Kemungkinan pelanggan hanya membuka jendela chat atau belum
                mengirim pertanyaan bebas ke AI.
              </p>
            </div>
          ) : (
            <div className="max-h-[55dvh] space-y-3.5 overflow-y-auto overscroll-contain rounded-panel border border-ink/12 bg-surface p-4">
              {transcript.map((msg) => {
                const isUser = msg.role === "USER";
                const dt = formatDateTimeWib(msg.createdAt);
                return (
                  <div
                    key={msg.id}
                    className={cn(
                      "flex items-end gap-2",
                      isUser ? "justify-end" : "justify-start",
                    )}
                  >
                    {!isUser && (
                      <span
                        aria-hidden="true"
                        className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary/15 text-secondary"
                      >
                        <Sparkles className="size-3.5" />
                      </span>
                    )}

                    <div
                      className={cn(
                        "max-w-[85%] rounded-2xl px-3.5 py-2.5",
                        isUser
                          ? "rounded-br-sm bg-primary text-cream"
                          : "rounded-bl-sm border border-ink/12 bg-surface-card text-ink",
                      )}
                    >
                      <ChatMessageContent
                        text={msg.content}
                        role={isUser ? "user" : "bot"}
                      />

                      {/* Metadata waktu + model / intent / error */}
                      <div
                        className={cn(
                          "mt-2 flex flex-wrap items-center gap-1.5 border-t pt-1.5 text-[11px]",
                          isUser
                            ? "border-cream/20 text-cream/80"
                            : "border-ink/10 text-muted",
                        )}
                      >
                        <span className="tabular-nums">
                          {dt.date} · {dt.time}
                        </span>
                        {msg.modelName && (
                          <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink">
                            {msg.modelName}
                          </span>
                        )}
                        {msg.intent && (
                          <span className="rounded bg-secondary/12 px-1.5 py-0.5 font-bold text-secondary">
                            {msg.intent}
                          </span>
                        )}
                        {msg.request && msg.request.status !== "SUCCEEDED" && (
                          <span className="rounded bg-danger/15 px-1.5 py-0.5 font-bold text-danger">
                            {STATUS_LABEL[msg.request.status]}
                            {msg.request.errorCode
                              ? ` · ${msg.request.errorCode}`
                              : ""}
                          </span>
                        )}
                      </div>
                    </div>

                    {isUser && (
                      <span
                        aria-hidden="true"
                        className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"
                      >
                        <User className="size-3.5" />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setTranscript([]);
                setTranscriptError(null);
              }}
              className="hit-target rounded-control border border-ink/25 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Tutup Transkrip
            </button>
          </div>
        </div>
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmCleanup}
        onClose={() => setConfirmCleanup(null)}
      />
    </div>
  );
}
