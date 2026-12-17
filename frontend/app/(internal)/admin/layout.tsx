import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type { ReactNode } from "react";
import { InternalAuthGuard } from "@/features/auth/components/internal-auth-guard";
import { AdminShell } from "@/features/admin/components/admin-shell";
import { AdminStoreProvider } from "@/features/admin/context/admin-store";
import {
  buildAdminMockData,
  type AdminInitialMockData,
} from "@/features/admin/data/mock";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: {
    default: "Panel Admin",
    template: "%s | AK Bakery Admin",
  },
  robots: { index: false, follow: false },
};

function getTodayWibKey(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

async function getCachedAdminSeed(): Promise<AdminInitialMockData> {
  "use cache";
  cacheLife("minutes");
  const now = new Date();
  if (env.dataSource === "api") {
    return {
      todayKey: getTodayWibKey(now),
      profile: {
        id: "",
        fullName: "",
        username: "",
        email: "",
        phoneNumber: "",
        address: "",
        role: "ADMIN",
      },
      heroSlides: [],
      products: [],
      snackBoxes: [],
      snackItems: [],
      events: [],
      feedbacks: [],
    };
  }
  return buildAdminMockData(now);
}

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const initialData = await getCachedAdminSeed();

  return (
    <InternalAuthGuard allowedRole="ADMIN">
      <AdminStoreProvider initialData={initialData}>
        <AdminShell>{children}</AdminShell>
      </AdminStoreProvider>
    </InternalAuthGuard>
  );
}
