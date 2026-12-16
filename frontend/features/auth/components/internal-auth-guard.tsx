"use client";

import { AlertTriangle, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { InternalGuardSkeleton } from "@/components/ui/skeleton";
import { env } from "@/lib/env";
import { fetchCurrentUser, logoutSession } from "../api";
import {
  ROLE_HOME_ROUTE,
  type AuthRole,
  type AuthUserSession,
} from "../types";

const ROLE_LABELS: Record<AuthRole, string> = {
  SUPERADMIN: "Owner (Superadmin)",
  ADMIN: "Admin Konten",
  SPG: "SPG Event",
};

const AuthSessionContext = createContext<AuthUserSession | null>(null);
const AuthSessionUpdateContext = createContext<
  ((user: AuthUserSession) => void) | null
>(null);

export function useAuthSession(): AuthUserSession | null {
  return useContext(AuthSessionContext);
}

export function useAuthSessionUpdater(): (user: AuthUserSession) => void {
  const updater = useContext(AuthSessionUpdateContext);
  return updater ?? (() => {});
}

interface InternalAuthGuardProps {
  allowedRole: AuthRole;
  children: ReactNode;
}

type GuardState =
  | { status: "checking" }
  | { status: "authorized"; user: AuthUserSession | null }
  | { status: "forbidden"; user: AuthUserSession }
  | { status: "error"; message: string };

/**
 * Penjaga sesi & peran untuk seluruh panel internal (`/spg/*`, `/admin/*`, `/superadmin/*`).
 * - Pada mode `mock`, langsung merender panel tanpa memblokir pengembangan lokal.
 * - Pada mode `api`, memverifikasi cookie HttpOnly lewat `GET /api/v1/auth/me`.
 */
export function InternalAuthGuard({
  allowedRole,
  children,
}: InternalAuthGuardProps) {
  const router = useRouter();
  const isMockMode = env.dataSource === "mock";

  const [retryCount, setRetryCount] = useState(0);
  const [state, setState] = useState<GuardState>(() =>
    isMockMode
      ? { status: "authorized", user: null }
      : { status: "checking" },
  );

  useEffect(() => {
    if (isMockMode) return;
    let active = true;

    async function runCheck() {
      try {
        const user = await fetchCurrentUser();
        if (!active) return;
        if (!user || user.mustChangePassword) {
          router.replace("/login");
          return;
        }
        if (user.role !== allowedRole) {
          setState({ status: "forbidden", user });
          return;
        }
        setState({ status: "authorized", user });
      } catch (error) {
        if (!active) return;
        setState({
          status: "error",
          message:
            error instanceof Error
              ? error.message
              : "Tidak dapat terhubung ke server autentikasi.",
        });
      }
    }

    void runCheck();
    return () => {
      active = false;
    };
  }, [allowedRole, isMockMode, retryCount, router]);

  if (state.status === "checking") {
    return <InternalGuardSkeleton portalLabel={ROLE_LABELS[allowedRole]} />;
  }

  if (state.status === "forbidden") {
    const homeHref = ROLE_HOME_ROUTE[state.user.role];
    return (
      <div className="grid min-h-dvh place-items-center bg-surface-app px-4 text-ink">
        <div className="w-full max-w-md rounded-panel border-2 border-warning bg-surface-card p-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-warm text-primary"
            >
              <ShieldAlert className="size-5" />
            </span>
            <div>
              <h1 className="type-heading text-ink">Akses Tidak Diizinkan</h1>
              <p className="type-meta text-muted">
                Halaman ini khusus untuk peran {ROLE_LABELS[allowedRole]}.
              </p>
            </div>
          </div>

          <p className="mt-4 type-secondary text-ink">
            Anda saat ini masuk sebagai{" "}
            <strong>{state.user.fullName}</strong> (
            {ROLE_LABELS[state.user.role]}). Silakan kembali ke panel kerja
            sesuai peran Anda atau keluar untuk berganti akun.
          </p>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <Link
              href={homeHref}
              className="hit-target inline-flex flex-1 items-center justify-center rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              Buka Panel {ROLE_LABELS[state.user.role]}
            </Link>
            <button
              type="button"
              onClick={async () => {
                await logoutSession();
                router.replace("/login");
              }}
              className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              <LogOut aria-hidden="true" className="size-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="grid min-h-dvh place-items-center bg-surface-app px-4 text-ink">
        <div
          role="alert"
          className="w-full max-w-md rounded-panel border-2 border-danger bg-surface-card p-6"
        >
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-danger text-cream"
            >
              <AlertTriangle className="size-5" />
            </span>
            <div>
              <h1 className="type-heading text-ink">
                Gagal Memverifikasi Sesi
              </h1>
              <p className="type-meta text-muted">{state.message}</p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => {
                setState({ status: "checking" });
                setRetryCount((c) => c + 1);
              }}
              className="hit-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              <RefreshCw aria-hidden="true" className="size-4" />
              Coba Lagi
            </button>
            <Link
              href="/login"
              className="hit-target inline-flex items-center justify-center rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Ke Halaman Masuk
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleUpdateSessionUser = (updatedUser: AuthUserSession) => {
    setState({ status: "authorized", user: updatedUser });
  };

  return (
    <AuthSessionContext.Provider value={state.user}>
      <AuthSessionUpdateContext.Provider value={handleUpdateSessionUser}>
        {children}
      </AuthSessionUpdateContext.Provider>
    </AuthSessionContext.Provider>
  );
}
